import { useEffect, useRef, useState, type PointerEvent } from "react";
import { assetSrc, updateItem, useItems, type Item } from "./items";
import { isTyping } from "./keys";
import { frameStepTime, probeVideo } from "./video";

const SPEEDS = [0.25, 0.5, 1];
const round3 = (n: number) => Math.round(n * 1000) / 1000;
type Range = { in: number; out: number };


/**
 * Shows the cached poster; while the pointer is over the card, mounts a <video> that
 * loops the saved in/out range at the saved speed. Only hovered cards decode video.
 */
export function VideoCard({ item }: { item: Item }) {
  const { library, addItem } = useItems();
  const [hover, setHover] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [draft, setDraft] = useState<Range | null>(null);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);

  const duration = item.duration ?? 0;
  const fps = item.fps ?? 30;
  const range: Range = draft ?? item.loop ?? { in: 0, out: duration };
  const rangeRef = useRef(range);
  rangeRef.current = range;

  // Items imported before probing existed, or whose cache was cleared, get probed once.
  const probed = useRef(false);
  useEffect(() => {
    if (probed.current || (item.poster && item.fps && item.duration)) return;
    probed.current = true;
    probeVideo(library, item)
      .then(addItem)
      .catch((e) => setError(String(e)));
  }, [item, library, addItem]);

  // Keep playback inside [in, out). Checking one frame ahead means the frame at `out` is never shown.
  useEffect(() => {
    const v = videoRef.current;
    if (!hover || !v) return;
    let handle = 0;
    const tick = (_: number, meta: VideoFrameCallbackMetadata) => {
      const r = rangeRef.current;
      if (!v.paused && meta.mediaTime + 1 / fps >= r.out - 1e-3) v.currentTime = r.in;
      if (headRef.current && duration) headRef.current.style.left = `${(meta.mediaTime / duration) * 100}%`;
      handle = v.requestVideoFrameCallback(tick);
    };
    handle = v.requestVideoFrameCallback(tick);
    return () => v.cancelVideoFrameCallback(handle);
  }, [hover, fps, duration]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = item.speed ?? 1;
  }, [item.speed, hover]);

  // , and . step one frame on the hovered card.
  useEffect(() => {
    if (!hover) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "," && e.key !== ".") || e.metaKey || e.ctrlKey || isTyping(e.target)) return;
      const v = videoRef.current;
      if (!v) return;
      e.preventDefault();
      v.pause();
      setPlaying(false);
      v.currentTime = frameStepTime(v.currentTime, fps, e.key === "." ? 1 : -1, duration);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hover, fps, duration]);

  async function save(patch: Record<string, unknown>) {
    try {
      addItem(await updateItem(item.id, patch));
    } catch (e) {
      setError(`Couldn't save. ${e}`);
    }
  }

  function timeAt(e: PointerEvent) {
    const rect = trackRef.current!.getBoundingClientRect();
    return Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1) * duration;
  }

  function seek(e: PointerEvent<HTMLDivElement>) {
    if (videoRef.current) videoRef.current.currentTime = timeAt(e);
  }

  function dragEdge(edge: "in" | "out") {
    return (e: PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      const minGap = 2 / fps;
      let next = { ...rangeRef.current };
      const move = (ev: globalThis.PointerEvent) => {
        const t = timeAt(ev as unknown as PointerEvent);
        next =
          edge === "in"
            ? { ...next, in: Math.min(t, next.out - minGap) }
            : { ...next, out: Math.max(t, next.in + minGap) };
        setDraft(next);
        if (videoRef.current) videoRef.current.currentTime = next[edge];
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        setDraft(null);
        const full = next.in <= 1e-3 && next.out >= duration - 1e-3;
        save({ loop: full ? null : { in: round3(next.in), out: round3(next.out) } });
        if (videoRef.current) videoRef.current.currentTime = next.in;
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
    };
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
    setPlaying(!v.paused);
  }

  const pct = (t: number) => (duration ? (t / duration) * 100 : 0);
  const speed = item.speed ?? 1;

  return (
    <div
      className="video-card"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        setPlaying(true);
      }}
    >
      {item.poster && <img className="card-media" src={assetSrc(library, item.poster)} alt="" draggable={false} />}
      {hover && (
        <video
          ref={videoRef}
          className="card-media video-live"
          src={assetSrc(library, item.file!)}
          muted
          playsInline
          autoPlay
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = rangeRef.current.in;
            e.currentTarget.playbackRate = speed;
          }}
          onEnded={(e) => {
            e.currentTarget.currentTime = rangeRef.current.in;
            e.currentTarget.play().catch(() => {});
          }}
        />
      )}
      {!item.poster && !hover && <span className="card-label">{error ?? "Making preview…"}</span>}
      {hover && duration > 0 && (
        <div className="video-controls nodrag">
          <button className="vc-btn" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>
            {playing ? "❚❚" : "▶"}
          </button>
          <div className="vc-track" ref={trackRef} onPointerDown={seek}>
            <div className="vc-range" style={{ left: `${pct(range.in)}%`, width: `${pct(range.out - range.in)}%` }} />
            <div className="vc-head" ref={headRef} />
            <div className="vc-handle" style={{ left: `${pct(range.in)}%` }} onPointerDown={dragEdge("in")} aria-label="Loop start" />
            <div className="vc-handle" style={{ left: `${pct(range.out)}%` }} onPointerDown={dragEdge("out")} aria-label="Loop end" />
          </div>
          {SPEEDS.map((s) => (
            <button
              key={s}
              className={`vc-btn vc-speed${s === speed ? " active" : ""}`}
              onClick={() => save({ speed: s === 1 ? null : s })}
              aria-pressed={s === speed}
            >
              {s}×
            </button>
          ))}
          {item.loop && (
            <button className="vc-btn" onClick={() => save({ loop: null })} title="Clear loop" aria-label="Clear loop">
              ↺
            </button>
          )}
        </div>
      )}
    </div>
  );
}
