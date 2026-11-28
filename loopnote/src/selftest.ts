// Dev-only check of board save/load inside the real webview.
// Runs when the app starts with LOOPNOTE_SELFTEST=<throwaway library>.
import { boardUsage, createBoard, listBoards, loadBoard, renameBoard, saveBoardLayout } from "./boards";
import { LIBRARY } from "./Sidebar";
import { snap, tidy } from "./canvas/geometry";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { createNote, listItems, makePoster, openOriginal, updateItem } from "./items";
import { logLine } from "./library";
import { testHooks } from "./testHooks";

type Api = { refresh: () => Promise<void>; select: (id: string) => void; samples: string[]; only: string | null };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(fn: () => T | null | undefined | false, ms = 3000): Promise<T | null> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const v = fn();
    if (v) return v;
    await wait(50);
  }
  return null;
}

function check(name: string, ok: boolean, detail: unknown = "") {
  logLine(`${ok ? "PASS" : "FAIL"} ${name} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

function mouse(target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, view: window, button: 0, buttons: type === "mouseup" ? 0 : 1 }),
  );
}

export async function runSelftest(api: Api) {
  if (api.only === "paste") {
    try {
      await pasteTests(api);
    } catch (e) {
      check("selftest crashed", false, String(e));
    }
    return logLine("selftest done");
  }
  if (api.only === "elements") {
    try {
      await elementTests(api);
    } catch (e) {
      check("selftest crashed", false, String(e));
    }
    return logLine("selftest done");
  }
  if (api.only === "links") {
    try {
      await linkTests(api);
      await showPlayingLink(api);
    } catch (e) {
      check("selftest crashed", false, String(e));
    }
    return logLine("selftest done");
  }
  try {
    if (!api.samples.length) throw new Error("LOOPNOTE_SAMPLES가 필요해요");
    const item = await importTests(api);
    const b = await createBoard("셀프테스트");
    await saveBoardLayout(b.id, { x: 0, y: 0, zoom: 1 }, [
      { id: "C1", item, x: 100, y: 100, w: 240, h: 180 },
      { id: "C2", item, x: 420, y: 140, w: 200, h: 150 },
      { id: "C3", item: "DELETED", x: 700, y: 140, w: 200, h: 150 },
    ]);
    await api.refresh();
    api.select(b.id);

    const count = await until(() => document.querySelectorAll(".react-flow__node").length === 2);
    check("renders saved cards, skips missing item", !!count, `${document.querySelectorAll(".react-flow__node").length} nodes`);

    // Drag C1 by (120, 60) with real mouse events.
    const el = await until(() => document.querySelector<HTMLElement>('.react-flow__node[data-id="C1"]'));
    if (el) {
      const r = el.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      mouse(el, "mousedown", x, y);
      for (let i = 1; i <= 6; i++) {
        mouse(document, "mousemove", x + 20 * i, y + 10 * i);
        await wait(16);
      }
      mouse(document, "mouseup", x + 120, y + 60);
    }
    await wait(800);
    let saved = await loadBoard(b.id);
    const c1 = saved.cards.find((c) => c.id === "C1");
    // The first move only crosses the drag threshold, so expect at least (100, 50).
    check("drag is saved", !!c1 && c1.x >= 200 && c1.y >= 150, c1);

    // Scroll pans the canvas; the viewport should be saved.
    const pane = document.querySelector(".react-flow__pane");
    pane?.dispatchEvent(new WheelEvent("wheel", { deltaY: 200, deltaMode: 0, bubbles: true, cancelable: true, clientX: 600, clientY: 400 }));
    await wait(1000);
    saved = await loadBoard(b.id);
    check("pan is saved", saved.viewport.y !== 0, saved.viewport);

    await renameBoard(b.id, "이름 바꾼 보드");
    saved = await loadBoard(b.id);
    check("rename keeps layout", saved.name === "이름 바꾼 보드" && saved.cards.length === 2, saved.cards.map((c) => c.id));

    // Leave and come back: the canvas must reload from disk with the same state.
    const before = saved.viewport;
    api.select(""); // nothing selected
    await wait(300);
    api.select(b.id);
    const back = await until(() => document.querySelector<HTMLElement>('.react-flow__node[data-id="C1"]'));
    const transform = document.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform ?? "";
    const [tx, ty, scale] = (transform.match(/-?[\d.]+/g) ?? []).map(Number);
    const same = Math.abs(tx - before.x) < 0.01 && Math.abs(ty - before.y) < 0.01 && Math.abs(scale - before.zoom) < 0.001;
    check("reopen restores cards and viewport", !!back && same, { transform, before });

    await videoTests(api);
    await docTests(api);
    await noteTests(api);
    await canvasToolTests(api);
    await linkTests(api);
    await libraryTests(api);
    await watchTests(api);
    await perfTest(api);
    await showPlayingLink(api);
  } catch (e) {
    check("selftest crashed", false, String(e));
  }
  logLine("selftest done");
}

/** samples: [png, gif, unsupported]. Returns the png's item id. */
async function importTests(api: Api): Promise<string> {
  const [png, gif, other] = api.samples;
  const board = await createBoard("가져오기 테스트");
  await api.refresh();
  testHooks.importAt = undefined;
  api.select(board.id);
  const importAt = await until(() => testHooks.importAt);
  if (!importAt) throw new Error("canvas import hook missing");
  const nodeCount = () => document.querySelectorAll(".react-flow__node").length;

  await importAt([png], 600, 400);
  const img = await until(() => {
    const el = document.querySelector<HTMLImageElement>(".react-flow__node img");
    return el?.complete && el.naturalWidth > 0 ? el : null;
  });
  check("png becomes an image card", nodeCount() === 1 && !!img, img?.naturalWidth);

  await importAt([png], 700, 450);
  const items = await listItems();
  const two = await until(() => nodeCount() === 2);
  check("same file twice reuses the item", !!two && items.length === 1, `${nodeCount()} nodes, ${items.length} items`);
  check("notice says it was reused", !!document.querySelector(".canvas-notice:not(.error)"));

  await importAt([gif], 800, 500);
  const gifLoaded = await until(() =>
    [...document.querySelectorAll<HTMLImageElement>(".react-flow__node img")].some(
      (el) => el.src.endsWith(".gif") && el.complete && el.naturalWidth > 0,
    ),
  );
  check("gif becomes a card", !!gifLoaded && nodeCount() === 3);

  await importAt([other], 600, 400);
  const shown = await until(() => document.querySelector(".canvas-notice.error"));
  check("unsupported file shows an error", !!shown && nodeCount() === 3, shown?.textContent);

  await wait(800);
  const saved = await loadBoard(board.id);
  check("imported cards are saved", saved.cards.length === 3, saved.cards.map((c) => [c.item, c.w, c.h]));
  return items[0].id;
}

const near = (a: number | undefined, b: number, tol: number) => a !== undefined && Math.abs(a - b) <= tol;

function hover(el: Element, on: boolean) {
  el.dispatchEvent(new MouseEvent(on ? "mouseover" : "mouseout", { bubbles: true, relatedTarget: document.body }));
}

/** samples[3] = 30fps 1080p mp4, samples[4] = 25fps webm */
async function videoTests(api: Api) {
  const [, , , mp4, webm] = api.samples;
  const board = await createBoard("영상 테스트");
  await api.refresh();
  testHooks.importAt = undefined;
  api.select(board.id);
  const importAt = await until(() => testHooks.importAt);
  if (!importAt) throw new Error("canvas import hook missing");

  await importAt([mp4], 500, 350);
  await importAt([webm], 900, 350);
  let items = (await listItems()).filter((i) => i.type === "video");
  const v1 = items.find((i) => i.file?.endsWith(".mp4"));
  const v2 = items.find((i) => i.file?.endsWith(".webm"));
  check("mp4 probed (size, duration, fps, poster)",
    v1?.width === 1920 && near(v1?.duration, 20, 0.05) && near(v1?.fps, 30, 0.5) && !!v1?.poster,
    { w: v1?.width, d: v1?.duration, fps: v1?.fps, poster: v1?.poster });
  check("webm fps", near(v2?.fps, 25, 0.5), { fps: v2?.fps, notice: document.querySelector(".canvas-notice")?.textContent });
  const posters = await until(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".video-card img")];
    return imgs.length === 2 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  });
  check("cards show posters, no video until hover",
    !!posters && document.querySelectorAll(".video-card video").length === 0);
  if (!v1) return;

  // Loop 2.0–2.5s and watch where playback goes.
  testHooks.addItem!(await updateItem(v1.id, { loop: { in: 2, out: 2.5 } }));
  const card = document.querySelector<HTMLElement>(`.react-flow__node:has(img[src*="${v1.id}"]) .video-card`);
  if (!card) return check("find mp4 card", false);
  hover(card, true);
  const video = await until(() => {
    const v = card.querySelector("video");
    return v && v.readyState >= 2 && !v.paused ? v : null;
  }, 5000);
  check("hover mounts and plays video", !!video);
  if (!video) return;

  const seen: number[] = [];
  await new Promise<void>((resolve) => {
    const end = performance.now() + 2500;
    const tick = (_: number, m: VideoFrameCallbackMetadata) => {
      seen.push(m.mediaTime);
      if (performance.now() < end) video.requestVideoFrameCallback(tick);
      else resolve();
    };
    video.requestVideoFrameCallback(tick);
  });
  const settled = seen.slice(5); // skip frames from before the first seek landed
  const wraps = settled.filter((t, i) => i > 0 && t < settled[i - 1]).length;
  const lo = Math.min(...settled);
  const hi = Math.max(...settled);
  check("loop stays inside 2.0–2.5s", lo >= 2 - 0.04 && hi < 2.5 && wraps >= 2,
    { min: lo.toFixed(3), max: hi.toFixed(3), wraps, frames: seen.length });

  const half = [...card.querySelectorAll<HTMLButtonElement>(".vc-speed")].find((b) => b.textContent === "0.5×");
  half?.click();
  await until(() => video.playbackRate === 0.5);
  items = await listItems();
  check("speed 0.5 applied and saved", video.playbackRate === 0.5 && items.find((i) => i.id === v1.id)?.speed === 0.5);

  const frame = () => Math.floor(video.currentTime * 30 + 1e-3);
  const key = (k: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  key(".");
  await wait(300);
  const k0 = frame();
  key(".");
  await wait(300);
  const k1 = frame();
  key(",");
  key(",");
  await wait(300);
  const k2 = frame();
  check("period/comma step one frame", video.paused && k1 === k0 + 1 && k2 === k0 - 1, { k0, k1, k2 });

  hover(card, false);
  await wait(200);
  check("leaving removes the video", !card.querySelector("video"));

  const saved = (await listItems()).find((i) => i.id === v1.id);
  check("loop and speed persist in the item", saved?.loop?.in === 2 && saved?.loop?.out === 2.5 && saved?.speed === 0.5, saved?.loop);
  hover(card, true); // leave controls visible for a screenshot
  await wait(1500);
}

/** samples[5..8] = psd, ai (PDF-compatible), pdf, broken psd */
async function docTests(api: Api) {
  const [psd, ai, pdf, broken] = api.samples.slice(5);
  const board = await createBoard("문서 테스트");
  await api.refresh();
  testHooks.importAt = undefined;
  api.select(board.id);
  const importAt = await until(() => testHooks.importAt);
  if (!importAt) throw new Error("canvas import hook missing");

  await importAt([psd, ai, pdf], 600, 300);
  const docs = (await listItems()).filter((i) => ["psd", "ai", "pdf"].includes(i.type) && i.poster);
  check("psd, ai, pdf get Quick Look posters and size",
    // Quick Look renders vectors at the requested 1024px, rasters at most at their own size.
    docs.length === 3 && docs.every((d) => d.poster!.endsWith(".png") && d.width! * 3 === d.height! * 4),
    docs.map((d) => [d.type, d.width, d.height, d.poster]));
  const shown = await until(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(".doc-card img")];
    return imgs.length === 3 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  });
  const badges = [...document.querySelectorAll(".doc-badge")].map((b) => b.textContent).sort();
  check("doc cards show thumbnail and badge", !!shown && badges.join() === "AI,PDF,PSD", badges);

  const psdItem = docs.find((d) => d.type === "psd")!;
  const node = document.querySelector<HTMLElement>(`.react-flow__node:has(img[src*="${psdItem.id}"])`);
  testHooks.lastOpened = undefined;
  node?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  await wait(200);
  const path = await openOriginal(psdItem.id);
  check("double-click opens the original", testHooks.lastOpened === psdItem.id && path.endsWith(".psd"), path);

  const rebuilt = await makePoster(psdItem.id);
  check("poster can be rebuilt", !!rebuilt.poster);

  await importAt([broken], 900, 500);
  // qlmanage hangs on garbage; the import gives up after 15s.
  const label = await until(
    () => [...document.querySelectorAll(".doc-card .card-label")].find((l) => l.textContent?.includes("No preview available")),
    25000,
  );
  check("unreadable psd still becomes a card with a message", !!label, label?.textContent);
  await wait(1000);
}

function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const pressKey = (el: Element, key: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

/** Memo cards, the inspector's memo field, tags and tag autocomplete. samples[0] = png. */
async function noteTests(api: Api) {
  const board = await createBoard("메모 테스트");
  await api.refresh();
  testHooks.importAt = undefined;
  api.select(board.id);
  const importAt = await until(() => testHooks.importAt);
  if (!importAt) throw new Error("canvas import hook missing");

  // Double-click on empty canvas creates a note in edit mode.
  const pane = document.querySelector<HTMLElement>(".react-flow__pane")!;
  const r = pane.getBoundingClientRect();
  pane.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: r.left + 300, clientY: r.top + 250 }));
  const input = await until(() => {
    const el = document.querySelector<HTMLTextAreaElement>(".note-input");
    return el && document.activeElement === el ? el : null;
  });
  check("double-click on canvas makes a note in edit mode", !!input);
  if (!input) return;
  typeInto(input, "첫 등장 오버슈트는 짧게.\n0.3초 안쪽");
  input.blur();
  await wait(400);
  let items = await listItems();
  const note = items.find((i) => i.type === "note");
  check("note text is saved as the markdown body", note?.memo === "첫 등장 오버슈트는 짧게.\n0.3초 안쪽",
    note?.memo);
  check("note shows its text after editing", !!document.querySelector(".note-text")?.textContent?.includes("0.3초"));

  // Select an image card: the inspector shows memo and tags.
  await importAt([api.samples[0]], r.left + 700, r.top + 300);
  const png = items.find((i) => i.type === "image")!;
  const imgNode = await until(() => document.querySelector<HTMLElement>(`.react-flow__node:has(img[src*="${png.id}"])`));
  imgNode?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const memoBox = await until(() => document.querySelector<HTMLTextAreaElement>(".inspector .memo-input"));
  check("selecting a card opens the inspector", !!memoBox);
  if (!memoBox) return;
  typeInto(memoBox, "색 대비 참고");
  await wait(1000);
  items = await listItems();
  check("inspector memo saves", items.find((i) => i.id === png.id)?.memo === "색 대비 참고");

  const tagBox = document.querySelector<HTMLInputElement>(".inspector .tag-field input")!;
  tagBox.focus();
  typeInto(tagBox, "마스크 트랜지션");
  pressKey(tagBox, "Enter");
  await wait(300);
  typeInto(tagBox, "이징");
  pressKey(tagBox, "Enter");
  await wait(400);
  items = await listItems();
  const pngTags = items.find((i) => i.id === png.id)?.tags;
  check("tags are added", pngTags?.join() === "마스크 트랜지션,이징", pngTags);

  // Select the note and pick a tag from autocomplete.
  const noteNode = document.querySelector<HTMLElement>(".react-flow__node:has(.note-card)");
  noteNode?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const noteTagBox = await until(() =>
    !document.querySelector(".inspector .memo-input") ? document.querySelector<HTMLInputElement>(".inspector .tag-field input") : null,
  );
  check("note inspector has tags but no memo field", !!noteTagBox);
  if (!noteTagBox) return;
  noteTagBox.focus();
  typeInto(noteTagBox, "마");
  const suggestion = await until(() => document.querySelector(".tag-suggestions li"));
  check("autocomplete suggests existing tags", suggestion?.textContent === "마스크 트랜지션", suggestion?.textContent);
  pressKey(noteTagBox, "ArrowDown");
  await wait(50); // a person cannot press the next key before React re-renders
  pressKey(noteTagBox, "Enter");
  await wait(400);
  items = await listItems();
  check("picking a suggestion tags the note", items.find((i) => i.type === "note")?.tags.join() === "마스크 트랜지션");

  imgNode?.dispatchEvent(new MouseEvent("click", { bubbles: true })); // leave the inspector open for a screenshot
  await wait(1000);
}

/** Grid, tag filter, search, delete item, delete board. Runs after the other tests filled the library. */
async function libraryTests(api: Api) {
  const total = (await listItems()).length;
  api.select(LIBRARY);
  const cards = () => document.querySelectorAll(".grid-card").length;
  const grid = await until(() => cards() === total);
  check("library grid shows every item", !!grid, `${cards()} of ${total}`);

  const chip = (t: string) => [...document.querySelectorAll<HTMLButtonElement>(".library-tags .chip")].find((c) => c.textContent?.startsWith(t));
  chip("마스크 트랜지션")?.click();
  const two = await until(() => cards() === 2);
  chip("이징")?.click();
  const one = await until(() => cards() === 1);
  check("tag filter narrows (all selected tags must match)", !!two && !!one, cards());
  chip("마스크 트랜지션")?.click();
  chip("이징")?.click();

  const search = document.querySelector<HTMLInputElement>(".library-search")!;
  const results = async (q: string) => {
    typeInto(search, q);
    await wait(150);
    return [...document.querySelectorAll<HTMLElement>(".grid-card")].map((c) => c.dataset.item);
  };
  const items = await listItems();
  const id = (pred: (i: (typeof items)[number]) => boolean) => items.find(pred)?.id;
  const note = id((i) => i.type === "note");
  const png = id((i) => i.type === "image");
  const psd = id((i) => !!i.file?.endsWith("-art.psd"));
  const byMemo = await results("오버슈트");
  const byMemo2 = await results("색 대비");
  const byName = await results("art.psd");
  check("search finds memo text and file names",
    byMemo.join() === note && byMemo2.join() === png && byName.join() === psd, { byMemo, byMemo2, byName });
  await results("");

  // Inspector lists the boards the png sits on.
  document.querySelector<HTMLElement>(`.grid-card[data-item="${png}"]`)?.click();
  const placed = await until(() => {
    const links = document.querySelectorAll(".inspector .placed-list .link");
    return links.length ? links : null;
  });
  const usage = await boardUsage();
  check("inspector shows the boards a card is on", placed?.length === usage[png!]?.length && (placed?.length ?? 0) >= 2,
    [...(placed ?? [])].map((l) => l.textContent));

  // Delete the gif from the library.
  testHooks.autoConfirm = true;
  const gif = items.find((i) => i.type === "gif")!;
  const gifBoards = (await boardUsage())[gif.id] ?? [];
  document.querySelector<HTMLElement>(`.grid-card[data-item="${gif.id}"]`)?.click();
  // Wait for the gif's panel; the previous card's panel is still mounted for a frame.
  (await until(() =>
    document.querySelector(".inspector")?.textContent?.includes("ref-loop.gif")
      ? document.querySelector<HTMLButtonElement>(".inspector-delete")
      : null,
  ))?.click();
  await until(() => cards() === total - 1);
  const after = await listItems();
  const boardsAfter = await Promise.all(gifBoards.map((b) => loadBoard(b)));
  check("deleting an item removes it and its cards from every board",
    !after.some((i) => i.id === gif.id) && gifBoards.length > 0 && boardsAfter.every((b) => !b.cards.some((c) => c.item === gif.id)),
    { boards: gifBoards.length, error: document.querySelector(".library-wrap .error")?.textContent, inspector: document.querySelector(".inspector")?.textContent?.slice(0, 80) });

  // Delete a board from the sidebar; its items stay.
  const video = (await listBoards()).find((b) => b.name === "영상 테스트")!;
  document.querySelector<HTMLButtonElement>(`button[aria-label="Delete board 영상 테스트"]`)?.click();
  const gone = await until(() => ![...document.querySelectorAll(".board-item")].some((b) => b.textContent === "영상 테스트"));
  const left = await listBoards();
  check("deleting a board keeps its items", !!gone && !left.some((b) => b.id === video.id) && (await listItems()).some((i) => i.type === "video"));
  testHooks.autoConfirm = false;

  // Jump from the inspector to a board.
  document.querySelector<HTMLElement>(`.grid-card[data-item="${png}"]`)?.click();
  (await until(() => document.querySelector<HTMLButtonElement>(".inspector .placed-list .link")))?.click();
  check("inspector link opens the board", !!(await until(() => document.querySelector(".react-flow"))));

  api.select(LIBRARY); // leave the grid with a selection for a screenshot
  (await until(() => document.querySelector<HTMLElement>(`.grid-card[data-item="${png}"]`)))?.click();
  await wait(1000);
}

const outsideWrite = (rel: string, text: string | null) => invoke("selftest_write", { rel, text });

/** Edits made outside the app show up; the app's own writes do not echo back. */
async function watchTests(api: Api) {
  api.select(LIBRARY);
  const items = await listItems();
  const png = items.find((i) => i.type === "image")!;
  const md = (memo: string, tags: string[]) =>
    `---\nid: ${png.id}\ntype: image\nfile: ${png.file}\nhash: ${png.hash}\ntags: [${tags.join(", ")}]\nwidth: ${png.width}\nheight: ${png.height}\ncreated: ${png.created}\n---\n${memo}`;

  // Our own save must not come back as a change.
  await wait(1500);
  const before = testHooks.changesSeen ?? 0;
  testHooks.addItem!(await updateItem(png.id, { memo: "앱에서 고친 메모" }));
  await wait(1500);
  check("the app's own writes are ignored", (testHooks.changesSeen ?? 0) === before, { before, after: testHooks.changesSeen });

  // An outside edit updates the grid and the open inspector.
  // The previous test left the png selected; clicking a selected card would deselect it.
  if (!document.querySelector(`.grid-card.selected[data-item="${png.id}"]`)) {
    (await until(() => document.querySelector<HTMLElement>(`.grid-card[data-item="${png.id}"]`)))?.click();
  }
  await until(() => document.querySelector(".inspector .memo-input"));
  await outsideWrite(`items/${png.id}.md`, md("에디터에서 고친 메모", ["마스크 트랜지션", "밖에서 단 태그"]));
  const shown = await until(() =>
    document.querySelector<HTMLTextAreaElement>(".inspector .memo-input")?.value === "에디터에서 고친 메모" &&
    !!document.querySelector(".library-tags")?.textContent?.includes("밖에서 단 태그"),
  5000);
  check("outside edit shows up in grid and inspector", !!shown,
    document.querySelector<HTMLTextAreaElement>(".inspector .memo-input")?.value);

  // Typing in the inspector while the file changes: the file wins and the user is told.
  const box = document.querySelector<HTMLTextAreaElement>(".inspector .memo-input")!;
  let typing = true;
  (async () => {
    for (let i = 0; typing && i < 20; i++) {
      typeInto(box, `입력 중 ${i}`);
      await wait(200);
    }
  })();
  await outsideWrite(`items/${png.id}.md`, md("파일이 이긴다", ["마스크 트랜지션"]));
  const told = await until(() => document.querySelector(".inspector-notice"), 5000);
  typing = false;
  await wait(1000);
  const saved = (await listItems()).find((i) => i.id === png.id);
  check("conflict: the file wins and the user is told",
    !!told && saved?.memo === "파일이 이긴다" && box.value === "파일이 이긴다", { file: saved?.memo, box: box.value });

  // A new item file appears; removing it makes the card disappear.
  const id = "01ZZZZZZZZZZZZZZZZZZZZZZZZ";
  await outsideWrite(`items/${id}.md`, `---\nid: ${id}\ntype: note\ntags: [밖에서]\ncreated: 2026-11-23T00:00:00+09:00\n---\n밖에서 만든 메모`);
  const added = await until(() => document.querySelector(`.grid-card[data-item="${id}"]`), 5000);
  await outsideWrite(`items/${id}.md`, null);
  const removed = await until(() => !document.querySelector(`.grid-card[data-item="${id}"]`), 5000);
  check("outside new and deleted items show up", !!added && !!removed);

  // Moving a card in the open board's JSON reloads the canvas.
  const board = (await listBoards()).find((b) => b.name === "가져오기 테스트")!;
  api.select(board.id);
  await until(() => document.querySelector(".react-flow__node"));
  const data = await loadBoard(board.id);
  const target = data.cards[0].x + 37; // stay on screen: off-screen cards are not rendered
  data.cards[0].x = target;
  await outsideWrite(`boards/${board.id}.json`, JSON.stringify(data, null, 2));
  const moved = await until(() => {
    const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${data.cards[0].id}"]`);
    return el?.style.transform.includes(`${target}px`) ? el : null;
  }, 5000);
  const fileNow = (await loadBoard(board.id)).cards[0];
  check("outside board edit reloads the open canvas", !!moved, {
    file: fileNow.x,
    dom: document.querySelector<HTMLElement>(`.react-flow__node[data-id="${data.cards[0].id}"]`)?.style.transform,
    seen: testHooks.changesSeen,
  });
}

