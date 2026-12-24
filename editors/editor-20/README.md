# Kerf

A video editor that runs in a desktop browser, with the server that stores the work and renders the final video.

```sh
./setup.sh                       # installs and builds everything inside this folder (needs the internet)
./start.sh                       # http://localhost:3000
PORT=4000 DATA_DIR=/path ./start.sh
npm test                         # API and editing tests
```

Needs Node.js 24 or newer, and `ffmpeg`/`ffprobe` (with libx264) on the PATH. Use a current Chrome or Edge: the preview decodes video with WebCodecs.

## What it does

- **Import** video, sound and pictures (drag in anywhere), phone HEVC/HDR/rotated/variable-frame-rate files included.
- **Timeline** with filmstrips and waveforms: magnetic main track, overlays, titles, shapes, captions and sound tracks; trim, split, blade, reorder, ripple delete, range cut, snapping, skimming, markers, copy/paste.
- **On the picture**: move, scale, rotate and type titles; place overlays.
- **Effects**: 21 transitions, 12 looks and colour controls, green screen, masks, borders, shadows, blurred-fill for upright video, keyframes, entrance animations, camera moves, speed and reverse, freeze frame.
- **Sound**: volume, fades, ducking under speech, noise reduction, voice effects, normalize, detach, voiceover recording, built-in music and sound effects.
- **Smart tools**: captions from speech (runs locally), remove silences, YouTube chapters, SRT import/export.
- **Record** screen, camera or both.
- **Saves by itself**, with undo/redo for every change. Press `?` for keyboard shortcuts.
- **Export** to MP4 on the server, with progress, cancel and download; save any frame as PNG.

## How it is built

| Part | Choice |
| --- | --- |
| Language | TypeScript throughout; Node runs the server sources directly |
| Editor | React, a DOM timeline with canvas filmstrips, WebCodecs (mediabunny) and Web Audio |
| Server | `node:http`, `node:sqlite`, ffmpeg |
| Picture | `shared/render.ts`: one Canvas 2D compositor, run by the browser for the preview and by the server (Skia, `@napi-rs/canvas`) for the export, with the same font files |
| Sound | `shared/audiomix.ts`: one mixer for both |
| Captions | Whisper (base) through transformers.js |

Because preview and export share the drawing and mixing code, they match. The preview plays smaller H.264 copies of the videos; the export reads the originals.

```
shared/   project types, timing, drawing, mixing
server/   API, media processing, export queue and render workers
web/src/  engine/ (playback) · store/ (state, edits, saving) · ui/
```

Nothing is lost when the server stops: the database is in WAL mode with full sync, files are written to a temporary name and renamed, and an interrupted export continues from its finished segments at the next start.

## Beyond the base API

`/api/media` items also carry `status` (`processing`/`ready`/`failed`), `progress`, `size`, `createdAt` and `fps`. Projects accept optional `overlays`, `shapes`, `captions`, `captionStyle`, `markers`, `background` and `masterVolume`, and more properties on clips and titles (see `shared/types.ts`). Exports accept `{"quality": "high" | "standard" | "small"}`.
