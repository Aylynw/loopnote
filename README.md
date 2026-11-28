# Loopnote

Loopnote is a macOS app for collecting motion references next to your own design files. Drop videos, GIFs, images, PSD, AI and PDF files onto an infinite canvas, loop the part of a clip you care about, and tag everything so you can find it again.

There's no account and no cloud. Everything lives in a folder you pick, as plain Markdown, JSON and copies of your files.

## Download

Grab the latest `.dmg` or `.zip` from [Releases](../../releases). Builds are for Apple Silicon Macs. On Intel, build from source.

The app isn't signed or notarized, so macOS blocks it on first launch. Right-click Loopnote in Applications and choose **Open**, or run:

```bash
xattr -dr com.apple.quarantine /Applications/Loopnote.app
```

## Features

**Cards**

| Card | What it does |
|---|---|
| Image, GIF | png, jpg, webp, gif |
| Video | mp4, mov, webm. Plays on hover. Set a loop range on the mini timeline, switch between 0.25×, 0.5× and 1×, and step frames with `,` and `.` |
| PSD, AI, PDF | Quick Look preview. Double-click opens the file in Photoshop, Illustrator or its default app |
| Link | YouTube, Shorts and Instagram Reels play inside the card. Other links open in the browser |
| Note | A Markdown note that shows up in search |

Every card has a short memo and tags, and tags autocomplete from ones you've used.

**Boards**
- Each board is its own canvas, and a card can sit on more than one board.
- Frames, text and shapes (rectangle, ellipse, diamond) in nine colours.
- Arrows between cards, with labels.
- Snapping guides, align and distribute, and tidy up into a grid.
- ⌘V pastes links as link cards, clipboard images as image cards, and plain text as text.

**Library**
- One grid of every card across all boards, filtered by tag or searched by memo.
- Importing the same file twice reuses the existing card instead of copying it again.
- Edits made to the library folder outside the app show up while it's running.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| V / H / S / T / F / R / X | Select / Hand / Note / Text / Frame / Shape / Arrow |
| ⌘Z / ⇧⌘Z | Undo / Redo (layout and arrows) |
| ⌘C / ⌘V / ⌘D / ⌘A | Copy / Paste / Duplicate / Select all |
| ⌥A / ⌥D / ⌥W / ⌥S | Align left / right / top / bottom |
| ⌥H / ⌥V | Align horizontal / vertical centres |
| ⌃⌥H / ⌃⌥V | Distribute horizontally / vertically |
| ⌃⌥T | Tidy up |
| ⌥⌘G | Wrap the selection in a frame |
| ⌘+ / ⌘− | Zoom in / out |
| ⇧1 / ⇧0 | Zoom to fit / 100% |
| , / . | Previous / next frame on the hovered video |

## Where your data lives

```
Loopnote/
  assets/   copies of the original files
  items/    one Markdown file per card (frontmatter + memo)
  boards/   one JSON file per board
  .cache/   posters and thumbnails
```

An item looks like this:

```markdown
---
id: 01JD7Q8ZK3M5XW2N4P6R8T0V1A
type: video
file: assets/01JD7Q8ZK3M5XW2N4P6R8T0V1A-mask-transition.mp4
hash: 9f2c…
tags: [mask transition, easing]
loop: { in: 1.2, out: 3.4 }
speed: 0.5
fps: 30
created: 2026-11-22T23:40:00+09:00
---
Short overshoot on the first entrance.
```

Removing a card from a board leaves the item in the library. Deleting it from the library view moves its files to the Trash.

## Build from source

You need macOS, Node.js and Rust.

```bash
cd loopnote
npm install
npm run tauri dev
```

For a release build (`.app` and `.dmg` in `loopnote/src-tauri/target/release/bundle/`):

```bash
npm run tauri build
```

Built with [Tauri 2](https://tauri.app), React, TypeScript and [React Flow](https://reactflow.dev).

## Limitations

- macOS only.
- PSD, AI and PDF previews come from Quick Look. A PSD without a merged image or an AI file saved without PDF compatibility shows a placeholder.
- Undo doesn't cover memo or tag edits.
- No sync, sharing or collaboration.

## License

[MIT](LICENSE)