/** Frame times while panning and zooming a board with 100 cards, 20 of them video. */
async function perfTest(api: Api) {
  const items = await listItems();
  const videos = items.filter((i) => i.type === "video");
  const others = items.filter((i) => i.type !== "video");
  const cards = Array.from({ length: 100 }, (_, n) => {
    const item = n % 5 === 0 ? videos[n % videos.length] : others[n % others.length];
    return { id: `P${n}`, item: item.id, x: (n % 10) * 360, y: Math.floor(n / 10) * 280, w: 320, h: 240 };
  });
  const board = await createBoard("성능 테스트");
  await saveBoardLayout(board.id, { x: 0, y: 0, zoom: 0.35 }, cards);
  await api.refresh();
  api.select(board.id);
  await until(() => document.querySelectorAll(".react-flow__node").length > 20, 5000);
  await wait(1500); // let posters decode

  const pane = document.querySelector<HTMLElement>(".react-flow__pane")!;
  const r = pane.getBoundingClientRect();
  async function measure(step: (i: number) => void, ms: number) {
    const deltas: number[] = [];
    let minNodes = Infinity;
    let last = performance.now();
    const end = last + ms;
    let i = 0;
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        deltas.push(now - last);
        last = now;
        step(i++);
        if (i % 10 === 0) minNodes = Math.min(minNodes, document.querySelectorAll(".react-flow__node").length);
        if (now < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    deltas.sort((a, b) => a - b);
    const p95 = deltas[Math.floor(deltas.length * 0.95)];
    return { frames: deltas.length, p50: +deltas[Math.floor(deltas.length / 2)].toFixed(1), p95: +p95.toFixed(1), max: +deltas[deltas.length - 1].toFixed(1), slow: deltas.filter((d) => d > 33).length, minNodesOnScreen: minNodes };
  }
  const wheel = (dx: number, dy: number, ctrl = false) =>
    pane.dispatchEvent(new WheelEvent("wheel", { deltaX: dx, deltaY: dy, ctrlKey: ctrl, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));

  // Circle around so the cards stay on screen the whole time.
  const pan = await measure((i) => wheel(Math.cos(i / 12) * 30, Math.sin(i / 12) * 30), 3000);
  const zoom = await measure((i) => wheel(0, Math.sin(i / 15) * 3, true), 3000);
  const rendered = document.querySelectorAll(".react-flow__node").length;
  const playing = document.querySelectorAll("video").length;
  check("100 cards / 20 videos: pan stays smooth", pan.p95 <= 25 && pan.slow <= 3 && pan.minNodesOnScreen >= 30, pan);
  check("100 cards / 20 videos: zoom stays smooth", zoom.p95 <= 25 && zoom.slow <= 3 && zoom.minNodesOnScreen >= 30, zoom);
  check("no video decodes without hover", playing === 0, { rendered, playing });
}

const keyDown = (code: string, mods: { meta?: boolean; shift?: boolean; alt?: boolean; ctrl?: boolean } = {}) =>
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      code,
      key: code.replace(/^Key|^Digit/, "").toLowerCase(),
      metaKey: !!mods.meta,
      shiftKey: !!mods.shift,
      altKey: !!mods.alt,
      ctrlKey: !!mods.ctrl,
      bubbles: true,
      cancelable: true,
    }),
  );

