# Kerf

A video editor that runs in the browser, with a server that stores everything and renders the
finished video. The API and the start scripts follow [SPEC.md](SPEC.md).

```sh
./setup.sh                          # installs and builds (needs the internet once)
./start.sh                          # http://localhost:3000, data in ./data
PORT=4000 DATA_DIR=/tmp/k ./start.sh
```

Needs Node 23.6 or newer, `ffmpeg` and `ffprobe` on the PATH, and a current Chrome, Edge or
other browser with WebCodecs and WebGL 2. Nothing leaves the machine at run time.

## What is in the editor

- **Timeline**: thumbnails and waveforms, a magnetic main track (can be switched off), overlay,
  title, shape, caption and audio tracks, snapping, frame stepping, J/K/L, markers, ripple and
  lift delete, split, trim, reorder, copy/paste, duplicate, track mute/hide/lock/solo.
- **Picture**: crop, fit, position, scale, rotation and flip with keyframes, speed and reverse,
  freeze frame, 18 transitions, 15 looks, colour controls, green screen, masks, blend modes,
  borders and shadows, motion and effects, shapes that blur, pixelate or highlight.
- **Text**: titles placed and typed directly on the picture, styles and animations, emoji
  stickers, captions made from speech (offline) or imported from SRT/VTT, SRT export.
- **Sound**: volume, fades and volume keyframes, detach, ducking under speech, noise reduction,
  voice enhancement, voice effects, built-in sounds, voice-over recording, silence removal.
- **Workflow**: undo/redo that survives a reload, autosave, several projects in landscape,
  vertical and square formats, command search (⌘K), shortcut sheet (?), chapter list from
  markers, export queue with progress, cancel and download.

## How it works

| Part | Choice | Why |
| --- | --- | --- |
| Language | TypeScript everywhere; Node runs the server source directly | one set of types and one engine for both sides |
| Picture | one WebGL 2 compositor (`shared/`), in the browser and in Node through headless-gl | preview and export cannot drift apart |
| Text | glyph outlines read from bundled fonts | same line breaks and positions on both sides |
| Sound | one mixer (`shared/audio.ts`) | the export is mixed by the code that plays the preview |
| Preview video | H.264 proxies made by the server, decoded with WebCodecs | exact frames and quick seeking with any source format |
| Database | SQLite (built into Node) in WAL mode | no extra service; survives a sudden stop |
| Interface | React, zustand, immer, Vite | |
| Speech to text | Whisper base, run locally | no service or key |

ffmpeg only decodes and encodes; it does not draw anything you see. Source frames are placed on
one fixed frame grid per file, so the proxy and the export pick the same frame at the same time.

Uploads and renders are written to temporary files and moved into place when complete. Media
processing and exports interrupted by a stop are picked up again at the next start.

Fields beyond SPEC.md (overlays, shapes, captions, effects and so on) are optional. A project
with only the specified fields behaves exactly as described there.

## Tests

```sh
npm run typecheck
npm test        # API, export accuracy, recovery after SIGKILL, timeline rules, browser
```

The tests make their own media, start their own servers on free ports and write only to `.tmp/`.
The browser tests use an installed Chrome (or `BROWSER_PATH`) and are skipped without one.

## Limits worth knowing

- No accounts or access control. The server listens on all interfaces, so anyone who can reach
  the port can see and change everything. Run it on a trusted network.
- Two people editing the same project at once do not merge: the second save is kept as a copy.
- Built for desktop browsers. Developed and tested on macOS with Chrome.
- HDR footage is converted to standard range, and frame rates above 60 fps are reduced to 60.
- Very long or very large files take a while before they play smoothly, while the proxy is made.
- Emoji and scripts the bundled fonts lack (Chinese, Japanese, Arabic, Hebrew and others) use
  the system's fonts. A server without them shows missing characters in the export, and the
  letter edges can differ very slightly from the preview. Mixed right-to-left and left-to-right
  lines are ordered by a simplified rule.
- Automatic captions use a small model: good for clear speech, weaker with noise or music.
  Choose the spoken language before generating.
- Voice-over recording was tested with a simulated microphone, not a real one.
