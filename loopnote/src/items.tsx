import { createContext, useContext } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export type Item = {
  id: string;
  type: "image" | "gif" | "video" | "psd" | "ai" | "pdf" | "note" | "link";
  file?: string;
  hash?: string;
  source?: string;
  tags: string[];
  width?: number;
  height?: number;
  created: string;
  memo: string;
  /** Library-relative cached poster frame (videos). */
  poster?: string;
  /** Quick Look could not render this file; the app will not retry. */
  posterFailed?: boolean;
  // Video fields
  duration?: number;
  fps?: number;
  loop?: { in: number; out: number };
  speed?: number;
  [extra: string]: unknown;
};

export const listItems = () => invoke<Item[]>("list_items");
export const importFile = (path: string) =>
  invoke<{ item: Item; reused: boolean }>("import_file", { path });

/** Sets fields; null removes a field. "memo" replaces the body. */
export const updateItem = (id: string, patch: Record<string, unknown>) =>
  invoke<Item>("update_item", { id, patch });
export const savePoster = (id: string, data: Uint8Array) =>
  invoke<string>("save_poster", { id, data: Array.from(data) });

export const createNote = (memo: string) => invoke<Item>("create_note", { memo });
/** Imports the image on the clipboard as a PNG; null when there is no image. */
export const pasteImage = () => invoke<{ item: Item; reused: boolean } | null>("paste_image");
/** Moves the item's files to the Trash and removes its cards from every board. */
export const deleteItem = (id: string) => invoke<number>("delete_item", { id });
export const createLink = (url: string, platform: string, width: number, height: number) =>
  invoke<{ item: Item; reused: boolean }>("create_link", { url, platform, width, height });
export const makePoster = (id: string) => invoke<Item>("make_poster", { id });
export const openOriginal = (id: string) => invoke<string>("open_original", { id });

type ItemsValue = {
  library: string;
  items: Map<string, Item>;
  addItem: (item: Item) => void;
  removeItem: (id: string) => void;
};

export const ItemsContext = createContext<ItemsValue | null>(null);

export function useItems() {
  const value = useContext(ItemsContext);
  if (!value) throw new Error("ItemsContext missing");
  return value;
}

export const assetSrc = (library: string, file: string) => convertFileSrc(`${library}/${file}`);

/** Initial card size: the item's aspect ratio, longest side 320. */
export function cardSize(item: Item) {
  const LONG = 320;
  if (item.type === "note") return { w: 240, h: 160 };
  if (!item.width || !item.height) return { w: 240, h: 180 };
  const scale = LONG / Math.max(item.width, item.height);
  return { w: Math.round(item.width * scale), h: Math.round(item.height * scale) };
}
