//! Items live in `<library>/items/<id>.md`: YAML frontmatter plus the memo as the body.
//! Imported originals are copied to `<library>/assets/<id>-<name>.<ext>`.

use std::collections::BTreeMap;
use std::fs;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use crate::library_path;
use crate::watch::write_tracked;

#[derive(Serialize, Deserialize, Clone)]
pub struct ItemFront {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    pub created: String,
    /// Fields this version does not know yet (loop, speed, fps…) survive a rewrite.
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_yaml_ng::Value>,
}

#[derive(Serialize, Clone)]
pub struct Item {
    #[serde(flatten)]
    pub front: ItemFront,
    pub memo: String,
    /// Library-relative poster path when one is cached. Not stored in the markdown.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poster: Option<String>,
    /// Quick Look already failed on this file; do not try again on every card mount.
    #[serde(rename = "posterFailed", skip_serializing_if = "std::ops::Not::not")]
    pub poster_failed: bool,
}

#[derive(Serialize)]
pub struct ImportResult {
    item: Item,
    /// True when the same file was already in the library and no copy was made.
    reused: bool,
}

/// Writable item fields are anything except the identity of the file.
const READ_ONLY: [&str; 5] = ["id", "type", "file", "hash", "created"];

fn items_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(PathBuf::from(library_path(app)?).join("items"))
}

/// Item ids become file names, so only accept ULID-like characters.
fn check_id(id: &str) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("Invalid item id: {id}"));
    }
    Ok(())
}

/// Videos get a JPEG captured by the webview, documents a PNG from Quick Look.
fn poster_rel(id: &str, ext: &str) -> String {
    format!(".cache/posters/{id}.{ext}")
}

fn with_poster(library: &Path, mut item: Item) -> Item {
    item.poster = ["jpg", "png"]
        .map(|ext| poster_rel(&item.front.id, ext))
        .into_iter()
        .find(|rel| library.join(rel).exists());
    item.poster_failed = item.poster.is_none() && library.join(poster_rel(&item.front.id, "failed")).exists();
    item
}

/// Ids with a Quick Look run in progress, so many cards of one item start only one run.
static IN_FLIGHT: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> =
    std::sync::LazyLock::new(Default::default);

/// Renders a thumbnail with macOS Quick Look (`qlmanage -t`) into `.cache/posters/<id>.png`.
fn quicklook_poster(library: &Path, file: &str, id: &str) -> Result<String, String> {
    if !IN_FLIGHT.lock().unwrap().insert(id.to_string()) {
        return Err("A preview is already being made".to_string());
    }
    let result = run_quicklook(library, file, id);
    IN_FLIGHT.lock().unwrap().remove(id);
    let marker = library.join(poster_rel(id, "failed"));
    match &result {
        Ok(_) => {
            let _ = fs::remove_file(&marker);
        }
        Err(_) => {
            let _ = fs::create_dir_all(library.join(".cache/posters"));
            let _ = fs::write(&marker, b"");
        }
    }
    result
}

fn run_quicklook(library: &Path, file: &str, id: &str) -> Result<String, String> {
    let tmp = library.join(".cache").join(format!("ql-{id}"));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let source = library.join(file);
    let mut child = Command::new("/usr/bin/qlmanage")
        .args(["-t", "-s", "1024", "-o"])
        .arg(&tmp)
        .arg(&source)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("Couldn't run Quick Look: {e}"))?;
    // qlmanage never exits on some unreadable files, so give up after a while.
    let deadline = Instant::now() + Duration::from_secs(15);
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if Instant::now() > deadline {
            let _ = child.kill();
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let name = source.file_name().and_then(|n| n.to_str()).unwrap_or_default();
    let produced = tmp.join(format!("{name}.png"));
    let rel = poster_rel(id, "png");
    let result = if produced.exists() {
        fs::create_dir_all(library.join(".cache/posters")).map_err(|e| e.to_string())?;
        fs::rename(&produced, library.join(&rel)).map(|_| rel).map_err(|e| e.to_string())
    } else {
        Err("Quick Look couldn't make a preview".to_string())
    };
    let _ = fs::remove_dir_all(&tmp);
    result
}