/** Toolbar, shortcuts, connectors, undo/redo, align, distribute, copy/paste, snap guides. */
async function canvasToolTests(api: Api) {
  const png = (await listItems()).find((i) => i.type === "image")!;
  const board = await createBoard("도구 테스트");
  await saveBoardLayout(board.id, { x: 0, y: 0, zoom: 1 }, [
    { id: "A", item: png.id, x: 60, y: 80, w: 160, h: 120 },
    { id: "B", item: png.id, x: 330, y: 140, w: 160, h: 120 },
    { id: "C", item: png.id, x: 700, y: 60, w: 160, h: 120 },
  ]);
  await api.refresh();
  api.select(board.id);
  await until(() => document.querySelectorAll(".react-flow__node").length === 3);
  (document.activeElement as HTMLElement | null)?.blur();
  const saved = () => loadBoard(board.id);
  const settle = () => wait(650); // longer than the 400ms save debounce: one undo step each

  check("geometry: snap pulls a near edge onto another card",
    (() => {
      const r = snap({ x: 103, y: 300, w: 50, h: 50 }, [{ x: 100, y: 0, w: 80, h: 80 }], 6);
      return r.dx === -3 && r.guides.some((g) => g.x === 100);
    })());

  // Connector A → B, then a label from the side panel.
  testHooks.connect!({ source: "A", target: "B", sourceHandle: "right", targetHandle: "left" });
  testHooks.connect!({ source: "A", target: "A", sourceHandle: "right", targetHandle: "left" });
  await settle();
  let b = await saved();
  check("connector is created and saved; self-loops are refused",
    document.querySelectorAll(".react-flow__edge").length === 1 && b.edges?.length === 1 && b.edges[0].fromSide === "right",
    b.edges);

  document.querySelector<SVGElement>(".react-flow__edge")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const labelBox = await until(() => document.querySelector<HTMLInputElement>(".side-panel .text-input"));
  if (labelBox) {
    labelBox.focus();
    typeInto(labelBox, "이 이징으로 응용");
    labelBox.blur();
  }
  await settle();
  b = await saved();
  check("connector label from the panel is shown and saved",
    b.edges?.[0]?.label === "이 이징으로 응용" && !!document.querySelector(".edge-label")?.textContent?.includes("이 이징"),
    b.edges?.[0]?.label);

  // Undo the label, then the connector; redo brings the connector back.
  keyDown("KeyZ", { meta: true });
  await settle();
  const afterUndo1 = await saved();
  keyDown("KeyZ", { meta: true });
  await settle();
  const afterUndo2 = await saved();
  keyDown("KeyZ", { meta: true, shift: true });
  await settle();
  const afterRedo = await saved();
  check("⌘Z / ⇧⌘Z undo and redo canvas changes",
    afterUndo1.edges?.[0]?.label === "" && afterUndo2.edges?.length === 0 && afterRedo.edges?.length === 1,
    { undo1: afterUndo1.edges?.map((e) => e.label), undo2: afterUndo2.edges?.length, redo: afterRedo.edges?.length });

  // ⌘A then ⌥A aligns left; ⌃⌥H spreads evenly.
  keyDown("KeyA", { meta: true });
  await wait(100);
  check("selecting several cards shows the align panel", !!(await until(() => document.querySelector(".side-panel .icon-row"))));
  keyDown("KeyA", { alt: true });
  await settle();
  b = await saved();
  check("⌥A aligns selected cards to the left edge", b.cards.every((c) => c.x === 60), b.cards.map((c) => c.x));
  keyDown("KeyZ", { meta: true });
  await settle();
  keyDown("KeyH", { ctrl: true, alt: true });
  await settle();
  b = await saved();
  const byX = [...b.cards].sort((p, q) => p.x - q.x);
  const gaps = byX.slice(1).map((c, i) => c.x - (byX[i].x + byX[i].w));
  check("⌃⌥H distributes horizontal gaps evenly", Math.abs(gaps[0] - gaps[1]) <= 1, gaps);

  // ⌘D duplicates the selection with the connector between duplicated cards.
  keyDown("KeyD", { meta: true });
  await settle();
  b = await saved();
  check("⌘D duplicates cards and their connectors", b.cards.length === 6 && b.edges?.length === 2, { cards: b.cards.length, edges: b.edges?.length });
  keyDown("KeyC", { meta: true });
  keyDown("KeyV", { meta: true });
  await settle();
  b = await saved();
  check("⌘C ⌘V pastes a copy", b.cards.length === 9, b.cards.length);

  // Tool keys and the note tool.
  const active = () => document.querySelector(".toolbar .tool.active")?.getAttribute("aria-label");
  keyDown("KeyH");
  await wait(80);
  const hand = active();
  keyDown("KeyX");
  await wait(80);
  const conn = active();
  keyDown("Escape");
  await wait(80);
  const sel = active();
  check("V H X Esc switch toolbar tools", !!hand?.startsWith("Hand") && !!conn?.startsWith("Connector") && !!sel?.startsWith("Select"), { hand, conn, sel });
  keyDown("KeyS");
  await wait(80);
  const pane = document.querySelector<HTMLElement>(".react-flow__pane")!;
  const r = pane.getBoundingClientRect();
  pane.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + 200, clientY: r.bottom - 120 }));
  const note = await until(() => document.querySelector(".note-input"));
  (note as HTMLElement | null)?.blur();
  check("S then click places a memo and returns to select", !!note && !!active()?.startsWith("Select"));
  await settle();

  keyDown("Escape");
  await snapDragTest(api, png.id);

  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  check("theme follows macOS appearance", bg === (dark ? "#121214" : "#f3f3f4"), { dark, bg });
}

