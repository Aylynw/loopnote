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
      setNotice("밖에서 이 메모가 바뀌어서 다시 읽었어요. 입력하던 내용은 반영하지 않았어요.");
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
      setError(`메모를 저장하지 못했어요. ${e}`);
    }
  }

  return (
    <div className="note-card" onDoubleClick={() => setEditing(true)}>
      {editing ? (
        <textarea
          ref={ref}
          className="note-input nodrag nowheel"
          defaultValue={item.memo}
          placeholder="메모를 적어 주세요"
          onBlur={(e) => finish(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
      ) : item.memo ? (
        <p className="note-text">{item.memo}</p>
      ) : (
        <p className="note-text muted">두 번 클릭해서 메모를 적어 주세요</p>
      )}
      {(error || notice) && <p className={`note-error${error ? " error" : " muted"}`}>{error ?? notice}</p>}
    </div>
  );
}