fn parse_item(text: &str) -> Result<Item, String> {
    let rest = text.strip_prefix("---\n").ok_or("Missing frontmatter")?;
    let end = rest.find("\n---").ok_or("Frontmatter is not closed")?;
    let front: ItemFront = serde_yaml_ng::from_str(&rest[..end]).map_err(|e| e.to_string())?;
    let body = rest[end + 4..].trim_start_matches(['\r', '\n']);
    Ok(Item { front, memo: body.to_string(), poster: None, poster_failed: false })
}

fn render_item(item: &Item) -> Result<String, String> {
    let yaml = serde_yaml_ng::to_string(&item.front).map_err(|e| e.to_string())?;
    Ok(format!("---\n{yaml}---\n{}", item.memo))
}

/// Reads one item by id, with its cached poster if any.
pub(crate) fn load_item(library: &Path, id: &str) -> Result<Item, String> {
    check_id(id)?;
    let text = fs::read_to_string(library.join("items").join(format!("{id}.md"))).map_err(|e| e.to_string())?;
    Ok(with_poster(library, parse_item(&text)?))
}

fn read_all(app: &AppHandle) -> Result<Vec<Item>, String> {
    let library = PathBuf::from(library_path(app)?);
    let dir = library.join("items");
    let mut items = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.extension().is_none_or(|ext| ext != "md") {
            continue;
        }
        match fs::read_to_string(&path).map_err(|e| e.to_string()).and_then(|t| parse_item(&t)) {
            Ok(item) => items.push(with_poster(&library, item)),
            Err(e) => eprintln!("[loopnote] skip {}: {e}", path.display()),
        }
    }
    items.sort_by(|a, b| (&a.front.created, &a.front.id).cmp(&(&b.front.created, &b.front.id)));
    Ok(items)
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let file = fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn kind_for(ext: &str) -> Option<&'static str> {
    match ext {
        "png" | "jpg" | "jpeg" | "webp" => Some("image"),
        "gif" => Some("gif"),
        "mp4" | "mov" | "m4v" | "webm" => Some("video"),
        "psd" | "psb" => Some("psd"),
        "ai" => Some("ai"),
        "pdf" => Some("pdf"),
        _ => None,
    }
}

/// Keeps the original name readable but safe as a single file name.
fn safe_name(name: &str) -> String {
    name.chars()
        .map(|c| if c == '/' || c == ':' || c.is_control() { '_' } else { c })
        .collect()
}

#[tauri::command]
pub fn list_items(app: AppHandle) -> Result<Vec<Item>, String> {
    read_all(&app)
}

/// Async so hashing a large video or running Quick Look does not block the UI thread.
#[tauri::command]
pub async fn import_file(app: AppHandle, path: String) -> Result<ImportResult, String> {
    let source = Path::new(&path);
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_lowercase)
        .unwrap_or_default();
    let kind = kind_for(&ext).ok_or_else(|| format!(".{ext} files aren't supported yet. Use images (png, jpg, webp), GIF, video (mp4, mov, webm), PSD, AI or PDF."))?;

    let hash = sha256_file(source)?;
    if let Some(item) = read_all(&app)?
        .into_iter()
        .find(|i| i.front.hash.as_deref() == Some(hash.as_str()))
    {
        return Ok(ImportResult { item, reused: true });
    }

    let library = PathBuf::from(library_path(&app)?);
    let id = ulid::Ulid::generate().to_string();
    let stem = source.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let file = format!("assets/{id}-{}.{ext}", safe_name(stem));
    fs::copy(source, library.join(&file)).map_err(|e| format!("Couldn't copy the file: {e}"))?;

    // Documents: Quick Look poster now; size from the file header (PSD) or the poster.
    let poster = matches!(kind, "psd" | "ai" | "pdf")
        .then(|| quicklook_poster(&library, &file, &id).ok())
        .flatten();
    let size = imagesize::size(library.join(&file))
        .ok()
        .or_else(|| poster.as_ref().and_then(|p| imagesize::size(library.join(p)).ok()));
    let item = Item {
        front: ItemFront {
            id: id.clone(),
            kind: kind.to_string(),
            file: Some(file),
            hash: Some(hash),
            source: None,
            tags: Vec::new(),
            width: size.map(|s| s.width as u32),
            height: size.map(|s| s.height as u32),
            created: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
            extra: BTreeMap::new(),
        },
        memo: String::new(),
        poster,
        poster_failed: false,
    };
    write_tracked(&items_dir(&app)?.join(format!("{id}.md")), render_item(&item)?.as_bytes())?;
    Ok(ImportResult { item, reused: false })
}

