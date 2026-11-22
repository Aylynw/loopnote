import type { AlignMode } from "./geometry";

const ALIGN: { mode: AlignMode; label: string; key: string; icon: React.ReactNode }[] = [
  { mode: "left", label: "왼쪽 정렬", key: "⌥A", icon: <><path d="M3 2v16" /><rect x="6" y="5" width="10" height="3" /><rect x="6" y="12" width="6" height="3" /></> },
  { mode: "hcenter", label: "가로 가운데", key: "⌥H", icon: <><path d="M10 2v16" /><rect x="4" y="5" width="12" height="3" /><rect x="6" y="12" width="8" height="3" /></> },
  { mode: "right", label: "오른쪽 정렬", key: "⌥D", icon: <><path d="M17 2v16" /><rect x="4" y="5" width="10" height="3" /><rect x="8" y="12" width="6" height="3" /></> },
  { mode: "top", label: "위쪽 정렬", key: "⌥W", icon: <><path d="M2 3h16" /><rect x="5" y="6" width="3" height="10" /><rect x="12" y="6" width="3" height="6" /></> },
  { mode: "vcenter", label: "세로 가운데", key: "⌥V", icon: <><path d="M2 10h16" /><rect x="5" y="4" width="3" height="12" /><rect x="12" y="6" width="3" height="8" /></> },
  { mode: "bottom", label: "아래쪽 정렬", key: "⌥S", icon: <><path d="M2 17h16" /><rect x="5" y="4" width="3" height="10" /><rect x="12" y="8" width="3" height="6" /></> },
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
}: {
  count: number;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: "h" | "v") => void;
}) {
  return (
    <section className="panel-section">
      <p className="panel-title">카드 {count}개 선택</p>
      <div className="field">
        <span className="field-label">정렬</span>
        <div className="icon-row">
          {ALIGN.map((a) => (
            <button key={a.mode} className="icon-btn" aria-label={`${a.label} (${a.key})`} data-tip={`${a.label}  ${a.key}`} onClick={() => onAlign(a.mode)}>
              {svg(a.icon)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">간격 맞추기</span>
        <div className="icon-row">
          <button className="icon-btn wide" disabled={count < 3} onClick={() => onDistribute("h")} aria-label="가로 간격 맞추기 (⌃⌥H)" data-tip="가로 간격  ⌃⌥H">
            {svg(<><rect x="2" y="6" width="3" height="8" /><rect x="8.5" y="6" width="3" height="8" /><rect x="15" y="6" width="3" height="8" /></>)}
            가로
          </button>
          <button className="icon-btn wide" disabled={count < 3} onClick={() => onDistribute("v")} aria-label="세로 간격 맞추기 (⌃⌥V)" data-tip="세로 간격  ⌃⌥V">
            {svg(<><rect x="6" y="2" width="8" height="3" /><rect x="6" y="8.5" width="8" height="3" /><rect x="6" y="15" width="8" height="3" /></>)}
            세로
          </button>
        </div>
        {count < 3 && <p className="muted small">간격 맞추기는 카드가 3개 이상일 때 돼요.</p>}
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
      <p className="panel-title">연결선</p>
      <label className="field">
        <span className="field-label">라벨</span>
        <input
          className="text-input"
          key={label}
          defaultValue={label}
          placeholder="예: 이 이징으로 응용"
          onBlur={(e) => e.currentTarget.value.trim() !== label && onLabel(e.currentTarget.value.trim())}
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
      <button className="danger" onClick={onDelete}>연결선 지우기</button>
    </section>
  );
}

const SHORTCUTS: [string, string][] = [
  ["V", "선택"],
  ["H / Space", "손(화면 이동)"],
  ["S", "메모 놓기"],
  ["X", "연결선"],
  ["⌘Z / ⇧⌘Z", "실행 취소 / 다시 실행"],
  ["⌘C ⌘V ⌘D", "복사 · 붙여넣기 · 복제"],
  ["⌘A", "모두 선택"],
  ["⌥A D W S H V", "정렬"],
  ["⇧1 / ⇧0", "모두 보기 / 100%"],
  ["⌫", "보드에서 빼기"],
];

/** Right panel with nothing selected: what is on the board and the shortcuts. */
export function BoardPanel({ name, cards, edges }: { name: string; cards: number; edges: number }) {
  return (
    <section className="panel-section">
      <p className="panel-title">{name}</p>
      <p className="muted">
        카드 {cards}개 · 연결선 {edges}개
      </p>
      <div className="field">
        <span className="field-label">단축키</span>
        <dl className="shortcuts">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="muted small">카드 가장자리의 점을 끌어 다른 카드에 놓으면 연결선이 생겨요.</p>
    </section>
  );
}
