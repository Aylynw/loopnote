import { useCallback, useEffect, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  MarkerType,
  NodeChangeset,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  ViewportPortal,
  type Connection,
  type EdgeChangeset,
  type NodeChange,
  type Viewport,
} from "@xyflow/react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import "@xyflow/react/dist/style.css";
import {
  loadBoard,
  saveBoardLayout,
  type Board,
  type BoardCard,
  type BoardEdge,
  type Side,
} from "./boards";
import { CardNode, type CardNodeType } from "./CardNode";
import { align, boundsOf, distribute, snap, type AlignMode, type Guide, type Rect } from "./canvas/geometry";
import { useHistory } from "./canvas/history";
import { LabeledEdge, type LabeledEdgeType } from "./canvas/LabeledEdge";
import { AlignPanel, BoardPanel, EdgePanel } from "./canvas/Panels";
import { Toolbar, type Tool } from "./canvas/Toolbar";
import { cardSize, createLink, createNote, importFile, openOriginal, useItems } from "./items";
import { linkShape, parseLink } from "./links";
import { Inspector } from "./Inspector";
import { isTyping } from "./keys";
import { testHooks } from "./testHooks";
import { probeVideo } from "./video";

const nodeTypes = { card: CardNode };
const edgeTypes = { labeled: LabeledEdge };
const SAVE_DELAY_MS = 400;
const STACK_OFFSET = 32;
const PASTE_OFFSET = 24;
/** Snap distance in screen pixels. */
const SNAP_PX = 6;
const ARROW = { type: MarkerType.ArrowClosed, width: 18, height: 18 };
const FILE_FILTERS = [
  { name: "References", extensions: ["png", "jpg", "jpeg", "webp", "gif", "mp4", "mov", "m4v", "webm", "psd", "psb", "ai", "pdf"] },
];

type Snapshot = { cards: BoardCard[]; edges: BoardEdge[] };

/** Copied cards survive switching boards, like Figma's clipboard. */
let clipboard: Snapshot | null = null;
/**
 * Written to the system clipboard on ⌘C so ⌘V knows whether the user last copied cards
 * here or a link somewhere else.
 */
const CARDS_MARKER = "loopnote:cards";

const toNode = (c: BoardCard, selected = false): CardNodeType => ({
  id: c.id,
  type: "card",
  position: { x: c.x, y: c.y },
  width: c.w,
  height: c.h,
  selected,
  data: { item: c.item },
});

const toCard = (n: CardNodeType): BoardCard => ({
  id: n.id,
  item: n.data.item,
  x: Math.round(n.position.x),
  y: Math.round(n.position.y),
  w: Math.round(n.width ?? n.measured?.width ?? 240),
  h: Math.round(n.height ?? n.measured?.height ?? 180),
});

const toFlowEdge = (e: BoardEdge, selected = false): LabeledEdgeType => ({
  id: e.id,
  source: e.from,
  target: e.to,
  sourceHandle: e.fromSide,
  targetHandle: e.toSide,
  type: "labeled",
  markerEnd: ARROW,
  selected,
  data: { label: e.label },
});

const toBoardEdge = (e: LabeledEdgeType): BoardEdge => ({
  id: e.id,
  from: e.source,
  to: e.target,
  fromSide: (e.sourceHandle ?? "right") as Side,
  toSide: (e.targetHandle ?? "left") as Side,
  label: e.data?.label ?? "",
});

const rectOf = (n: CardNodeType): Rect & { id: string } => {
  const c = toCard(n);
  return { id: n.id, x: n.position.x, y: n.position.y, w: c.w, h: c.h };
};

/** Only changes the user made should be written back; measuring and selecting should not. */
const isEdit = (c: NodeChange<CardNodeType>) =>
  (c.type === "position" && c.dragging !== undefined) ||
  (c.type === "dimensions" && c.resizing !== undefined) ||
  c.type === "remove";

const fileName = (path: string) => path.split("/").pop() ?? path;