/// ⌘V with an image on the clipboard (a screenshot, a copied picture): saves it as a PNG and
/// imports it like a dropped file. Returns None when the clipboard holds no image.
#[tauri::command]
pub async fn paste_image(app: AppHandle) -> Result<Option<ImportResult>, String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let Ok(image) = app.clipboard().read_image() else { return Ok(None) };
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, image.width(), image.height());
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(image.rgba()).map_err(|e| format!("Couldn't encode the image: {e}"))?;
    }
    let dir = PathBuf::from(library_path(&app)?).join(".cache");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = chrono::Local::now().format("Pasted image %Y-%m-%d %H.%M.%S.png").to_string();
    let tmp = dir.join(name);
    fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    let result = import_file(app, tmp.to_string_lossy().into_owned()).await;
    let _ = fs::remove_file(&tmp);
    result.map(Some)
}

/// Sets or removes (null) frontmatter fields; "memo" replaces the body.
#[tauri::command]
pub fn update_item(
    app: AppHandle,
    id: String,
    patch: serde_json::Map<String, serde_json::Value>,
) -> Result<Item, String> {
    check_id(&id)?;
    let library = PathBuf::from(library_path(&app)?);
    let path = library.join("items").join(format!("{id}.md"));
    let mut item = parse_item(&fs::read_to_string(&path).map_err(|e| e.to_string())?)?;
    let mut front = serde_yaml_ng::to_value(&item.front).map_err(|e| e.to_string())?;
    let map = front.as_mapping_mut().ok_or("Frontmatter is not a map")?;
    for (key, value) in patch {
        if key == "memo" {
            item.memo = value.as_str().unwrap_or_default().to_string();
        } else if READ_ONLY.contains(&key.as_str()) {
            return Err(format!("{key} can't be changed"));
        } else if value.is_null() {
            map.remove(key.as_str());
        } else {
            let value = serde_yaml_ng::to_value(&value).map_err(|e| e.to_string())?;
            map.insert(key.into(), value);
        }
    }
    item.front = serde_yaml_ng::from_value(front).map_err(|e| e.to_string())?;
    write_tracked(&path, render_item(&item)?.as_bytes())?;
    Ok(with_poster(&library, item))
}

/// Stores a JPEG poster frame captured by the webview.
#[tauri::command]
pub fn save_poster(app: AppHandle, id: String, data: Vec<u8>) -> Result<String, String> {
    check_id(&id)?;
    let library = PathBuf::from(library_path(&app)?);
    let rel = poster_rel(&id, "jpg");
    let path = library.join(&rel);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(rel)
}

/// A text memo card: an item with no file whose body is the text.
#[tauri::command]
pub fn create_note(app: AppHandle, memo: String) -> Result<Item, String> {
    let id = ulid::Ulid::generate().to_string();
    let item = Item {
        front: ItemFront {
            id: id.clone(),
            kind: "note".to_string(),
            file: None,
            hash: None,
            source: None,
            tags: Vec::new(),
            width: None,
            height: None,
            created: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
            extra: BTreeMap::new(),
        },
        memo,
        poster: None,
        poster_failed: false,
    };
    write_tracked(&items_dir(&app)?.join(format!("{id}.md")), render_item(&item)?.as_bytes())?;
    Ok(item)
}

/// Deletes an item from the library: its markdown, original and poster go to the Trash,
/// and its cards leave every board. Returns how many boards changed.
#[tauri::command]
pub fn delete_item(app: AppHandle, id: String) -> Result<usize, String> {
    check_id(&id)?;
    let library = PathBuf::from(library_path(&app)?);
    let md = library.join("items").join(format!("{id}.md"));
    let item = with_poster(&library, parse_item(&fs::read_to_string(&md).map_err(|e| e.to_string())?)?);
    let changed = crate::boards::remove_item_from_boards(&app, &id)?;
    if let Some(file) = &item.front.file {
        crate::move_to_trash(&app, &library.join(file))?;
    }
    if let Some(poster) = &item.poster {
        let _ = fs::remove_file(library.join(poster)); // cache only, no need to keep it
    }
    crate::move_to_trash(&app, &md)?;
    Ok(changed)
}

