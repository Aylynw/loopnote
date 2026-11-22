import { useCallback, useEffect, useMemo, useState } from "react";
import { boardUsage, type BoardMeta } from "./boards";
import { confirmAction } from "./confirm";
import { Inspector } from "./Inspector";
import { assetSrc, deleteItem, useItems, type Item } from "./items";

const originalName = (item: Item) => item.file?.split("/").pop()?.replace(/^[0-9A-Z]{26}-/, "") ?? "";

function matches(item: Item, query: string, tags: string[]) {
  if (!tags.every((t) => item.tags.includes(t))) return false;
  if (!query) return true;
  const haystack = [item.memo, originalName(item), ...item.tags].join("\n").toLowerCase();
  return haystack.includes(query);
}

function Thumb({ item, library }: { item: Item; library: string }) {
  if (item.type === "note") return <p className="grid-note">{item.memo || "빈 메모"}</p>;
  const src =
    item.type === "image" || item.type === "gif" ? item.file : item.poster;
  if (!src) return <span className="card-label">미리보기 없음</span>;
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
    boardUsage().then(setUsage).catch((e) => setError(`보드 정보를 읽지 못했어요. ${e}`));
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
      "라이브러리에서 지우기",
      `이 카드를 지울까요? 원본 파일과 메모는 휴지통으로 가고${where ? `, 놓여 있던 보드 ${where}개에서도 빠져요` : ""}.`,
      "지우기",
    );
    if (!ok) return;
    try {
      await deleteItem(item.id);
      setSelected(null);
      removeItem(item.id);
      loadUsage();
    } catch (e) {
      setError(`지우지 못했어요. ${e}`);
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
          placeholder="메모, 파일 이름, 태그 검색"
          aria-label="라이브러리 검색"
        />
        <span className="muted library-count">
          {shown.length === all.length ? `${all.length}개` : `${all.length}개 중 ${shown.length}개`}
        </span>
      </header>

      {tagCounts.length > 0 && (
        <div className="library-tags" role="group" aria-label="태그로 거르기">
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
          아직 모은 레퍼런스가 없어요. 보드에 파일을 끌어다 놓으면 여기에 모여요.
        </p>
      ) : shown.length === 0 ? (
        <p className="muted library-message">
          조건에 맞는 카드가 없어요.{" "}
          <button className="link" onClick={() => { setQuery(""); setTags([]); }}>
            조건 지우기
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

      <aside className="side-panel" aria-label="속성">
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
            <p className="panel-title">라이브러리</p>
            <p className="muted">
              카드 {all.length}개 · 태그 {tagCounts.length}개
            </p>
            <p className="muted small">카드를 누르면 메모·태그를 고치고, 놓인 보드로 갈 수 있어요.</p>
          </section>
        )}
      </aside>
    </div>
  );
}
