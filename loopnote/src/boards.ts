import { invoke } from "@tauri-apps/api/core";

export type Viewport = { x: number; y: number; zoom: number };
/** A card's place on one board. Its content lives in items/<item>.md. */
export type BoardCard = { id: string; item: string; x: number; y: number; w: number; h: number };
export type BoardMeta = { id: string; name: string; created: string };
export type Side = "top" | "right" | "bottom" | "left";
/** A connector between two cards on the same board. */
export type BoardEdge = { id: string; from: string; to: string; fromSide: Side; toSide: Side; label: string };
/** Boards saved before connectors existed have no `edges`. */
export type Board = BoardMeta & { version: 1; viewport: Viewport; cards: BoardCard[]; edges?: BoardEdge[] };

export const listBoards = () => invoke<BoardMeta[]>("list_boards");
export const createBoard = (name: string) => invoke<BoardMeta>("create_board", { name });
export const loadBoard = (id: string) => invoke<Board>("load_board", { id });
export const renameBoard = (id: string, name: string) => invoke<void>("rename_board", { id, name });
export const deleteBoard = (id: string) => invoke<void>("delete_board", { id });
/** item id → ids of the boards it is placed on */
export const boardUsage = () => invoke<Record<string, string[]>>("board_usage");
export const saveBoardLayout = (id: string, viewport: Viewport, cards: BoardCard[], edges: BoardEdge[] = []) =>
  invoke<void>("save_board_layout", { id, viewport, cards, edges });
