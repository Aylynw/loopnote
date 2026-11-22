import { assetSrc, savePoster, updateItem, type Item } from "./items";

const FALLBACK_FPS = 30;
const POSTER_LONG_SIDE = 640;

function once(el: HTMLVideoElement, event: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      el.removeEventListener(event, done);
      resolve(false);
    }, ms);
    function done() {
      clearTimeout(timer);
      resolve(true);
    }
    el.addEventListener(event, done, { once: true });
  });
}

/** Median interval between presented frames, from requestVideoFrameCallback. */
function measureFps(video: HTMLVideoElement): Promise<number | null> {
  return new Promise((resolve) => {
    const times: number[] = [];
    const timer = setTimeout(finish, 2500);
    function finish() {
      clearTimeout(timer);
      const deltas = times
        .slice(1)
        .map((t, i) => t - times[i])
        .filter((d) => d > 0)
        .sort((a, b) => a - b);
      if (deltas.length < 4) return resolve(null);
      const fps = 1 / deltas[Math.floor(deltas.length / 2)];
      resolve(Math.round(fps * 100) / 100);
    }
    function onFrame(_: number, meta: VideoFrameCallbackMetadata) {
      times.push(meta.mediaTime);
      if (times.length >= 16) finish();
      else video.requestVideoFrameCallback(onFrame);
    }
    video.requestVideoFrameCallback(onFrame);
  });
}

async function capturePoster(video: HTMLVideoElement): Promise<Uint8Array | null> {
  const scale = Math.min(1, POSTER_LONG_SIDE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/**
 * Reads size, duration and fps from a library video and caches its first frame as a poster.
 * Writes the results into the item and returns the updated item.
 */
export async function probeVideo(library: string, item: Item): Promise<Item> {
  const video = document.createElement("video");
  // WebKit only presents frames for a rendered element, so keep it on screen but invisible.
  video.style.cssText = "position:fixed;left:0;top:0;width:160px;height:90px;opacity:0;pointer-events:none;z-index:-1";
  // The asset protocol answers with CORS headers; without this the poster canvas is tainted.
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = assetSrc(library, item.file!);
  document.body.appendChild(video);
  try {
    if (!(await once(video, "loadedmetadata", 8000))) throw new Error("Couldn't read the video");
    let fps: number | null = null;
    if ("requestVideoFrameCallback" in video) {
      await video.play().catch(() => {});
      fps = await measureFps(video);
      video.pause();
    }
    video.currentTime = 0;
    await once(video, "seeked", 3000);
    const poster = await capturePoster(video);
    if (poster) await savePoster(item.id, poster);
    return await updateItem(item.id, {
      width: video.videoWidth,
      height: video.videoHeight,
      duration: Math.round(video.duration * 1000) / 1000,
      fps: fps ?? FALLBACK_FPS,
    });
  } finally {
    video.removeAttribute("src");
    video.load();
    video.remove();
  }
}

/** Frame k is on screen for t in [k/fps, (k+1)/fps); seek to the middle of the target frame. */
export function frameStepTime(current: number, fps: number, step: number, duration: number) {
  const k = Math.floor(current * fps + 1e-3) + step;
  return Math.min(Math.max((k + 0.5) / fps, 0), duration);
}
