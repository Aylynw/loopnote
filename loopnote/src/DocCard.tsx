import { useEffect, useRef, useState } from "react";
import { assetSrc, makePoster, useItems, type Item } from "./items";

const LABEL: Record<string, string> = { psd: "PSD", ai: "AI", pdf: "PDF" };

/** PSD, AI and PDF: a Quick Look thumbnail. Double-click opens the original (handled by the canvas). */
export function DocCard({ item }: { item: Item }) {
  const { library, addItem } = useItems();
  const [failed, setFailed] = useState(!!item.posterFailed);

  // Rebuild a missing thumbnail once (e.g. after .cache was cleared).
  const tried = useRef(false);
  useEffect(() => {
    if (item.poster || item.posterFailed || tried.current) return;
    tried.current = true;
    makePoster(item.id)
      .then(addItem)
      .catch(() => setFailed(true));
  }, [item, addItem]);

  return (
    <div className="doc-card">
      {item.poster ? (
        <img className="card-media doc-media" src={assetSrc(library, item.poster)} alt="" draggable={false} />
      ) : (
        <span className="card-label">
          {failed ? "No preview available. Double-click to open the original." : "Making preview…"}
        </span>
      )}
      <span className="doc-badge">{LABEL[item.type] ?? item.type}</span>
    </div>
  );
}
