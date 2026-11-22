import { useCallback, useEffect, useMemo, useState } from "react";
import { boardUsage, type BoardMeta } from "./boards";
import { confirmAction } from "./confirm";
import { Inspector } from "./Inspector";
import { assetSrc, deleteItem, useItems, type Item } from "./items";
import { parseLink } from "./links";

const originalName = (item: Item) => item.file?.split("/").pop()?.replace(/^[0-9A-Z]{26}-/, "") ?? "";

function matches(item: Item, query: string, tags: string[]) {
  if (!tags.every((t) => item.tags.includes(t))) return false;
  if (!query) return true;
  const haystack = [item.memo, originalName(item), item.source ?? "", ...item.tags].join("\n").toLowerCase();
  return haystack.includes(query);
}

function Thumb({ item, library }: { item: Item; library: string }) {
  if (item.type === "note") return <p className="grid-note">{item.memo || "Empty note"}</p>;
  if (item.type === "link") {
    const link = item.source ? parseLink(item.source) : null;
    if (link?.platform === "youtube") return <img src={link.thumb} alt="" loading="lazy" draggable={false} />;
    return <span className="card-label">{link?.platform === "instagram" ? "Instagram Reel" : link ? new URL(link.url).hostname : "Link"}</span>;
  }
  const src =
    item.type === "image" || item.type === "gif" ? item.file : item.poster;
  if (!src) return <span className="card-label">No preview</span>;
  return <img src={assetSrc(library, src)} alt="" loading="lazy" draggable={false} />;
}

type Props = { boards: BoardMeta[]; onOpenBoard: (id: string) => void };

/** Every item in the library regardless of board, filtered by tags (all must match) and text. */
export function LibraryView({ boards, onOpenBoard }: Props) {
  const { library, items, removeItem } = useItems();
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [usage, setUsage] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);

  const loadUsage = useCallback(() => {
    boardUsage().then(setUsage).catch((e) => setError(`Couldn't read board info. ${e}`));
  }, []);
  useEffect(loadUsage, [loadUsage]);

  const all = useMemo(
    () => [...items.values()].sort((a, b) => (b.created + b.id).localeCompare(a.created + a.id)),
    [items],
  );
  const tagCounts = useMemo(() => {
    const count = new Map<string, number>();
    for (const item of all) for (const t of item.tags) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all]);
  const q = query.trim().toLowerCase();
  const shown = all.filter((item) => matches(item, q, tags));
  const selectedItem = selected ? items.get(selected) : undefined;

  async function remove(item: Item) {
    const where = usage[item.id]?.length ?? 0;
    const ok = await confirmAction(
      "Delete from library",
      `Delete this card? Its original file and note go to the Trash${where ? `, and it is removed from ${where === 1 ? "1 board" : `${where} boards`}` : ""}.`,
      "Delete",
    );
    if (!ok) return;
    try {
      await deleteItem(item.id);
      setSelected(null);
      removeItem(item.id);
      loadUsage();
    } catch (e) {
      setError(`Couldn't delete. ${e}`);
    }
  }

  const toggleTag = (t: string) =>
    setTags((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]));

  return (
    <div
      className="library-wrap"
      onKeyDown={(e) => {
        if (e.key === "Escape") setSelected(null);
      }}
    >
      <div className="library">
      <header className="library-head">
        <input
          className="library-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search notes, file names, tags, links"
          aria-label="Search library"
        />
        <span className="muted library-count">
          {shown.length === all.length ? `${all.length} cards` : `${shown.length} of ${all.length}`}
        </span>
      </header>

      {tagCounts.length > 0 && (
        <div className="library-tags" role="group" aria-label="Filter by tag">
          {tagCounts.map(([t, n]) => (
            <button
              key={t}
              className={`chip${tags.includes(t) ? " active" : ""}`}
              aria-pressed={tags.includes(t)}
              onClick={() => toggleTag(t)}
            >
              {t} <span className="chip-count">{n}</span>
            </button>
          ))}
        </div>
      )}

      {error && <p className="error library-message">{error}</p>}

      {all.length === 0 ? (
        <p className="muted library-message">
          No references yet. Files you drop on a board show up here.
        </p>
      ) : shown.length === 0 ? (
        <p className="muted library-message">
          No cards match.{" "}
          <button className="link" onClick={() => { setQuery(""); setTags([]); }}>
            Clear filters
          </button>
        </p>
      ) : (
        <ul className="library-grid">
          {shown.map((item) => (
            <li key={item.id}>
              <button
                className={`grid-card${item.id === selected ? " selected" : ""}`}
                data-item={item.id}
                onClick={() => setSelected(item.id === selected ? null : item.id)}
              >
                <span className="grid-thumb">
                  <Thumb item={item} library={library} />
                  {item.type !== "note" && item.type !== "image" && (
                    <span className="doc-badge">{item.type.toUpperCase()}</span>
                  )}
                </span>
                {(item.type !== "note" && item.memo) || item.tags.length ? (
                  <span className="grid-meta">
                    {item.type !== "note" && item.memo && <span className="grid-memo">{item.memo}</span>}
                    {item.tags.length > 0 && <span className="grid-tags muted">{item.tags.join(" · ")}</span>}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      </div>

      <aside className="side-panel" aria-label="Properties">
        {selectedItem ? (
          <Inspector
            key={selectedItem.id}
            item={selectedItem}
            placedOn={(usage[selectedItem.id] ?? [])
              .map((id) => boards.find((b) => b.id === id))
              .filter((b): b is BoardMeta => !!b)}
            onOpenBoard={onOpenBoard}
            onDelete={() => remove(selectedItem)}
          />
        ) : (
          <section className="panel-section">
            <p className="panel-title">Library</p>
            <p className="muted">
              {all.length} cards · {tagCounts.length} tags
            </p>
            <p className="muted small">Select a card to edit its note and tags, or jump to the boards it is on.</p>
          </section>
        )}
      </aside>
    </div>
  );
}
