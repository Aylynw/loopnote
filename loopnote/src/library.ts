import { invoke } from "@tauri-apps/api/core";

export const getLibrary = () => invoke<string | null>("get_library");
export const setLibrary = (path: string) => invoke<string>("set_library", { path });
export const defaultLibraryPath = () => invoke<string>("default_library_path");
export const selftestConfig = () => invoke<{ library: string; samples: string[]; only?: string | null } | null>("selftest_config");
export const logLine = (line: string) => invoke<void>("log_line", { line });
