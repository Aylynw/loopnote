//! Watches `items/` and `boards/` so edits made outside the app (a text editor, Finder,
//! later the MCP server) show up live. Files the app wrote itself are recognised by a
//! content digest and ignored, so the app never reacts to its own saves.

use std::collections::HashMap;
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use notify_debouncer_mini::{
    DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer,
    notify::{RecommendedWatcher, RecursiveMode},
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::items::{Item, load_item};

/// Last content the app wrote to each path.
static WRITTEN: LazyLock<Mutex<HashMap<PathBuf, u64>>> = LazyLock::new(Default::default);

fn digest(bytes: &[u8]) -> u64 {
    let mut h = DefaultHasher::new();
    bytes.hash(&mut h);
    h.finish()
}

/// FSEvents reports resolved paths (e.g. /private/tmp for /tmp), so compare resolved paths.
fn key(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Remembers that the app is about to put `bytes` at `path`. Call after the file exists.
pub fn remember(path: &Path, bytes: &[u8]) {
    WRITTEN.lock().unwrap().insert(key(path), digest(bytes));
}

/// Writes a file and remembers it as the app's own write.
pub fn write_tracked(path: &Path, bytes: &[u8]) -> Result<(), String> {
    fs::write(path, bytes).map_err(|e| format!("{}: {e}", path.display()))?;
    remember(path, bytes);
    Ok(())
}

fn is_own_write(path: &Path) -> bool {
    let Ok(bytes) = fs::read(path) else { return false };
    WRITTEN.lock().unwrap().get(&key(path)) == Some(&digest(&bytes))
}

#[derive(Serialize, Clone)]
struct Change {
    kind: &'static str,
    id: String,
    removed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    item: Option<Item>,
}

fn change_for(library: &Path, path: &Path) -> Option<Change> {
    let dir = path.parent()?.file_name()?.to_str()?;
    let ext = path.extension()?.to_str()?;
    let id = path.file_stem()?.to_str()?.to_string();
    let kind = match (dir, ext) {
        ("items", "md") => "item",
        ("boards", "json") => "board",
        _ => return None,
    };
    if !path.exists() {
        return Some(Change { kind, id, removed: true, item: None });
    }
    if is_own_write(path) {
        return None;
    }
    let item = if kind == "item" {
        // A half-saved file from an editor may not parse yet; the next save will.
        Some(load_item(library, &id).ok()?)
    } else {
        None
    };
    Some(Change { kind, id, removed: false, item })
}

pub struct Watcher(Mutex<Option<Debouncer<RecommendedWatcher>>>);

impl Watcher {
    pub fn new() -> Self {
        Watcher(Mutex::new(None))
    }
}

/// (Re)starts watching the library. Replacing the debouncer stops the previous watch.
pub fn watch_library(app: &AppHandle, library: &Path) -> Result<(), String> {
    let handle = app.clone();
    let root = library.to_path_buf();
    let mut debouncer = new_debouncer(Duration::from_millis(300), move |res: DebounceEventResult| {
        let events = match res {
            Ok(DebouncedEventBatch::Events(events)) => events,
            // The OS dropped events; the frontend reloads everything from disk.
            Ok(DebouncedEventBatch::Rescan) => {
                let _ = handle.emit("library-rescan", ());
                return;
            }
            _ => return,
        };
        let mut seen = std::collections::HashSet::new();
        let changes: Vec<Change> = events
            .iter()
            .filter(|e| seen.insert(e.path.clone()))
            .filter_map(|e| change_for(&root, &e.path))
            .collect();
        if !changes.is_empty() {
            let _ = handle.emit("library-changed", changes);
        }
    })
    .map_err(|e| e.to_string())?;
    for dir in ["items", "boards"] {
        debouncer
            .watcher()
            .watch(&library.join(dir), RecursiveMode::NonRecursive)
            .map_err(|e| e.to_string())?;
    }
    *app.state::<Watcher>().0.lock().unwrap() = Some(debouncer);
    Ok(())
}