/** Drag a card to 2px off another card's left edge on a clean board; it must land exactly on it. */
async function snapDragTest(api: Api, item: string) {
  const board = await createBoard("스냅 테스트");
  await saveBoardLayout(board.id, { x: 40, y: 40, zoom: 1 }, [
    { id: "A", item, x: 60, y: 40, w: 160, h: 120 },
    { id: "C", item, x: 380, y: 300, w: 160, h: 120 },
  ]);
  await api.refresh();
  api.select(board.id);
  const el = await until(() => document.querySelector<HTMLElement>('.react-flow__node[data-id="C"]'));
  if (!el) return check("dragging near an edge snaps onto it and shows a guide", false, "card C not on screen");
  await wait(300);
  const box = el.getBoundingClientRect();
  const [x, y] = [box.left + 20, box.top + 20];
  const tx = 60 + 2 - 380; // zoom 1: screen px = flow px
  mouse(el, "mousedown", x, y);
  mouse(document, "mousemove", x + 2, y); // crosses the drag threshold; not applied
  await wait(16);
  for (let i = 1; i <= 10; i++) {
    mouse(document, "mousemove", x + 2 + (tx * i) / 10, y);
    await wait(16);
  }
  const shownGuides = document.querySelectorAll(".guides line").length;
  mouse(document, "mouseup", x + 2 + tx, y);
  await wait(650);
  const after = (await loadBoard(board.id)).cards.find((c) => c.id === "C")!;
  const guidesAfter = document.querySelectorAll(".guides line").length;
  check("dragging near an edge snaps onto it and shows a guide; guides hide on drop",
    after.x === 60 && shownGuides > 0 && guidesAfter === 0, { cx: after.x, shownGuides, guidesAfter });
}

