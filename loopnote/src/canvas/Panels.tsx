import type { AlignMode } from "./geometry";

const ALIGN: { mode: AlignMode; label: string; key: string; icon: React.ReactNode }[] = [
  { mode: "left", label: "Align left", key: "⌥A", icon: <><path d="M3 2v16" /><rect x="6" y="5" width="10" height="3" /><rect x="6" y="12" width="6" height="3" /></> },
  { mode: "hcenter", label: "Align horizontal centers", key: "⌥H", icon: <><path d="M10 2v16" /><rect x="4" y="5" width="12" height="3" /><rect x="6" y="12" width="8" height="3" /></> },
  { mode: "right", label: "Align right", key: "⌥D", icon: <><path d="M17 2v16" /><rect x="4" y="5" width="10" height="3" /><rect x="8" y="12" width="6" height="3" /></> },
  { mode: "top", label: "Align top", key: "⌥W", icon: <><path d="M2 3h16" /><rect x="5" y="6" width="3" height="10" /><rect x="12" y="6" width="3" height="6" /></> },
  { mode: "vcenter", label: "Align vertical centers", key: "⌥V", icon: <><path d="M2 10h16" /><rect x="5" y="4" width="3" height="12" /><rect x="12" y="6" width="3" height="8" /></> },
  { mode: "bottom", label: "Align bottom", key: "⌥S", icon: <><path d="M2 17h16" /><rect x="5" y="4" width="3" height="10" /><rect x="12" y="8" width="3" height="6" /></> },
];

const svg = (children: React.ReactNode) => (
  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
    {children}
  </svg>
);

/** Right panel when several cards are selected: Figma's align and distribute buttons. */
export function AlignPanel({
  count,
  onAlign,
  onDistribute,
  onTidy,
  onFrame,
}: {
  count: number;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: "h" | "v") => void;
  onTidy: () => void;
  onFrame: () => void;
}) {
  return (
    <section className="panel-section">
      <p className="panel-title">{count} cards selected</p>
      <div className="field">
        <span className="field-label">Align</span>
        <div className="icon-row">
          {ALIGN.map((a) => (
            <button key={a.mode} className="icon-btn" aria-label={`${a.label} (${a.key})`} data-tip={`${a.label}  ${a.key}`} onClick={() => onAlign(a.mode)}>
              {svg(a.icon)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Distribute</span>
        <div className="icon-row">
          <button className="icon-btn wide" disabled={count < 3} onClick={() => onDistribute("h")} aria-label="Distribute horizontal spacing (⌃⌥H)" data-tip="Horizontal spacing  ⌃⌥H">
            {svg(<><rect x="2" y="6" width="3" height="8" /><rect x="8.5" y="6" width="3" height="8" /><rect x="15" y="6" width="3" height="8" /></>)}
            Horizontal
          </button>
          <button className="icon-btn wide" disabled={count < 3} onClick={() => onDistribute("v")} aria-label="Distribute vertical spacing (⌃⌥V)" data-tip="Vertical spacing  ⌃⌥V">
            {svg(<><rect x="6" y="2" width="8" height="3" /><rect x="6" y="8.5" width="8" height="3" /><rect x="6" y="15" width="8" height="3" /></>)}
            Vertical
          </button>
        </div>
        {count < 3 && <p className="muted small">Select 3 or more cards to distribute.</p>}
      </div>
      <div className="field">
        <span className="field-label">Layout</span>
        <div className="icon-row">
          <button className="icon-btn wide" onClick={onTidy} aria-label="Tidy up into a grid (⌃⌥T)" data-tip="Tidy up  ⌃⌥T">
            {svg(<><rect x="3" y="3" width="5.5" height="5.5" /><rect x="11.5" y="3" width="5.5" height="5.5" /><rect x="3" y="11.5" width="5.5" height="5.5" /><rect x="11.5" y="11.5" width="5.5" height="5.5" /></>)}
            Tidy up
          </button>
          <button className="icon-btn wide" onClick={onFrame} aria-label="Frame selection (⌥⌘G)" data-tip="Frame selection  ⌥⌘G">
            {svg(<path d="M6.5 2.5v15M13.5 2.5v15M2.5 6.5h15M2.5 13.5h15" />)}
            Frame
          </button>
        </div>
      </div>
    </section>
  );
}

/** Right panel for a selected connector. */
export function EdgePanel({
  label,
  onLabel,
  onDelete,
}: {
  label: string;
  onLabel: (label: string) => void;
  onDelete: () => void;
}) {
  return (
    <section className="panel-section">
      <p className="panel-title">Connector</p>
      <label className="field">
        <span className="field-label">Label</span>
        <input
          className="text-input"
          key={label}
          defaultValue={label}
          placeholder="e.g. reuse this easing"
          onBlur={(e) => e.currentTarget.value.trim() !== label && onLabel(e.currentTarget.value.trim())}
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
      <button className="danger" onClick={onDelete}>Delete connector</button>
    </section>
  );
}

/** Right panel with nothing selected: what is on the board. */
export function BoardPanel({ name, cards, frames, edges }: { name: string; cards: number; frames: number; edges: number }) {
  return (
    <section className="panel-section">
      <p className="panel-title">{name}</p>
      <p className="muted">
        {cards === 1 ? "1 card" : `${cards} cards`}
        {frames > 0 && ` · ${frames === 1 ? "1 frame" : `${frames} frames`}`} · {edges === 1 ? "1 connector" : `${edges} connectors`}
      </p>
      <p className="muted small">
        Drag a dot on a card's edge onto another card to connect them. Paste a YouTube or Reels link to add a player.
        Press F and drag to draw a frame around a group of cards.
      </p>
    </section>
  );
}