/** Copies of cards and the connectors between them, with fresh ids, shifted by `offset`. */
function cloneSnapshot(snap: Snapshot, offset: number): Snapshot {
  const ids = new Map(snap.cards.map((c) => [c.id, crypto.randomUUID()]));
  return {
    cards: snap.cards.map((c) => ({ ...c, id: ids.get(c.id)!, x: c.x + offset, y: c.y + offset })),
    edges: snap.edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({ ...e, id: crypto.randomUUID(), from: ids.get(e.from)!, to: ids.get(e.to)! })),
  };
}

function Canvas({ board, name }: { board: Board; name: string }) {
  const { library, items, addItem } = useItems();
  // Cards whose item was deleted outside the app are dropped here and cleaned up on the next save.
  const [initial] = useState<Snapshot>(() => {
    const cards = board.cards.filter((c) => items.has(c.item));
    const ids = new Set(cards.map((c) => c.id));
    return { cards, edges: (board.edges ?? []).filter((e) => ids.has(e.from) && ids.has(e.to)) };
  });
  const [nodes, setNodes, onNodesChange] = useNodesState<CardNodeType>(initial.cards.map((c) => toNode(c)));
  const [edges, setEdges, onEdgesChange] = useEdgesState<LabeledEdgeType>(initial.edges.map((e) => toFlowEdge(e)));
  const history = useHistory<Snapshot>(initial);
  const [tool, setTool] = useState<Tool>("select");
  const [guides, setGuides] = useState<Guide[]>([]);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const rf = useReactFlow<CardNodeType, LabeledEdgeType>();
  const frameRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;
  const viewportRef = useRef<Viewport>(board.viewport);
  const timer = useRef<number | null>(null);
  const pasteCount = useRef(0);

  const snapshot = (): Snapshot => ({
    cards: nodesRef.current.map(toCard),
    edges: edgesRef.current.map(toBoardEdge),
  });

  const write = useCallback(
    (snap: Snapshot) =>
      saveBoardLayout(board.id, viewportRef.current, snap.cards, snap.edges).catch((e) =>
        setNotice({ text: `Couldn't save the board. ${e}`, error: true }),
      ),
    [board.id],
  );

  // Every settled change is one undo step and one save.
  const save = useCallback(() => {
    timer.current = null;
    const snap = snapshot();
    history.commit(snap);
    write(snap);
  }, [history, write]); // eslint-disable-line react-hooks/exhaustive-deps

  const scheduleSave = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = window.setTimeout(save, SAVE_DELAY_MS);
  }, [save]);

  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    save();
  }, [save]);

  // Switching boards unmounts this canvas: write any pending change first.
  useEffect(() => () => flush(), [flush]);

  // Undo keeps whatever is still selected, like Figma.
  const restore = useCallback(
    (snap: Snapshot) => {
      const selectedNodes = new Set(nodesRef.current.filter((n) => n.selected).map((n) => n.id));
      const selectedEdges = new Set(edgesRef.current.filter((e) => e.selected).map((e) => e.id));
      setNodes(snap.cards.map((c) => toNode(c, selectedNodes.has(c.id))));
      setEdges(snap.edges.map((e) => toFlowEdge(e, selectedEdges.has(e.id))));
      write(snap);
    },
    [setNodes, setEdges, write],
  );
  const undo = useCallback(() => {
    flush();
    const snap = history.undo();
    if (snap) restore(snap);
  }, [flush, history, restore]);
  const redo = useCallback(() => {
    flush();
    const snap = history.redo();
    if (snap) restore(snap);
  }, [flush, history, restore]);

  /** Adds cards (and connectors) as the new selection. */
  const place = useCallback(
    (snap: Snapshot) => {
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...snap.cards.map((c) => toNode(c, true))]);
      setEdges((es) => [...es.map((e) => ({ ...e, selected: false })), ...snap.edges.map((e) => toFlowEdge(e))]);
      scheduleSave();
    },
    [scheduleSave, setEdges, setNodes],
  );

  const selection = (): Snapshot => {
    const cards = nodesRef.current.filter((n) => n.selected).map(toCard);
    const ids = new Set(cards.map((c) => c.id));
    const edges = edgesRef.current.map(toBoardEdge).filter((e) => ids.has(e.from) && ids.has(e.to));
    return { cards, edges };
  };

  const copy = () => {
    const sel = selection();
    if (!sel.cards.length) return;
    clipboard = sel;
    pasteCount.current = 0;
    writeText(CARDS_MARKER).catch(() => {});
  };
  const pasteCards = () => {
    if (!clipboard) return;
    pasteCount.current += 1;
    place(cloneSnapshot(clipboard, PASTE_OFFSET * pasteCount.current));
  };
  /** ⌘V: a link on the system clipboard becomes a link card; otherwise paste copied cards. */
  const paste = async () => {
    const text = await readText().catch(() => "");
    if (text && text !== CARDS_MARKER && parseLink(text)) {
      const at = pointer.current ?? frameCenter();
      const error = await addLink(text, at.x, at.y);
      if (error) setNotice({ text: error, error: true });
      return;
    }
    pasteCards();
  };
  const duplicate = () => {
    const sel = selection();
    if (sel.cards.length) place(cloneSnapshot(sel, PASTE_OFFSET));
  };

  const moveTo = useCallback(
    (positions: { id: string; x: number; y: number }[]) => {
      const at = new Map(positions.map((p) => [p.id, p]));
      setNodes((ns) => ns.map((n) => (at.has(n.id) ? { ...n, position: { x: at.get(n.id)!.x, y: at.get(n.id)!.y } } : n)));
      scheduleSave();
    },
    [scheduleSave, setNodes],
  );
  const alignSelected = (mode: AlignMode) => {
    const rects = nodesRef.current.filter((n) => n.selected).map(rectOf);
    if (rects.length > 1) moveTo(align(rects, mode));
  };
  const distributeSelected = (axis: "h" | "v") => {
    const rects = nodesRef.current.filter((n) => n.selected).map(rectOf);
    if (rects.length > 2) moveTo(distribute(rects, axis));
  };

  const addNote = useCallback(
    async (clientX: number, clientY: number) => {
      try {
        const item = await createNote("");
        addItem(item);
        const { w, h } = cardSize(item);
        const at = rf.screenToFlowPosition({ x: clientX, y: clientY });
        setNodes((ns) => [
          ...ns.map((n) => ({ ...n, selected: false })),
          {
            id: crypto.randomUUID(),
            type: "card",
            position: { x: at.x - w / 2, y: at.y - h / 2 },
            width: w,
            height: h,
            selected: true,
            data: { item: item.id, autoEdit: true },
          },
        ]);
        scheduleSave();
      } catch (e) {
        setNotice({ text: `Couldn't create the note. ${e}`, error: true });
      }
    },
    [addItem, rf, scheduleSave, setNodes],
  );

  /** Adds a YouTube / Instagram / web link card. Returns an error message or null. */
  const addLink = useCallback(
    async (text: string, clientX: number, clientY: number): Promise<string | null> => {
      const link = parseLink(text);
      if (!link) return "That doesn't look like a link. Paste a full URL starting with https://";
      try {
        const shape = linkShape(link);
        const { item, reused } = await createLink(link.url, link.platform, shape.width, shape.height);
        addItem(item);
        const { w, h } = cardSize(item);
        const at = rf.screenToFlowPosition({ x: clientX, y: clientY });
        setNodes((ns) => [
          ...ns.map((n) => ({ ...n, selected: false })),
          {
            id: crypto.randomUUID(),
            type: "card",
            position: { x: at.x - w / 2, y: at.y - h / 2 },
            width: w,
            height: h,
            selected: true,
            data: { item: item.id },
          },
        ]);
        scheduleSave();
        setNotice(reused ? { text: "This link was already in the library, so only the card was added.", error: false } : null);
        return null;
      } catch (e) {
        return `Couldn't add the link. ${e}`;
      }
    },
    [addItem, rf, scheduleSave, setNodes],
  );

  const importAt = useCallback(
    async (paths: string[], clientX: number, clientY: number) => {
      const start = rf.screenToFlowPosition({ x: clientX, y: clientY });
      const added: CardNodeType[] = [];
      const failed: string[] = [];
      let reused = 0;
      for (const path of paths) {
        try {
          const result = await importFile(path);
          let item = result.item;
          if (result.reused) reused += 1;
          // Videos need size, fps and a poster before the card can be sized and shown.
          if (item.type === "video" && !item.fps) {
            item = await probeVideo(library, item).catch((e) => {
              failed.push(`${fileName(path)}: couldn't make a preview (${e})`);
              return item;
            });
          }
          addItem(item);
          const { w, h } = cardSize(item);
          const offset = added.length * STACK_OFFSET;
          added.push({
            id: crypto.randomUUID(),
            type: "card",
            position: { x: start.x - w / 2 + offset, y: start.y - h / 2 + offset },
            width: w,
            height: h,
            data: { item: item.id },
          });
        } catch (e) {
          failed.push(`${fileName(path)}: ${e}`);
        }
      }
      if (added.length) {
        setNodes((ns) => [...ns, ...added]);
        scheduleSave();
      }
      if (failed.length) {
        setNotice({ text: `Some files couldn't be added. ${failed.join(" / ")}`, error: true });
      } else if (reused) {
        setNotice({ text: `${reused === 1 ? "1 file was" : `${reused} files were`} already in the library, so only the card was added.`, error: false });
      } else {
        setNotice(null);
      }
    },
    [addItem, library, rf, scheduleSave, setNodes],
  );

  /** Last pointer position over the canvas; pasted links land there. */
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const frameCenter = () => {
    const r = frameRef.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };

  async function addFiles() {
    const picked = await open({ multiple: true, filters: FILE_FILTERS, title: "Add reference files" });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    if (paths.length) {
      const c = frameCenter();
      importAt(paths, c.x, c.y);
    }
  }

  const connect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      setEdges((es) => [
        ...es,
        toFlowEdge({
          id: crypto.randomUUID(),
          from: c.source,
          to: c.target,
          fromSide: (c.sourceHandle ?? "right") as Side,
          toSide: (c.targetHandle ?? "left") as Side,
          label: "",
        }),
      ]);
      scheduleSave();
    },
    [scheduleSave, setEdges],
  );

  const setEdgeLabel = (id: string, label: string) => {
    setEdges((es) => es.map((e) => (e.id === id ? { ...e, data: { label } } : e)));
    scheduleSave();
  };
  const removeEdge = (id: string) => {
    setEdges((es) => es.filter((e) => e.id !== id));
    scheduleSave();
  };

  // File drops from Finder.
  useEffect(() => {
    testHooks.importAt = importAt;
    const unlisten = getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload;
      setDragging(p.type === "enter" || p.type === "over");
      if (p.type === "drop") {
        // Tauri reports physical pixels; the canvas works in CSS pixels.
        const ratio = window.devicePixelRatio || 1;
        importAt(p.paths, p.position.x / ratio, p.position.y / ratio);
      }
    });
    return () => {
      unlisten.then((f) => f());
      if (testHooks.importAt === importAt) testHooks.importAt = undefined;
    };
  }, [importAt]);

  testHooks.connect = connect;

  // Figma / FigJam keyboard shortcuts. `code` is used because ⌥ changes `key` on macOS.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return;
    const mod = e.metaKey || e.ctrlKey;
    const run = (f: () => void) => {
      e.preventDefault();
      f();
    };
    switch (true) {
      case mod && e.code === "KeyZ": return run(e.shiftKey ? redo : undo);
      case mod && e.code === "KeyC": return run(copy);
      case mod && e.code === "KeyV": return run(() => void paste());
      case mod && e.code === "KeyD": return run(duplicate);
      case mod && e.code === "KeyA":
        return run(() => setNodes((ns) => ns.map((n) => ({ ...n, selected: true }))));
      case e.ctrlKey && e.altKey && e.code === "KeyH": return run(() => distributeSelected("h"));
      case e.ctrlKey && e.altKey && e.code === "KeyV": return run(() => distributeSelected("v"));
      case e.altKey && !mod: {
        const mode = ({ KeyA: "left", KeyD: "right", KeyW: "top", KeyS: "bottom", KeyH: "hcenter", KeyV: "vcenter" } as const)[
          e.code as "KeyA"
        ];
        return mode ? run(() => alignSelected(mode)) : undefined;
      }
      case e.shiftKey && e.code === "Digit1": return run(() => rf.fitView({ padding: 0.15, duration: 200 }));
      case e.shiftKey && e.code === "Digit0": return run(() => rf.zoomTo(1, { duration: 200 }));
      case mod || e.shiftKey: return;
      case e.code === "KeyV": return run(() => setTool("select"));
      case e.code === "KeyH": return run(() => setTool("hand"));
      case e.code === "KeyS": return run(() => setTool("note"));
      case e.code === "KeyX": return run(() => setTool("connect"));
      case e.code === "Escape": return run(() => setTool("select"));
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function onNodesChangeWithSnap(changes: NodeChangeset<CardNodeType>) {
    const list = changes.toArray();
    // Includes the final change on drop (dragging === false), or the drop would undo the snap.
    const isDrag = (c: NodeChange<CardNodeType>) => c.type === "position" && c.dragging !== undefined && !!c.position;
    const moving = list.filter(isDrag);
    const dropping = moving.length > 0 && moving.every((c) => c.type === "position" && c.dragging === false);
    if (moving.length) {
      // Snap the dragged group's bounds to the other cards' edges and centres.
      const ids = new Set(moving.map((c) => c.id));
      const rects = moving.map((c) => {
        const n = nodesRef.current.find((x) => x.id === c.id)!;
        const r = rectOf(n);
        const p = (c as { position: { x: number; y: number } }).position;
        return { ...r, x: p.x, y: p.y };
      });
      const others = nodesRef.current.filter((n) => !ids.has(n.id)).map(rectOf);
      const { dx, dy, guides } = snap(boundsOf(rects), others, SNAP_PX / rf.getZoom());
      setGuides(dropping ? [] : guides);
      if (dx || dy) {
        changes = new NodeChangeset<CardNodeType>(
          list.map((c) =>
            c.type === "position" && isDrag(c) && c.position
              ? {
                  ...c,
                  position: { x: c.position.x + dx, y: c.position.y + dy },
                  positionAbsolute: c.positionAbsolute && { x: c.positionAbsolute.x + dx, y: c.positionAbsolute.y + dy },
                }
              : c,
          ),
        );
      }
    }
    onNodesChange(changes);
    if (list.some(isEdit)) scheduleSave();
  }

  function onEdgesChangeAndSave(changes: EdgeChangeset<LabeledEdgeType>) {
    onEdgesChange(changes);
    if (changes.toArray().some((c) => c.type !== "select")) scheduleSave();
  }

  const selectedNodes = nodes.filter((n) => n.selected);
  const selectedEdges = edges.filter((e) => e.selected);
  const selectedItem = selectedNodes.length === 1 ? items.get(selectedNodes[0].data.item) : undefined;

  let panel: React.ReactNode;
  if (selectedNodes.length > 1) {
    panel = <AlignPanel count={selectedNodes.length} onAlign={alignSelected} onDistribute={distributeSelected} />;
  } else if (selectedItem) {
    panel = <Inspector key={selectedItem.id} item={selectedItem} />;
  } else if (selectedEdges.length === 1) {
    const e = selectedEdges[0];
    panel = (
      <EdgePanel label={e.data?.label ?? ""} onLabel={(l) => setEdgeLabel(e.id, l)} onDelete={() => removeEdge(e.id)} />
    );
  } else {
    panel = <BoardPanel name={name} cards={nodes.length} edges={edges.length} />;
  }

  return (
    <div className="board-view">
      <div
        ref={frameRef}
        className={`canvas-frame tool-${tool}${dragging ? " dragging" : ""}`}
        onMouseMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
        onMouseLeave={() => (pointer.current = null)}
        onDoubleClick={(e) => {
          // Double-clicking empty canvas makes a memo card there.
          if ((e.target as HTMLElement).classList.contains("react-flow__pane")) addNote(e.clientX, e.clientY);
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChangeWithSnap}
          onEdgesChange={onEdgesChangeAndSave}
          onConnect={connect}
          connectionMode={ConnectionMode.Loose}
          connectionLineType={ConnectionLineType.SmoothStep}
          onNodeDragStop={() => setGuides([])}
          onPaneClick={(e) => {
            if (tool !== "note") return;
            addNote(e.clientX, e.clientY);
            setTool("select");
          }}
          onNodeDoubleClick={(e, node) => {
            // Double-clicks on the video controls are for the controls, not for opening.
            if ((e.target as HTMLElement).closest(".video-controls")) return;
            if (!items.get(node.data.item)?.file) return;
            testHooks.lastOpened = node.data.item;
            openOriginal(node.data.item).catch((err) =>
              setNotice({ text: `Couldn't open the original. ${err}`, error: true }),
            );
          }}
          zoomOnDoubleClick={false}
          onMoveEnd={(_, viewport) => {
            viewportRef.current = viewport;
            scheduleSave();
          }}
          defaultViewport={board.viewport}
          minZoom={0.05}
          maxZoom={4}
          panOnScroll
          panOnDrag={tool === "hand" ? true : [1]}
          selectionOnDrag={tool === "select"}
          nodesDraggable={tool === "select"}
          elementsSelectable={tool !== "hand"}
          onlyRenderVisibleElements
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
          <ViewportPortal>
            <svg className="guides" width="1" height="1" aria-hidden>
              {guides.map((g, i) =>
                g.x !== undefined ? (
                  <line key={i} x1={g.x} y1={g.from} x2={g.x} y2={g.to} />
                ) : (
                  <line key={i} x1={g.from} y1={g.y} x2={g.to} y2={g.y} />
                ),
              )}
            </svg>
          </ViewportPortal>
        </ReactFlow>
        {nodes.length === 0 && (
          <p className="canvas-empty muted">
            Drop images, GIFs, videos, PSD, AI or PDF files here, or paste a YouTube or Reels link.
            <br />
            Double-click empty space to add a note.
          </p>
        )}
        <Toolbar
          tool={tool}
          onTool={setTool}
          onAddFiles={addFiles}
          onAddLink={(url) => {
            const c = frameCenter();
            return addLink(url, c.x, c.y);
          }}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onUndo={undo}
          onRedo={redo}
        />
        {notice && (
          <p className={`canvas-notice${notice.error ? " error" : ""}`} role="status">
            {notice.text}
            <button className="link" onClick={() => setNotice(null)}>Dismiss</button>
          </p>
        )}
      </div>
      <aside className="side-panel" aria-label="Properties">
        {panel}
      </aside>
    </div>
  );
}

export function BoardCanvas({ boardId, name }: { boardId: string; name: string }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBoard(null);
    loadBoard(boardId)
      .then((b) => !cancelled && setBoard(b))
      .catch((e) => !cancelled && setError(`Couldn't open the board. ${e}`));
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  if (error) return <p className="canvas-message error">{error}</p>;
  if (!board) return null;
  return (
    <ReactFlowProvider>
      <Canvas key={board.id} board={board} name={name} />
    </ReactFlowProvider>
  );
}