/** YouTube / Reels links: toolbar popover, ⌘V from the clipboard, dedupe, player, open in browser. */
async function linkTests(api: Api) {
  const board = await createBoard("링크 테스트");
  await api.refresh();
  api.select(board.id);
  // Wait for the new board's canvas, not the previous board's toolbar.
  await until(() => document.querySelector(".side-panel .panel-title")?.textContent === "링크 테스트");
  (document.activeElement as HTMLElement | null)?.blur();
  const linkItems = async () => (await listItems()).filter((i) => i.type === "link");

  // Toolbar: an invalid link shows an error; a youtu.be link becomes a 16:9 YouTube card.
  document.querySelector<HTMLButtonElement>('.toolbar button[aria-label="Add link"]')?.click();
  const input = await until(() => document.querySelector<HTMLInputElement>(".link-popover input"));
  if (!input) return check("toolbar link popover opens", false);
  const submit = () => document.querySelector<HTMLFormElement>(".link-popover")?.requestSubmit();
  typeInto(input!, "not a link");
  submit();
  const err = await until(() => document.querySelector(".link-popover .link-error"));
  typeInto(input!, "https://youtu.be/dQw4w9WgXcQ");
  submit();
  const yt = await until(() => document.querySelector(".react-flow__node .link-card.youtube"));
  let links = await linkItems();
  check("toolbar: invalid link is refused, youtu.be link becomes a YouTube card",
    !!err && !!yt && links[0]?.source === "https://www.youtube.com/watch?v=dQw4w9WgXcQ" && !document.querySelector(".link-popover"),
    links.map((l) => l.source));
  await wait(600);

  // ⌘V with a Reels link on the clipboard makes a vertical Instagram card.
  await writeText("https://www.instagram.com/reel/C1abcDEF2gh/?igsh=abc123");
  keyDown("KeyV", { meta: true });
  const ig = await until(() => document.querySelector(".react-flow__node .link-card.instagram"));
  links = await linkItems();
  const reel = links.find((l) => l.source?.includes("instagram"));
  check("⌘V pastes a Reels link as a vertical Instagram card",
    !!ig && reel?.source === "https://www.instagram.com/reel/C1abcDEF2gh/" && reel.height! > reel.width!, reel?.source);
  await wait(600);

  // The same YouTube video in another URL form reuses the item.
  await writeText("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s");
  keyDown("KeyV", { meta: true });
  await until(() => document.querySelectorAll(".react-flow__node .link-card.youtube").length === 2);
  links = await linkItems();
  check("same video pasted again reuses the item", links.length === 2 && document.querySelectorAll(".link-card.youtube").length === 2, links.length);
  await wait(600);

  // Play loads the YouTube embed inside the card.
  const node = document.querySelector<HTMLElement>(".react-flow__node:has(.link-card.youtube)")!;
  node.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  node.querySelector<HTMLButtonElement>(".link-play")?.click();
  const frame = await until(() => node.querySelector<HTMLIFrameElement>("iframe.link-player"));
  check("play loads the YouTube player in the card", !!frame?.src.startsWith("https://www.youtube.com/embed/dQw4w9WgXcQ"), frame?.src);

  const url = await openOriginal(links[0].id);
  check("double-click target for a link is the URL", url === "https://www.youtube.com/watch?v=dQw4w9WgXcQ", url);

  // Copying cards still pastes cards, not the last link.
  keyDown("KeyC", { meta: true });
  await wait(100);
  const before = document.querySelectorAll(".react-flow__node").length;
  keyDown("KeyV", { meta: true });
  const after = await until(() => document.querySelectorAll(".react-flow__node").length === before + 1);
  check("⌘C ⌘V after a link still pastes cards", !!after, { before, now: document.querySelectorAll(".react-flow__node").length });
}

