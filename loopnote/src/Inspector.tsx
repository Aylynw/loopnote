import { useEffect, useMemo, useRef, useState } from "react";
import type { BoardMeta } from "./boards";
import { updateItem, useItems, type Item } from "./items";
import { TagInput } from "./TagInput";
import { Swatches } from "./canvas/elements";

const TYPE_LABEL: Record<string, string> = {
  image: "Image",
  gif: "GIF",
  video: "Video",
  psd: "PSD",
  ai: "AI",
  pdf: "PDF",
  note: "Note",
  link: "Link",
};
const MEMO_SAVE_DELAY_MS = 600;

/** Every tag in the library, most used first. */
function useKnownTags() {
  const { items } = useItems();
  return useMemo(() => {
    const count = new Map<string, number>();
    for (const item of items.values()) for (const t of item.tags) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [items]);
}

type Props = {
  item: Item;
  /** Library view only: boards the item is placed on, and deleting it from the library. */
  placedOn?: BoardMeta[];
  onOpenBoard?: (id: string) => void;
  onDelete?: () => void;
};

/** Panel for the selected card: its short memo and tags. Notes keep their text on the card itself. */
export function Inspector({ item, placedOn, onOpenBoard, onDelete }: Props) {
  const { addItem } = useItems();
  const known = useKnownTags();
  const [memo, setMemo] = useState(item.memo);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const pending = useRef<string | null>(null);
  /** The memo this panel last saved; an item.memo equal to it is our own echo. */
  const sent = useRef(item.memo);

  // The file wins: a memo changed outside the app replaces what is here.
  useEffect(() => {
    if (item.memo === sent.current) return;
    sent.current = item.memo;
    if (pending.current !== null && pending.current !== item.memo) {
      setNotice(`This note changed outside the app, so it was reloaded. What you were typing: “${pending.current}”`);
    }
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    setMemo(item.memo);
  }, [item.memo]);

  async function save(patch: Record<string, unknown>) {
    try {
      addItem(await updateItem(item.id, patch));
      setError(null);
    } catch (e) {
      setError(`Couldn't save. ${e}`);
    }
  }

  function flushMemo() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current !== null) {
      const text = pending.current;
      pending.current = null;
      sent.current = text;
      save({ memo: text });
    }
  }

  // Selecting another card unmounts this panel; keep what was typed.
  useEffect(() => () => flushMemo(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const name = item.file?.split("/").pop()?.replace(/^[0-9A-Z]{26}-/, "") ?? item.source;

  return (
    <div className="inspector panel-section">
      <p className="inspector-type">
        {TYPE_LABEL[item.type] ?? item.type}
        {name && <span className="inspector-file" title={name}>{` · ${name}`}</span>}
      </p>

      {item.type !== "note" && (
        <label className="field">
          <span className="field-label">Note</span>
          <textarea
            className="memo-input"
            value={memo}
            placeholder="What to look for in this reference"
            rows={3}
            onChange={(e) => {
              setMemo(e.target.value);
              pending.current = e.target.value;
              if (timer.current !== null) clearTimeout(timer.current);
              timer.current = window.setTimeout(flushMemo, MEMO_SAVE_DELAY_MS);
            }}
            onBlur={flushMemo}
          />
        </label>
      )}

      {item.type === "note" && (
        <div className="field">
          <span className="field-label">Colour</span>
          <Swatches
            value={typeof item.color === "string" ? item.color : undefined}
            allowNone
            onPick={(color) => save({ color })}
          />
        </div>
      )}

      <div className="field">
        <span className="field-label">Tags</span>
        <TagInput tags={item.tags} known={known} onChange={(tags) => save({ tags })} />
      </div>

      {placedOn && (
        <div className="field">
          <span className="field-label">On boards</span>
          {placedOn.length ? (
            <ul className="placed-list">
              {placedOn.map((b) => (
                <li key={b.id}>
                  <button className="link" onClick={() => onOpenBoard?.(b.id)}>{b.name}</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Not on any board yet.</p>
          )}
        </div>
      )}

      {notice && (
        <p className="inspector-notice" role="status">
          {notice}{" "}
          <button className="link" onClick={() => setNotice(null)}>Dismiss</button>
        </p>
      )}
      {error && <p className="error">{error}</p>}

      {onDelete && (
        <button className="danger inspector-delete" onClick={onDelete}>
          Delete from library
        </button>
      )}
    </div>
  );
}
