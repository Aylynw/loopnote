//! Boards live in `<library>/boards/<id>.json`:
//! `{ version, id, name, created, viewport: {x, y, zoom}, cards: [{id, item, x, y, w, h}],
//!   edges: [{id, from, to, fromSide, toSide, label}] }`. Edges join card ids on the same board.
//! Cards only reference items by id; their content lives in `items/`. Frames, text and shapes
//! are entries in `cards` with a `kind` and no `item`; their text and colour are stored inline.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Value, json};
use tauri::AppHandle;

use std::collections::BTreeMap;

use crate::{library_path, move_to_trash};

#[derive(Serialize)]
pub struct BoardMeta {
    id: String,
    name: String,
    created: String,
}

fn boards_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(PathBuf::from(library_path(app)?).join("boards"))
}

/// Board ids become file names, so only accept ULID-like characters.
fn board_file(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("Invalid board id: {id}"));
    }
    Ok(boards_dir(app)?.join(format!("{id}.json")))
}

fn read_json(path: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}

/// Writes through a temp file and rename so a crash never leaves half a board.
fn write_json(path: &Path, value: &Value) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    fs::write(&tmp, &text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    crate::watch::remember(path, text.as_bytes());
    Ok(())
}

fn meta_of(value: &Value) -> Option<BoardMeta> {
    Some(BoardMeta {
        id: value.get("id")?.as_str()?.to_string(),
        name: value.get("name")?.as_str()?.to_string(),
        created: value.get("created")?.as_str()?.to_string(),
    })
}

#[tauri::command]
pub fn list_boards(app: AppHandle) -> Result<Vec<BoardMeta>, String> {
    let dir = boards_dir(&app)?;
    let mut boards: Vec<BoardMeta> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|ext| ext == "json"))
        .filter_map(|p| read_json(&p).ok().and_then(|v| meta_of(&v)))
        .collect();
    // created has 1s resolution; the ULID id breaks ties in creation order.
    boards.sort_by(|a, b| (&a.created, &a.id).cmp(&(&b.created, &b.id)));
    Ok(boards)
}

#[tauri::command]
pub fn create_board(app: AppHandle, name: String) -> Result<BoardMeta, String> {
    let id = ulid::Ulid::generate().to_string();
    let created = chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false);
    let board = json!({
        "version": 1,
        "id": id,
        "name": name,
        "created": created,
        "viewport": { "x": 0, "y": 0, "zoom": 1 },
        "cards": [],
        "edges": [],
    });
    write_json(&board_file(&app, &id)?, &board)?;
    Ok(BoardMeta { id, name, created })
}

#[tauri::command]
pub fn load_board(app: AppHandle, id: String) -> Result<Value, String> {
    read_json(&board_file(&app, &id)?)
}

#[tauri::command]
pub fn rename_board(app: AppHandle, id: String, name: String) -> Result<(), String> {
    let path = board_file(&app, &id)?;
    let mut board = read_json(&path)?;
    board["name"] = json!(name);
    write_json(&path, &board)
}

/// Replaces only the layout, so a rename and a layout save never overwrite each other.
#[tauri::command]
pub fn save_board_layout(
    app: AppHandle,
    id: String,
    viewport: Value,
    cards: Value,
    edges: Value,
) -> Result<(), String> {
    let path = board_file(&app, &id)?;
    let mut board = read_json(&path)?;
    board["viewport"] = viewport;
    board["cards"] = cards;
    board["edges"] = edges;
    write_json(&path, &board)
}

#[tauri::command]
pub fn delete_board(app: AppHandle, id: String) -> Result<(), String> {
    move_to_trash(&app, &board_file(&app, &id)?)
}

fn board_paths(app: &AppHandle) -> Result<Vec<PathBuf>, String> {
    Ok(fs::read_dir(boards_dir(app)?)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|ext| ext == "json"))
        .collect())
}

/// For each item id, the boards it is placed on.
#[tauri::command]
pub fn board_usage(app: AppHandle) -> Result<BTreeMap<String, Vec<String>>, String> {
    let mut usage: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for path in board_paths(&app)? {
        let Ok(board) = read_json(&path) else { continue };
        let Some(id) = board["id"].as_str() else { continue };
        for card in board["cards"].as_array().into_iter().flatten() {
            if let Some(item) = card["item"].as_str() {
                let boards = usage.entry(item.to_string()).or_default();
                if !boards.iter().any(|b| b == id) {
                    boards.push(id.to_string());
                }
            }
        }
    }
    Ok(usage)
}

/// Drops every card that points at `item` from every board. Returns how many boards changed.
pub(crate) fn remove_item_from_boards(app: &AppHandle, item: &str) -> Result<usize, String> {
    let mut changed = 0;
    for path in board_paths(app)? {
        let Ok(mut board) = read_json(&path) else { continue };
        let Some(cards) = board["cards"].as_array() else { continue };
        let (kept, gone): (Vec<Value>, Vec<Value>) =
            cards.iter().cloned().partition(|c| c["item"].as_str() != Some(item));
        if !gone.is_empty() {
            // Connectors attached to a removed card go with it.
            let gone_ids: Vec<&str> = gone.iter().filter_map(|c| c["id"].as_str()).collect();
            if let Some(edges) = board["edges"].as_array() {
                let edges: Vec<Value> = edges
                    .iter()
                    .filter(|e| {
                        !gone_ids.contains(&e["from"].as_str().unwrap_or_default())
                            && !gone_ids.contains(&e["to"].as_str().unwrap_or_default())
                    })
                    .cloned()
                    .collect();
                board["edges"] = Value::Array(edges);
            }
            board["cards"] = Value::Array(kept);
            write_json(&path, &board)?;
            changed += 1;
        }
    }
    Ok(changed)
}
