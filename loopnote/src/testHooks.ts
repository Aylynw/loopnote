// Lets the selftest (debug Rust builds only, see selftest_config) call into the UI.
// Assigning these is harmless in a normal run: nothing reads them.
import type { Item } from "./items";

export const testHooks: {
  importAt?: (paths: string[], clientX: number, clientY: number) => Promise<void>;
  addItem?: (item: Item) => void;
  lastOpened?: string;
  /** Answer yes to confirmation dialogs (the native dialog would block the selftest). */
  autoConfirm?: boolean;
  /** How many outside-change events the workspace has received. */
  changesSeen?: number;
  connect?: (c: { source: string; target: string; sourceHandle: string; targetHandle: string }) => void;
} = {};
