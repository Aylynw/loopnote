import { useEffect, useState } from "react";
import type { Item } from "./items";
import { parseLink } from "./links";

const PLATFORM_LABEL = { youtube: "YouTube", instagram: "Instagram", web: "Link" } as const;

/**
 * YouTube / Instagram link: a thumbnail with a play button. Pressing play loads the platform's
 * own player inside the card; it unloads when the card is deselected so only one plays at a time.
 */
export function LinkCard({ item, selected }: { item: Item; selected: boolean }) {
  const [playing, setPlaying] = useState(false);
  const link = item.source ? parseLink(item.source) : null;

  useEffect(() => {
    if (!selected) setPlaying(false);
  }, [selected]);

  if (!link) return <span className="card-label">Invalid link</span>;

  if (link.platform === "web") {
    const host = new URL(link.url).hostname.replace(/^www\./, "");
    return (
      <div className="link-card web">
        <span className="link-host">{host}</span>
        <span className="link-url">{link.url}</span>
        <span className="muted small">Double-click to open in the browser</span>
      </div>
    );
  }

  return (
    <div className={`link-card ${link.platform}`}>
      {playing ? (
        <iframe
          className="link-player nodrag nowheel"
          src={link.embed}
          title={`${PLATFORM_LABEL[link.platform]} player`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <>
          {link.platform === "youtube" ? (
            <img className="card-media" src={link.thumb} alt="" draggable={false} />
          ) : (
            <span className="link-placeholder">
              <span className="link-host">Instagram Reel</span>
              <span className="muted small">{link.code}</span>
            </span>
          )}
          <button
            className="link-play nodrag"
            aria-label={`Play ${PLATFORM_LABEL[link.platform]} video`}
            onClick={() => setPlaying(true)}
          >
            <svg viewBox="0 0 20 20" width="22" height="22" aria-hidden>
              <path d="M7 4.5v11l9-5.5z" fill="currentColor" />
            </svg>
          </button>
        </>
      )}
      {!playing && <span className="doc-badge">{PLATFORM_LABEL[link.platform]}</span>}
    </div>
  );
}
