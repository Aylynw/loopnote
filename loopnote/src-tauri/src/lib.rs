mod boards;
mod items;
mod watch;

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const LIBRARY_DIRS: [&str; 4] = ["assets", "items", "boards", ".cache"];

#[derive(Serialize, Deserialize, Default)]
struct AppConfig {
    library: Option<String>,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    // The selftest must not overwrite the real library choice.
    let name = if selftest_config().is_some() { "config.selftest.json" } else { "config.json" };
    Ok(dir.join(name))
}

fn read_config(app: &AppHandle) -> AppConfig {
    config_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_config(app: &AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

/// Creates the library folder structure and lets the webview load files from it.
fn open_library(app: &AppHandle, path: &Path) -> Result<(), String> {
    for dir in LIBRARY_DIRS {
        fs::create_dir_all(path.join(dir))
            .map_err(|e| format!("{}: {}", path.join(dir).display(), e))?;
    }
    app.asset_protocol_scope()
        .allow_directory(path, true)
        .map_err(|e| e.to_string())?;
    watch::watch_library(app, path)
}

#[tauri::command]
fn default_library_path(app: AppHandle) -> Result<String, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(home.join("Loopnote").to_string_lossy().into_owned())
}

/// Returns the saved library path, re-opening it, or None on first run.
#[tauri::command]
fn get_library(app: AppHandle) -> Result<Option<String>, String> {
    match read_config(&app).library {
        Some(lib) => {
            open_library(&app, Path::new(&lib))?;
            Ok(Some(lib))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn set_library(app: AppHandle, path: String) -> Result<String, String> {
    open_library(&app, Path::new(&path))?;
    write_config(&app, &AppConfig { library: Some(path.clone()) })?;
    Ok(path)
}

pub(crate) fn library_path(app: &AppHandle) -> Result<String, String> {
    read_config(app).library.ok_or_else(|| "라이브러리 폴더가 없어요".to_string())
}

#[derive(Serialize)]
struct SelfTest {
    library: String,
    samples: Vec<String>,
}

/// Dev-only hook: LOOPNOTE_SELFTEST=<library> (and LOOPNOTE_SAMPLES=<a,b>) runs the frontend selftest
/// against a throwaway library and prints results to stdout.
#[tauri::command]
fn selftest_config() -> Option<SelfTest> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let library = std::env::var("LOOPNOTE_SELFTEST").ok()?;
    let samples = std::env::var("LOOPNOTE_SAMPLES")
        .map(|s| s.split(',').map(String::from).collect())
        .unwrap_or_default();
    Some(SelfTest { library, samples })
}

/// Moves a file to the macOS Trash. The selftest uses a folder inside its throwaway
/// library instead, so test files never land in the real Trash.
pub(crate) fn move_to_trash(app: &AppHandle, path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    if is_selftest() {
        let dir = PathBuf::from(library_path(app)?).join(".selftest-trash");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let name = path.file_name().ok_or("파일 이름이 없어요")?;
        return fs::rename(path, dir.join(name)).map_err(|e| e.to_string());
    }
    trash::delete(path).map_err(|e| format!("휴지통으로 옮기지 못했어요: {e}"))
}

pub(crate) fn is_selftest() -> bool {
    selftest_config().is_some()
}

/// Selftest only: writes (or deletes, with None) a library file the way an outside
/// editor would, without registering it as the app's own write.
#[tauri::command]
fn selftest_write(app: AppHandle, rel: String, text: Option<String>) -> Result<(), String> {
    if !is_selftest() || rel.contains("..") {
        return Err("selftest only".into());
    }
    let path = PathBuf::from(library_path(&app)?).join(rel);
    match text {
        Some(t) => fs::write(path, t).map_err(|e| e.to_string()),
        None => fs::remove_file(path).map_err(|e| e.to_string()),
    }
}

#[tauri::command]
fn log_line(line: String) {
    println!("[loopnote] {line}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(watch::Watcher::new())
        .invoke_handler(tauri::generate_handler![
            default_library_path,
            get_library,
            set_library,
            boards::list_boards,
            boards::create_board,
            boards::load_board,
            boards::rename_board,
            boards::save_board_layout,
            items::list_items,
            items::import_file,
            items::update_item,
            items::save_poster,
            items::make_poster,
            items::open_original,
            items::create_note,
            items::delete_item,
            boards::delete_board,
            boards::board_usage,
            selftest_config,
            selftest_write,
            log_line
        ])
        .setup(|app| {
            // Dev only: LOOPNOTE_THEME=light|dark overrides the macOS appearance for screenshots.
            if cfg!(debug_assertions) {
                if let (Ok(theme), Some(window)) = (std::env::var("LOOPNOTE_THEME"), app.get_webview_window("main")) {
                    let theme = if theme == "light" { tauri::Theme::Light } else { tauri::Theme::Dark };
                    let _ = window.set_theme(Some(theme));
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
