import { useState } from "react";
import type { BoardMeta } from "./boards";

/** Sidebar entry id for the library view; board ids are ULIDs so this cannot clash. */
export const LIBRARY = "library";

type Props = {
  boards: BoardMeta[];
  activeId: string | null;
  library: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
};

export function Sidebar({ boards, activeId, library, onSelect, onCreate, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState<string | null>(null);

  function commit(id: string, value: string) {
    setEditing(null);
    const name = value.trim();
    if (name && name !== boards.find((b) => b.id === id)?.name) onRename(id, name);
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <strong>Loopnote</strong>
        <button className="icon" onClick={onCreate} title="New board" aria-label="New board">+</button>
      </div>
      <nav>
        <button
          className={`board-item library-item${activeId === LIBRARY ? " active" : ""}`}
          onClick={() => onSelect(LIBRARY)}
        >
          Library
        </button>
        <p className="sidebar-label">Boards</p>
        <ul>
          {boards.map((b) => (
            <li key={b.id} className="board-row">
              {editing === b.id ? (
                <input
                  className="board-input"
                  defaultValue={b.name}
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={(e) => commit(b.id, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <button
                  className={`board-item${b.id === activeId ? " active" : ""}`}
                  onClick={() => onSelect(b.id)}
                  onDoubleClick={() => setEditing(b.id)}
                  title="Double-click to rename"
                >
                  {b.name}
                </button>
              )}
              {editing !== b.id && (
                <button
                  className="board-delete"
                  onClick={() => onDelete(b.id)}
                  title="Delete board"
                  aria-label={`Delete board ${b.name}`}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <p className="sidebar-foot path" title={library}>{library}</p>
    </aside>
  );
}