/** Ends on the link board with the front-most YouTube card playing, for a screenshot. */
async function showPlayingLink(api: Api) {
  const links = (await listBoards()).find((b) => b.name === "링크 테스트");
  if (!links) return;
  api.select(links.id);
  await until(() => document.querySelector(".side-panel .panel-title")?.textContent === "링크 테스트");
  const yt = await until(() => [...document.querySelectorAll<HTMLElement>(".react-flow__node:has(.link-card.youtube)")].pop());
  yt?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  (await until(() => yt?.querySelector<HTMLButtonElement>(".link-play")))?.click();
  await wait(8000);
}

/** Frames, text, shapes, colours, tidy up, frame selection and the zoom readout. */
async function elementTests(api: Api) {
  const note = await createNote("프레임 안 메모");
  testHooks.addItem?.(note);
  const board = await createBoard("요소 테스트");
  await saveBoardLayout(board.id, { x: 0, y: 0, zoom: 1 }, [
    { id: "N1", item: note.id, x: 120, y: 140, w: 200, h: 120 },
    { id: "N2", item: note.id, x: 460, y: 160, w: 200, h: 120 },
    { id: "F1", kind: "frame", text: "1순위 · 골드", color: "yellow", x: 80, y: 80, w: 300, h: 240 },
  ]);
  await api.refresh();
  api.select(board.id);
  const loaded = await until(() => document.querySelectorAll(".react-flow__node").length === 3);
  check("board with a frame and two notes renders", !!loaded, document.querySelectorAll(".react-flow__node").length);
  await wait(300);
  (document.activeElement as HTMLElement | null)?.blur();
  const saved = () => loadBoard(board.id);
  const settle = () => wait(650);
  const frameEl = document.querySelector<HTMLElement>('.react-flow__node[data-id="F1"]');
  const firstNode = document.querySelector(".react-flow__node")?.getAttribute("data-id");
  check("frames load with their title and sit behind cards",
    frameEl?.querySelector(".frame-title")?.textContent === "1순위 · 골드" && firstNode === "F1", { firstNode });

  check("geometry: tidy lays 4 rects out in a 2x2 grid",
    (() => {
      const t = tidy([
        { id: "a", x: 0, y: 0, w: 100, h: 50 },
        { id: "b", x: 300, y: 10, w: 80, h: 60 },
        { id: "c", x: 20, y: 200, w: 100, h: 40 },
        { id: "d", x: 250, y: 220, w: 100, h: 40 },
      ]);
      const at = Object.fromEntries(t.map((p) => [p.id, p]));
      return at.a.x === 0 && at.b.x === 132 && at.c.y === 92 && at.d.x === 132 && at.d.y === 92;
    })());

  // Drag the frame by its title: the note inside moves with it, the one outside stays.
  const title = frameEl!.querySelector<HTMLElement>(".frame-title")!;
  const t = title.getBoundingClientRect();
  const [x, y] = [t.left + 10, t.top + 6];
  mouse(title, "mousedown", x, y);
  mouse(document, "mousemove", x + 2, y);
  await wait(16);
  for (let i = 1; i <= 8; i++) {
    mouse(document, "mousemove", x + 2 + (100 * i) / 8, y + (60 * i) / 8);
    await wait(16);
  }
  mouse(document, "mouseup", x + 102, y + 60);
  await settle();
  let b = await saved();
  const f1 = b.cards.find((c) => c.id === "F1")!;
  const n1 = b.cards.find((c) => c.id === "N1")!;
  const n2 = b.cards.find((c) => c.id === "N2")!;
  check("moving a frame carries the cards inside it",
    f1.x - 80 === n1.x - 120 && f1.y - 80 === n1.y - 140 && f1.x > 80 && n2.x === 460, { f1, n1, n2 });

  // Text tool: T, click, type, blur.
  const pane = document.querySelector<HTMLElement>(".react-flow__pane")!;
  const frame = document.querySelector<HTMLElement>(".canvas-frame")!;
  const r = pane.getBoundingClientRect();
  const click = (px: number, py: number) => {
    for (const type of ["pointerdown", "pointerup"]) {
      pane.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: px, clientY: py, button: 0, pointerId: 1 }));
    }
  };
  keyDown("KeyT");
  await wait(80);
  click(r.left + 200, r.bottom - 160);
  const textBox = await until(() => document.querySelector<HTMLTextAreaElement>("textarea.text-body"));
  if (textBox) {
    typeInto(textBox, "모션 기본값");
    textBox.blur();
  }
  await settle();
  b = await saved();
  const text = b.cards.find((c) => c.kind === "text");
  check("T then click adds text that saves", text?.text === "모션 기본값" && !!document.querySelector(".tool.active[aria-label^='Select']"), text);

  // Shape tool: R, drag to draw a 200x100 shape; the panel switches it to an ellipse.
  keyDown("KeyR");
  await wait(80);
  const [sx, sy] = [r.left + 500, r.top + 360];
  pane.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: sx, clientY: sy, button: 0, pointerId: 1 }));
  frame.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: sx + 100, clientY: sy + 50, pointerId: 1 }));
  await wait(30);
  const drafting = !!document.querySelector(".draw-draft");
  frame.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: sx + 200, clientY: sy + 100, pointerId: 1 }));
  frame.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: sx + 200, clientY: sy + 100, pointerId: 1 }));
  const shapeText = await until(() => document.querySelector<HTMLTextAreaElement>("textarea.shape-text"));
  shapeText?.blur();
  await wait(100);
  [...document.querySelectorAll<HTMLButtonElement>(".side-panel .icon-btn")].find((x) => x.textContent === "Ellipse")?.click();
  document.querySelector<HTMLButtonElement>('.side-panel .swatch[data-color="pink"]')?.click();
  await settle();
  b = await saved();
  const shape = b.cards.find((c) => c.kind === "shape");
  check("R then drag draws a shape; panel sets ellipse and colour",
    drafting && shape?.w === 200 && shape?.h === 100 && shape.shape === "ellipse" && shape.color === "pink" &&
      !!document.querySelector(".shape ellipse"),
    { drafting, shape });

  // ⌘A, ⌃⌥T tidies the non-frame elements; ⌥⌘G wraps everything in a new frame.
  keyDown("KeyA", { meta: true });
  await wait(120);
  const hasLayout = !!document.querySelector('.side-panel button[aria-label^="Tidy up"]');
  keyDown("KeyT", { ctrl: true, alt: true });
  await settle();
  b = await saved();
  const nonFrames = b.cards.filter((c) => c.kind !== "frame");
  const rowsY = new Set(nonFrames.map((c) => c.y));
  check("⌃⌥T tidies the selection into a grid", hasLayout && rowsY.size === 2, nonFrames.map((c) => [c.x, c.y]));
  keyDown("KeyG", { meta: true, alt: true });
  await settle();
  b = await saved();
  const frames = b.cards.filter((c) => c.kind === "frame");
  const outer = frames.find((c) => c.id !== "F1");
  const inside = outer && b.cards.filter((c) => c !== outer).every((c) => c.x >= outer.x && c.y >= outer.y && c.x + c.w <= outer.x + outer.w);
  check("⌥⌘G frames the selection", frames.length === 2 && !!inside, outer);

  // Undo removes the new frame.
  keyDown("KeyZ", { meta: true });
  await settle();
  b = await saved();
  check("undo removes the new frame", b.cards.filter((c) => c.kind === "frame").length === 1);

  // Sticky note colour from the inspector.
  document.querySelector<HTMLElement>('.react-flow__node[data-id="N2"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const swatch = await until(() => document.querySelector<HTMLButtonElement>('.side-panel .swatch[data-color="green"]'));
  swatch?.click();
  const green = await until(() => document.querySelector('.react-flow__node[data-id="N2"] .note-card[data-color="green"]'));
  const item = (await listItems()).find((i) => i.id === note.id);
  check("sticky note colour is saved on the note", !!green && item?.color === "green", {
    color: item?.color,
    selected: document.querySelectorAll(".react-flow__node.selected").length,
    panel: document.querySelector(".side-panel .panel-title, .side-panel .inspector-type")?.textContent,
  });

  const zoom = document.querySelector(".zoom-value")?.textContent;
  check("zoom readout shows the zoom", !!zoom && /^\d+%/.test(zoom), zoom);

  // Reopen: everything comes back.
  api.select(LIBRARY);
  await wait(300);
  api.select(board.id);
  const back = await until(() => document.querySelectorAll(".react-flow__node").length === 5 && document.querySelector(".shape ellipse"));
  check("reopening restores frames, text and shapes", !!back, {
    rendered: document.querySelectorAll(".react-flow__node").length,
    saved: (await saved()).cards.map((c) => c.kind ?? "card"),
  });
}

