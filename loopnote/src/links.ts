// Recognises pasted links and turns them into embeddable players.

export type ParsedLink =
  | { platform: "youtube"; id: string; url: string; embed: string; thumb: string; vertical: boolean }
  | { platform: "instagram"; code: string; url: string; embed: string; vertical: true }
  | { platform: "web"; url: string };

const YT_ID = /^[\w-]{11}$/;

/** Returns null when the text is not an http(s) URL. Canonical `url` keeps duplicates together. */
export function parseLink(text: string): ParsedLink | null {
  let u: URL;
  try {
    u = new URL(text.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^(www\.|m\.)/, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    let id: string | null = null;
    let vertical = false;
    if (host === "youtu.be") id = parts[0] ?? null;
    else if (parts[0] === "watch") id = u.searchParams.get("v");
    else if (parts[0] === "shorts") {
      id = parts[1] ?? null;
      vertical = true;
    } else if (parts[0] === "embed" || parts[0] === "live") id = parts[1] ?? null;
    if (id && YT_ID.test(id)) {
      return {
        platform: "youtube",
        id,
        vertical,
        url: vertical ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
        embed: `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0&modestbranding=1`,
        thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      };
    }
  }

  if (host === "instagram.com" && ["reel", "reels", "p", "tv"].includes(parts[0]) && parts[1]) {
    const code = parts[1];
    const kind = parts[0] === "p" ? "p" : "reel";
    return {
      platform: "instagram",
      code,
      vertical: true,
      url: `https://www.instagram.com/${kind}/${code}/`,
      embed: `https://www.instagram.com/${kind}/${code}/embed/`,
    };
  }

  return { platform: "web", url: u.toString() };
}

/** Card shape for a link: 16:9 for YouTube, 9:16 for Shorts and Reels, a short strip for web links. */
export function linkShape(link: ParsedLink) {
  if (link.platform === "web") return { width: 320, height: 120 };
  return link.vertical ? { width: 540, height: 960 } : { width: 1280, height: 720 };
}