/// A YouTube / Instagram / web link card. `url` is already normalised by the frontend,
/// so the same video pasted twice reuses one item. Width and height only set the card shape.
#[tauri::command]
pub fn create_link(
    app: AppHandle,
    url: String,
    platform: String,
    width: u32,
    height: u32,
) -> Result<ImportResult, String> {
    if let Some(item) = read_all(&app)?
        .into_iter()
        .find(|i| i.front.kind == "link" && i.front.source.as_deref() == Some(url.as_str()))
    {
        return Ok(ImportResult { item, reused: true });
    }
    let id = ulid::Ulid::generate().to_string();
    let mut extra = BTreeMap::new();
    extra.insert("platform".to_string(), serde_yaml_ng::Value::String(platform));
    let item = Item {
        front: ItemFront {
            id: id.clone(),
            kind: "link".to_string(),
            file: None,
            hash: None,
            source: Some(url),
            tags: Vec::new(),
            width: Some(width),
            height: Some(height),
            created: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
            extra,
        },
        memo: String::new(),
        poster: None,
        poster_failed: false,
    };
    write_tracked(&items_dir(&app)?.join(format!("{id}.md")), render_item(&item)?.as_bytes())?;
    Ok(ImportResult { item, reused: false })
}

/// Rebuilds a missing Quick Look poster (e.g. after .cache was cleared).
#[tauri::command]
pub async fn make_poster(app: AppHandle, id: String) -> Result<Item, String> {
    check_id(&id)?;
    let library = PathBuf::from(library_path(&app)?);
    let item = parse_item(
        &fs::read_to_string(library.join("items").join(format!("{id}.md"))).map_err(|e| e.to_string())?,
    )?;
    let file = item.front.file.clone().ok_or("This item has no file")?;
    if with_poster(&library, item.clone()).poster_failed {
        return Err("Quick Look couldn't read this file".to_string());
    }
    quicklook_poster(&library, &file, &id)?;
    Ok(with_poster(&library, item))
}

/// Opens the original in its default app (Photoshop, Illustrator, a video player…).
#[tauri::command]
pub fn open_original(app: AppHandle, id: String) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    check_id(&id)?;
    let library = PathBuf::from(library_path(&app)?);
    let item = parse_item(
        &fs::read_to_string(library.join("items").join(format!("{id}.md"))).map_err(|e| e.to_string())?,
    )?;
    // Links open in the browser; files open in their default app.
    if item.front.file.is_none() {
        let url = item.front.source.ok_or("This item has no file or link")?;
        if !url.starts_with("https://") && !url.starts_with("http://") {
            return Err("Only http(s) links can be opened".into());
        }
        if !crate::is_selftest() {
            app.opener().open_url(&url, None::<&str>).map_err(|e| e.to_string())?;
        }
        return Ok(url);
    }
    let path = library.join(item.front.file.unwrap());
    let path = path.to_string_lossy().into_owned();
    // The selftest must not launch Photoshop on the developer's machine.
    if !crate::is_selftest() {
        app.opener().open_path(&path, None::<&str>).map_err(|e| e.to_string())?;
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_keeps_unknown_fields() {
        let text = "---\nid: A1\ntype: video\nfile: assets/A1-x.mp4\ntags: [마스크, 이징]\nloop: { in: 1.2, out: 3.4 }\ncreated: 2026-11-22T23:40:00+09:00\n---\n첫 등장 때 좋음.\n";
        let item = parse_item(text).unwrap();
        assert_eq!(item.front.tags, vec!["마스크", "이징"]);
        assert_eq!(item.memo, "첫 등장 때 좋음.\n");
        let again = parse_item(&render_item(&item).unwrap()).unwrap();
        assert!(again.front.extra.contains_key("loop"));
        assert_eq!(again.memo, item.memo);
    }
}
