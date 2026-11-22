import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { BoardCanvas } from "./BoardCanvas";
import { createBoard, deleteBoard, listBoards, renameBoard, type BoardMeta } from "./boards";
import { confirmAction } from "./confirm";
import { LibraryView } from "./LibraryView";
import { ItemsContext, listItems, type Item } from "./items";
import { LIBRARY } from "./Sidebar";
import { Sidebar } from "./Sidebar";
import { runSelftest } from "./selftest";
import { testHooks } from "./testHooks";

const LAST_BOARD_KEY = "loopnote.lastBoard";

function readLastBoard() {
  try {
    return localStorage.getItem(LAST_BOARD_KEY);
  } catch {
    return null;
  }
}

function writeLastBoard(id: string) {
  try {
    localStorage.setItem(LAST_BOARD_KEY, id);
  } catch {
    // Only a convenience; ignore blocked storage.
  }
}

type Props = { library: string; selftest: { samples: string[]; only?: string | null } | null };

export function Workspace({ library, selftest }: Props) {
  const [boards, setBoards] = useState<BoardMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [items, setItems] = useState<Map<string, Item> | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped when the open board's file changes outside the app, to reload the canvas. */
  const [boardVersion, setBoardVersion] = useState(0);
  const started = useRef(false);
  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  const select = useCallback((id: string) => {
    setActiveId(id || null);
    if (id) writeLastBoard(id);
  }, []);

  const refresh = useCallback(async () => setBoards(await listBoards()), []);

  const addItem = useCallback(
    (item: Item) => setItems((m) => new Map(m ?? []).set(item.id, item)),
    [],
  );
  const removeItem = useCallback(
    (id: string) =>
      setItems((m) => {
        const next = new Map(m ?? []);
        next.delete(id);
        return next;
      }),
    [],
  );
  testHooks.addItem = addItem;
  const itemsValue = useMemo(
    () => (items ? { library, items, addItem, removeItem } : null),
    [library, items, addItem, removeItem],
  );

  useEffect(() => {
    // StrictMode runs effects twice in dev; never create the first board twice.
    if (started.current) return;
    started.current = true;
    (async () => {
      // Items load first: the canvas drops cards whose item is missing.
      const all = await listItems();
      setItems(new Map(all.map((i) => [i.id, i])));
      let list = await listBoards();
      if (list.length === 0) {
        await createBoard("Board 1");
        list = await listBoards();
      }
      setBoards(list);
      const last = readLastBoard();
      select(last === LIBRARY ? LIBRARY : (list.find((b) => b.id === last)?.id ?? list[0].id));
      if (selftest) runSelftest({ refresh, select, samples: selftest.samples, only: selftest.only ?? null });
    })().catch((e) => setError(`Couldn't read the boards. ${e}`));
  }, [refresh, select, selftest]);

  // Edits made outside the app (text editor, Finder, MCP) arrive from the folder watcher.
  useEffect(() => {
    type Change = { kind: "item" | "board"; id: string; removed: boolean; item?: Item };
    const reloadAll = async () => {
      const all = await listItems();
      setItems(new Map(all.map((i) => [i.id, i])));
      setBoards(await listBoards());
      setBoardVersion((v) => v + 1);
    };
    const offChanged = listen<Change[]>("library-changed", async ({ payload }) => {
      testHooks.changesSeen = (testHooks.changesSeen ?? 0) + payload.length;
      let boardsChanged = false;
      for (const c of payload) {
        if (c.kind === "item") {
          if (c.removed) removeItem(c.id);
          else if (c.item) addItem(c.item);
        } else {
          boardsChanged = true;
          if (c.id === activeRef.current) {
            if (c.removed) setActiveId(LIBRARY);
            else setBoardVersion((v) => v + 1);
          }
        }
      }
      if (boardsChanged) setBoards(await listBoards());
    });
    const offRescan = listen("library-rescan", () => {
      reloadAll().catch((e) => setError(`Couldn't reload the library. ${e}`));
    });
    return () => {
      offChanged.then((f) => f());
      offRescan.then((f) => f());
    };
  }, [addItem, removeItem]);

  async function create() {
    try {
      const meta = await createBoard(`Board ${boards.length + 1}`);
      setBoards((bs) => [...bs, meta]);
      select(meta.id);
    } catch (e) {
      setError(`Couldn't create the board. ${e}`);
    }
  }

  async function remove(id: string) {
    const name = boards.find((b) => b.id === id)?.name ?? "";
    const ok = await confirmAction(
      "Delete board",
      `Delete "${name}"? The board file goes to the Trash. Its cards stay in the library.`,
      "Delete",
    );
    if (!ok) return;
    try {
      await deleteBoard(id);
      let list = await listBoards();
      if (list.length === 0) {
        await createBoard("Board 1");
        list = await listBoards();
      }
      setBoards(list);
      if (activeId === id) select(list[0].id);
    } catch (e) {
      setError(`Couldn't delete the board. ${e}`);
    }
  }

  async function rename(id: string, name: string) {
    try {
      await renameBoard(id, name);
      setBoards((bs) => bs.map((b) => (b.id === id ? { ...b, name } : b)));
    } catch (e) {
      setError(`Couldn't rename the board. ${e}`);
    }
  }

  return (
    <div className="workspace">
      <Sidebar
        boards={boards}
        activeId={activeId}
        library={library}
        onSelect={select}
        onCreate={create}
        onRename={rename}
        onDelete={remove}
      />
      <main className="canvas">
        {error && <p className="canvas-error error">{error}</p>}
        {activeId && itemsValue && (
          <ItemsContext.Provider value={itemsValue}>
            {activeId === LIBRARY ? (
              <LibraryView boards={boards} onOpenBoard={select} />
            ) : (
              <BoardCanvas
                key={`${activeId}:${boardVersion}`}
                boardId={activeId}
                name={boards.find((b) => b.id === activeId)?.name ?? ""}
              />
            )}
          </ItemsContext.Provider>
        )}
      </main>
    </div>
  );
}
