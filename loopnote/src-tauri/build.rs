/// App commands are declared here so they get `allow-<name>` permissions. Bundled builds
/// load the UI from http://localhost (see `app_url` in lib.rs), and a capability for that
/// origin can only grant app commands that have permissions.
const COMMANDS: &[&str] = &[
    "default_library_path",
    "get_library",
    "set_library",
    "list_boards",
    "create_board",
    "load_board",
    "rename_board",
    "save_board_layout",
    "list_items",
    "import_file",
    "paste_image",
    "update_item",
    "save_poster",
    "make_poster",
    "open_original",
    "create_note",
    "create_link",
    "delete_item",
    "delete_board",
    "board_usage",
    "selftest_config",
    "selftest_write",
    "log_line",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
