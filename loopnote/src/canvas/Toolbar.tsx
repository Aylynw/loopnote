export type Tool = "select" | "hand" | "note" | "connect";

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
  { tool: "select", label: "선택", key: "V" },
  { tool: "hand", label: "손", key: "H" },
  { tool: "note", label: "메모", key: "S" },
  { tool: "connect", label: "연결선", key: "X" },
];

type Props = {
  tool: Tool;
  onTool: (t: Tool) => void;
  onAddFiles: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
};

/** FigJam-style tool bar at the bottom centre of the canvas. */
export function Toolbar({ tool, onTool, onAddFiles, canUndo, canRedo, onUndo, onRedo }: Props) {
  return (
    <div className="toolbar" role="toolbar" aria-label="캔버스 도구">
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
      <button className="tool" aria-label="파일 추가" data-tip="파일 추가" onClick={onAddFiles}>
        <Icon name="file" />
      </button>
      <span className="toolbar-sep" />
      <button className="tool" aria-label="실행 취소 (⌘Z)" data-tip="실행 취소  ⌘Z" disabled={!canUndo} onClick={onUndo}>
        <Icon name="undo" />
      </button>
      <button className="tool" aria-label="다시 실행 (⇧⌘Z)" data-tip="다시 실행  ⇧⌘Z" disabled={!canRedo} onClick={onRedo}>
        <Icon name="redo" />
      </button>
    </div>
  );
}
