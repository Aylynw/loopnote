// Pure layout math for the canvas: snap guides while dragging, align and distribute.

export type Rect = { x: number; y: number; w: number; h: number };
/** A guide line in flow coordinates: vertical (x set) or horizontal (y set). */
export type Guide = { x?: number; y?: number; from: number; to: number };

const xs = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w];
const ys = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h];

export function boundsOf(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * Figma-style smart guides: finds the nearest left/centre/right (and top/middle/bottom)
 * of another card within `threshold` and returns the offset that snaps onto it.
 */
export function snap(moving: Rect, others: Rect[], threshold: number) {
  let best = { dx: 0, dy: 0, ex: threshold + 1, ey: threshold + 1 };
  for (const o of others) {
    for (const a of xs(moving)) for (const b of xs(o)) {
      const d = b - a;
      if (Math.abs(d) < best.ex) best = { ...best, dx: d, ex: Math.abs(d) };
    }
    for (const a of ys(moving)) for (const b of ys(o)) {
      const d = b - a;
      if (Math.abs(d) < best.ey) best = { ...best, dy: d, ey: Math.abs(d) };
    }
  }
  const dx = best.ex <= threshold ? best.dx : 0;
  const dy = best.ey <= threshold ? best.dy : 0;
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy };

  // Draw every line the snapped rectangle now shares with another card.
  const guides: Guide[] = [];
  const eps = 0.5;
  for (const o of others) {
    if (best.ex <= threshold) {
      for (const a of xs(snapped)) if (xs(o).some((b) => Math.abs(a - b) < eps)) {
        guides.push({ x: a, from: Math.min(o.y, snapped.y), to: Math.max(o.y + o.h, snapped.y + snapped.h) });
      }
    }
    if (best.ey <= threshold) {
      for (const a of ys(snapped)) if (ys(o).some((b) => Math.abs(a - b) < eps)) {
        guides.push({ y: a, from: Math.min(o.x, snapped.x), to: Math.max(o.x + o.w, snapped.x + snapped.w) });
      }
    }
  }
  return { dx, dy, guides };
}

export type AlignMode = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/** New top-left positions that align every rect to the selection's bounds (like Figma). */
export function align(rects: (Rect & { id: string })[], mode: AlignMode) {
  const b = boundsOf(rects);
  return rects.map((r) => {
    switch (mode) {
      case "left": return { id: r.id, x: b.x, y: r.y };
      case "hcenter": return { id: r.id, x: b.x + b.w / 2 - r.w / 2, y: r.y };
      case "right": return { id: r.id, x: b.x + b.w - r.w, y: r.y };
      case "top": return { id: r.id, x: r.x, y: b.y };
      case "vcenter": return { id: r.id, x: r.x, y: b.y + b.h / 2 - r.h / 2 };
      case "bottom": return { id: r.id, x: r.x, y: b.y + b.h - r.h };
    }
  });
}

/** Equal gaps between rects along one axis, keeping the first and last in place. */
export function distribute(rects: (Rect & { id: string })[], axis: "h" | "v") {
  const key = axis === "h" ? "x" : "y";
  const size = axis === "h" ? "w" : "h";
  const sorted = [...rects].sort((a, b) => a[key] - b[key]);
  if (sorted.length < 3) return sorted.map((r) => ({ id: r.id, x: r.x, y: r.y }));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const total = sorted.reduce((s, r) => s + r[size], 0);
  const gap = (last[key] + last[size] - first[key] - total) / (sorted.length - 1);
  let at = first[key];
  return sorted.map((r) => {
    const pos = at;
    at += r[size] + gap;
    return axis === "h" ? { id: r.id, x: pos, y: r.y } : { id: r.id, x: r.x, y: pos };
  });
}
