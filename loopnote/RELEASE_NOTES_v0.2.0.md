# Loopnote 0.2.0

Loopnote is a macOS app for collecting motion references (video, GIF, images) and design files (PSD, AI, PDF) on infinite canvas boards. Everything is stored as plain files in a library folder you choose: Markdown for items, JSON for boards, and copies of the originals.

This is the first public release.

## What's in it

### Library and boards
- Pick a library folder on first launch (default `~/Loopnote`). Boards, items and assets live there as plain files you can read in Finder.
- Each board has its own canvas. The same card can sit on several boards.
- The library view shows every card in a grid, with tag filters and memo search.
- Importing a file you already have (same SHA-256) reuses the existing item instead of copying it again.
- Files changed outside the app are picked up while it runs.

### Cards
- **Images and GIFs** (png, jpg, webp, gif).
- **Video** (mp4, mov, webm): loops on hover, with a mini timeline for loop ranges, 0.25× / 0.5× / 1× speed, and `,` / `.` to step one frame.
- **PSD, AI, PDF**: Quick Look previews. Double-click opens the file in its default app.
- **Links**: YouTube (including Shorts) and Instagram Reels play inside the card. Other links open in the browser.
- **Notes**, plus a memo field and tags on every card.

### Board elements
- Frames (F), text (T) and shapes (R: rectangle, ellipse, diamond).
- Nine colours for notes, frames, shapes and text.
- Arrows between cards, with labels.
- Align, distribute and tidy up from the right-hand panel or the keyboard. ⌥⌘G wraps the selection in a frame.
- Snapping guides while dragging, undo/redo for layout and arrows, zoom menu.

### Paste (⌘V)
New in this release:
- An image on the clipboard (a screenshot, a copied picture) becomes an image card.
- Plain text becomes a text element.

Links still become link cards, and cards copied inside the app paste as before.

## Download

| File | For |
|---|---|
| `Loopnote_0.2.0_aarch64.dmg` | Apple Silicon Macs. Open it and drag Loopnote to Applications |
| `Loopnote_0.2.0_aarch64.app.zip` | The same app as a zip |

Intel Macs aren't covered by this build. You can build from source (see below).

### First launch
The app isn't signed or notarized, so macOS will block it the first time. Either right-click Loopnote in Applications and choose **Open**, or run:

```bash
xattr -dr com.apple.quarantine /Applications/Loopnote.app
```

## Build from source

Requires Node.js and Rust.

```bash
cd loopnote
npm install
npm run tauri build
```

The bundles end up in `loopnote/src-tauri/target/release/bundle/`.

## Known limitations
- macOS only. PSD, AI and PDF previews rely on Quick Look, so files Quick Look can't read (a PSD without a merged image, an AI file saved without PDF compatibility) show a placeholder.
- Undo covers layout and arrows only, not memo or tag edits.
- No sync, sharing or collaboration.