/**
 * ⌘V with a screenshot on the clipboard (the runner puts a PNG there before launch), then with
 * plain text.
 */
async function pasteTests(api: Api) {
  const board = await createBoard("붙여넣기 테스트");
  await api.refresh();
  api.select(board.id);
  await until(() => document.querySelector(".side-panel .panel-title")?.textContent === "붙여넣기 테스트");
  await wait(300);
  (document.activeElement as HTMLElement | null)?.blur();
  const saved = () => loadBoard(board.id);

  keyDown("KeyV", { meta: true });
  const img = await until(() => document.querySelector<HTMLImageElement>(".react-flow__node-card img.card-media"), 5000);
  await wait(650);
  let b = await saved();
  const items = await listItems();
  const pasted = items.find((i) => i.type === "image");
  check("⌘V with a screenshot adds an image card", !!img && b.cards.length === 1 && !!pasted?.file?.includes("Pasted image"),
    { file: pasted?.file, size: [pasted?.width, pasted?.height], notice: document.querySelector(".canvas-notice")?.textContent });

  keyDown("KeyV", { meta: true });
  const reused = await until(() => document.querySelector(".canvas-notice:not(.error)")?.textContent?.includes("already"), 5000);
  check("pasting the same image again reuses the item", !!reused && (await listItems()).filter((i) => i.type === "image").length === 1);

  await writeText("붙여넣은 메모 텍스트");
  keyDown("KeyV", { meta: true });
  await until(() => document.querySelector(".react-flow__node-text"));
  await wait(650);
  b = await saved();
  const text = b.cards.find((c) => c.kind === "text");
  check("⌘V with plain text adds a text element", text?.text === "붙여넣은 메모 텍스트", text);
}
