import { useEffect, useRef, useState } from "react";
import { updateItem, useItems, type Item } from "./items";

/** A text memo on the canvas. Double-click to edit; the text is the item's markdown body. */
export function NoteCard({ item, autoEdit }: { item: Item; autoEdit?: boolean }) {
  const { addItem } = useItems();
  const [editing, setEditing] = useState(!!autoEdit);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  /** Text when editing started; if the file changes away from it meanwhile, the file wins. */
  const base = useRef(item.memo);
  /** Set when the file changed under the editor: the closing blur must not save. */
  const discarded = useRef(false);

  useEffect(() => {
    if (!editing || item.memo === base.current) return;
    const typed = ref.current?.value;
    base.current = item.memo;
    discarded.current = true;
    setEditing(false);
    if (typed !== undefined && typed !== item.memo) {
      setNotice("This note changed outside the app and was reloaded. Your unsaved typing was not kept.");
    }
  }, [item.memo, editing]);

  useEffect(() => {
    if (editing) {
      base.current = item.memo;
      discarded.current = false;
      ref.current?.focus();
    }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  async function finish(text: string) {
    if (discarded.current) return; // the file changed while editing; it wins
    setEditing(false);
    setNotice(null);
    if (text === item.memo) return;
    try {
      addItem(await updateItem(item.id, { memo: text }));
      setError(null);
    } catch (e) {
      setError(`Couldn't save the note. ${e}`);
    }
  }

  return (
    <div className="note-card" data-color={typeof item.color === "string" ? item.color : undefined} onDoubleClick={() => setEditing(true)}>
      {editing ? (
        <textarea
          ref={ref}
          className="note-input nodrag nowheel"
          defaultValue={item.memo}
          placeholder="Write a note"
          onBlur={(e) => finish(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
      ) : item.memo ? (
        <p className="note-text">{item.memo}</p>
      ) : (
        <p className="note-text muted">Double-click to write</p>
      )}
      {(error || notice) && <p className={`note-error${error ? " error" : " muted"}`}>{error ?? notice}</p>}
    </div>
  );
}
