import { useEffect, useRef, useState } from "react";
import { useReactFlow, useViewport } from "@xyflow/react";

export type Tool = "select" | "hand" | "note" | "text" | "frame" | "shape" | "connect";

const ICONS: Record<string, React.ReactNode> = {
  select: <path d="M5 3l12 7-5.5 1.5L9 17z" />,
  hand: (
    <path d="M7 11V5.5a1.5 1.5 0 013 0V10m0-1.5V4a1.5 1.5 0 013 0v5m0-3a1.5 1.5 0 013 0v5m0-2.5a1.5 1.5 0 013 0V13a6 6 0 01-6 6h-1.5a6 6 0 01-5-2.7L4 13.5a1.5 1.5 0 012.5-1.6L7 13" />
  ),
  note: (
    <>
      <path d="M4 4h12v8l-4 4H4z" />
      <path d="M12 16v-4h4" />
    </>
  ),
  text: <path d="M4 5V3.5h12V5M10 3.5v13M7.5 16.5h5" />,
  frame: <path d="M6.5 2.5v15M13.5 2.5v15M2.5 6.5h15M2.5 13.5h15" />,
  shape: <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" />,
  connect: (
    <>
      <circle cx="5" cy="15" r="2" />
      <path d="M7 15h4V5h4" />
      <path d="M13 3l2 2-2 2" />
    </>
  ),
  file: (
    <>
      <path d="M6 3h6l4 4v10H6z" />
      <path d="M11 9v6M8 12h6" />
    </>
  ),
  link: (
    <>
      <path d="M8.5 11.5a3 3 0 004.2 0l2.6-2.6a3 3 0 00-4.2-4.2l-.9.9" />
      <path d="M11.5 8.5a3 3 0 00-4.2 0l-2.6 2.6a3 3 0 004.2 4.2l.9-.9" />
    </>
  ),
  undo: <path d="M8 6L4 10l4 4M4 10h8a4 4 0 010 8h-2" />,
  redo: <path d="M12 6l4 4-4 4m4-4H8a4 4 0 000 8h2" />,
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: "select", label: "Select", key: "V" },
  { tool: "hand", label: "Hand", key: "H" },
  { tool: "note", label: "Sticky note", key: "S" },
  { tool: "text", label: "Text", key: "T" },
  { tool: "frame", label: "Frame", key: "F" },
  { tool: "shape", label: "Shape", key: "R" },
  { tool: "connect", label: "Connector", key: "X" },
];

type Props = {
  tool: Tool;
  onTool: (t: Tool) => void;
  onAddFiles: () => void;
  /** Resolves to an error message, or null when the link was added. */
  onAddLink: (url: string) => Promise<string | null>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
};

/** FigJam-style tool bar at the bottom centre of the canvas. */
export function Toolbar({ tool, onTool, onAddFiles, onAddLink, canUndo, canRedo, onUndo, onRedo }: Props) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  async function submit(form: HTMLFormElement) {
    const input = form.elements.namedItem("url") as HTMLInputElement;
    const error = await onAddLink(input.value);
    setLinkError(error);
    if (!error) setLinkOpen(false);
  }

  return (
    <div className="toolbar" role="toolbar" aria-label="Canvas tools">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={`tool${tool === t.tool ? " active" : ""}`}
          aria-pressed={tool === t.tool}
          aria-label={`${t.label} (${t.key})`}
          data-tip={`${t.label}  ${t.key}`}
          onClick={() => onTool(t.tool)}
        >
          <Icon name={t.tool} />
        </button>
      ))}
      <span className="toolbar-sep" />
      <button className="tool" aria-label="Add files" data-tip="Add files" onClick={onAddFiles}>
        <Icon name="file" />
      </button>
      <button
        className={`tool${linkOpen ? " active" : ""}`}
        aria-label="Add link"
        aria-expanded={linkOpen}
        data-tip={linkOpen ? undefined : "Add link  ⌘V"}
        onClick={() => {
          setLinkOpen((o) => !o);
          setLinkError(null);
        }}
      >
        <Icon name="link" />
      </button>
      {linkOpen && (
        <form
          className="link-popover"
          onSubmit={(e) => {
            e.preventDefault();
            submit(e.currentTarget);
          }}
        >
          <input
            name="url"
            className="text-input"
            placeholder="Paste a YouTube, Reels or web link"
            aria-label="Link URL"
            autoFocus
            onKeyDown={(e) => e.key === "Escape" && setLinkOpen(false)}
          />
          <button className="primary" type="submit">Add</button>
          {linkError && <p className="error small link-error">{linkError}</p>}
        </form>
      )}
      <span className="toolbar-sep" />
      <button className="tool" aria-label="Undo (⌘Z)" data-tip="Undo  ⌘Z" disabled={!canUndo} onClick={onUndo}>
        <Icon name="undo" />
      </button>
      <button className="tool" aria-label="Redo (⇧⌘Z)" data-tip="Redo  ⇧⌘Z" disabled={!canRedo} onClick={onRedo}>
        <Icon name="redo" />
      </button>
    </div>
  );
}

const ZOOM_ITEMS = [
  { label: "Zoom in", key: "⌘+", run: (rf: ReturnType<typeof useReactFlow>) => rf.zoomIn({ duration: 150 }) },
  { label: "Zoom out", key: "⌘−", run: (rf: ReturnType<typeof useReactFlow>) => rf.zoomOut({ duration: 150 }) },
  { label: "Zoom to fit", key: "⇧1", run: (rf: ReturnType<typeof useReactFlow>) => rf.fitView({ padding: 0.15, duration: 200 }) },
  { label: "Zoom to 100%", key: "⇧0", run: (rf: ReturnType<typeof useReactFlow>) => rf.zoomTo(1, { duration: 200 }) },
];

/** Current zoom at the top right, with a menu of zoom commands (like FigJam's). */
export function ZoomControl() {
  const { zoom } = useViewport();
  const rf = useReactFlow();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="zoom-control" ref={ref}>
      <button className="zoom-value" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {Math.round(zoom * 100)}%
        <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden>
          <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {open && (
        <ul className="zoom-menu" role="menu">
          {ZOOM_ITEMS.map((z) => (
            <li key={z.label} role="none">
              <button
                role="menuitem"
                onClick={() => {
                  z.run(rf);
                  setOpen(false);
                }}
              >
                {z.label}
                <span className="muted">{z.key}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
