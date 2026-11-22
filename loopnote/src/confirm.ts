import { ask } from "@tauri-apps/plugin-dialog";
import { testHooks } from "./testHooks";

/** Native yes/no dialog for destructive actions. */
export async function confirmAction(title: string, message: string, okLabel: string) {
  if (testHooks.autoConfirm) return true;
  return ask(message, { title, kind: "warning", okLabel, cancelLabel: "Cancel" });
}
