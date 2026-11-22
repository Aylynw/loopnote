import { useMemo, useState } from "react";

const MAX_SUGGESTIONS = 6;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

type Props = {
  tags: string[];
  /** Every tag in the library, most used first. */
  known: string[];
  onChange: (tags: string[]) => void;
};

/** Tag chips plus an input that autocompletes from tags already in the library. */
export function TagInput({ tags, known, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const suggestions = useMemo(() => {
    const q = clean(query).toLowerCase();
    return known
      .filter((t) => !tags.includes(t) && t.toLowerCase().includes(q))
      .slice(0, MAX_SUGGESTIONS);
  }, [known, tags, query]);

  function add(raw: string) {
    const tag = clean(raw);
    setQuery("");
    setActive(-1);
    if (tag && !tags.includes(tag)) onChange([...tags, tag]);
  }

  return (
    <div className="tag-input">
      <ul className="tag-list">
        {tags.map((t) => (
          <li key={t} className="tag">
            {t}
            <button
              className="tag-remove"
              onClick={() => onChange(tags.filter((x) => x !== t))}
              aria-label={`Remove tag ${t}`}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="tag-field">
        <input
          value={query}
          placeholder="Add tag"
          aria-label="Add tag"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            // Korean IME: Enter while composing only finishes the syllable.
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(active >= 0 ? suggestions[active] : query);
            } else if (e.key === "ArrowDown" && suggestions.length) {
              e.preventDefault();
              setActive((i) => (i + 1) % suggestions.length);
            } else if (e.key === "ArrowUp" && suggestions.length) {
              e.preventDefault();
              setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
            } else if (e.key === "Backspace" && !query && tags.length) {
              onChange(tags.slice(0, -1));
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {open && suggestions.length > 0 && (
          <ul className="tag-suggestions" role="listbox">
            {suggestions.map((t, i) => (
              <li
                key={t}
                role="option"
                aria-selected={i === active}
                className={i === active ? "active" : ""}
                // mousedown, not click: the input's blur would close the list first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(t);
                }}
              >
                {t}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
