# Cutwright

A video editor in the browser, with the server that stores your media and renders
your videos. Everything runs on your own computer; no accounts, no API keys, no
internet once it is set up.

```sh
./setup.sh   # installs, builds, and fetches the speech model (needs internet)
./start.sh   # http://localhost:3000
```

| Variable   | Default  | Meaning                                                   |
| ---------- | -------- | --------------------------------------------------------- |
| `PORT`     | `3000`   | Port to listen on                                         |
| `DATA_DIR` | `./data` | Media, projects, exports and the database                 |
| `HOST`     | loopback | `0.0.0.0` lets other computers connect (there is no login) |

Needs Node.js 22.13 or newer (tests: 22.18), ffmpeg and ffprobe on the `PATH`,
and a current Chrome or Edge for the editor.

## What is in it

- **Timeline:** magnetic main track, overlay, text and audio tracks, thumbnails
  and waveforms, trim, split, ripple and roll edits, snapping, markers, beat
  markers for music, freeze frame, speed and reverse, keyframes, undo and redo
  for everything, keyboard shortcuts (press `?`).
- **Picture:** fit and crop, position and rotation on the canvas, colour
  controls, 16 looks, green screen, blend modes, blurred backdrop, frames and
  shadows, 18 transitions, animations.
- **Text:** 14 title styles and 15 typefaces, typed and dragged right on the
  picture; shapes and stickers; automatic captions with word highlighting, and
  editing by deleting words from the transcript.
- **Sound:** fades, volume, panning, auto-ducking under speech, loudness
  matching, noise reduction, voice enhancement, silence removal, 14 sound effects.
- **Recording:** voiceover, screen and camera, straight into the timeline.
- **Export:** MP4 (H.264 and AAC) in four quality levels, with progress, rendered
  on the server, resumed after a restart.

## How it works

- `src/shared/` draws every frame (Canvas 2D) and mixes all sound. The browser
  preview and the server's export run this same code, which is why the exported
  video matches what you saw.
- `src/server/` is a Node.js server: the HTTP API from `SPEC.md`, SQLite
  (`node:sqlite`), media processing with ffmpeg, and export workers that render
  in parallel, in resumable pieces.
- `src/web/` is the editor (React). The preview decodes small proxy copies with
  WebCodecs, so jumping anywhere is immediate.

## Tests

```sh
npm test            # editing operations
npm run test:e2e    # server, exports frame by frame and sample by sample, crashes, Chrome
```

The tests make their own media under `.tmp/`. Those that need speech use the
macOS `say` command and are skipped elsewhere.

## Limits

- Developed and tested on macOS with Chrome. Other systems and browsers are untried.
- Voiceover, screen and camera recording were only tested with simulated devices.
- Captions come from the Whisper "base" model running locally: expect some wrong
  words, more in noisy recordings.
- Text edges are smoothed slightly differently in a small preview than in the export.
- Slowing sound down while keeping its pitch smears sharp sounds a little,
  more the slower it gets.
- HDR footage is converted to standard range.
- MPEG-TS, MPEG, FLV and raw streams are re-wrapped on import, which takes extra
  disk space.
