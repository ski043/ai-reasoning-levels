# Reelsmith

A video editor that runs in the browser, with the server behind it. Import footage, cut it on a
multi-track timeline, add titles, music and captions, and export an MP4 that the server renders.

```sh
./setup.sh     # install, download the speech model (about 140 MB), build
./start.sh     # http://localhost:3000
```

Needs Node 23.6 or newer (with npm), and `ffmpeg` and `ffprobe` on the `PATH`. After setup it runs
without an internet connection.

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | port to listen on | `3000` |
| `DATA_DIR` | folder for media, projects and exports | `./data` |
| `HOST` | `0.0.0.0` also serves the local network | this computer only |
| `ALLOWED_HOSTS` | extra host names the editor may be opened by, comma separated | |

There are no user accounts: whoever can reach the server shares its media and projects.

## What it does

- **Timeline**: thumbnails and waveforms; move, trim, split, ripple, roll and slip; overlay (B-roll)
  and audio tracks; snapping, magnetic main track, markers, in and out range, keyboard shortcuts
  for all of it (press `?`), command palette (`Cmd+K`), undo and redo.
- **Picture**: fit, fill, crop, rotate, keyframes, picture in picture, punch-in, colour controls,
  12 looks, effects, chroma key, masks, borders, shadows, blend modes, 17 transitions.
- **Text**: titles edited directly on the picture, 31 styles, 18 bundled fonts plus your own,
  shapes, watermark.
- **Sound**: volume, fades, noise reduction, voice enhancement, EQ, ducking music under speech,
  loudness match to -14 LUFS, sync a separate microphone by sound, extra sound tracks of a file,
  built-in effects and music.
- **Captions**: offline speech to text, caption styles, SRT import and export, editing the video by
  editing the transcript, removing pauses and filler words.
- **Recording**: camera, screen and voice-over.
- **Safety**: saves by itself, survives reload and crashes, keeps a version history, keeps deleted
  projects for 30 days, and handles two people editing the same project.
- **Export**: MP4 (H.264 + AAC) with progress, the whole video or a marked range, a vertical copy
  for Shorts. Exports continue after a server restart.

## Technology, and why

- **Node, running TypeScript directly**, with `node:http` and `node:sqlite`. No server framework
  and no separate database to install, and types are shared with the browser.
- **SQLite in WAL mode with full sync**, plus files written and synced before they are marked
  ready, so a killed server loses nothing.
- **ffmpeg** for reading and writing files. All frame-by-frame compositing is our own, because it
  has to match the browser exactly.
- **React, zustand and Vite** for the interface; **WebCodecs, WebGL2 and Web Audio** for a
  frame-accurate preview with sound.
- **Whisper (base)** through `@huggingface/transformers` for captions, so no API key is needed.

### Why the export matches the preview

Both use the same code for everything that decides what you see and hear: `shared/plan.ts` says
what is on screen at each instant, `shared/raster.ts` draws all text, `shared/color.ts` grades,
`shared/audio/` mixes, and both read source frames through the same conversion
(`server/media/conform.ts`). Only the last step differs: WebGL2 in the browser, a multi-threaded
compositor on the server. [ARCHITECTURE.md](ARCHITECTURE.md) has the details.

## Your data

Everything is in `DATA_DIR`. To back it up, stop the server and copy the folder.

## Tests

```sh
npm test            # unit and API tests
npm run test:e2e    # builds, then drives the editor in Google Chrome
```

## Known limits

- Built for and tested in desktop Chrome only.
- Recording was tested with simulated camera, microphone and screen, not real hardware. Sound
  results were checked by measurement, not by ear.
- Automatic captions use a small offline model. It mishears names and unusual words, and in fast
  speech its word times are rough, so a cut made from the transcript can clip a neighbouring word.
- The preview works on copies at most 1280 px wide, so heavily zoomed footage looks softer there
  than in the export.
- A project with an odd width or height exports as H.264 4:4:4, which QuickTime cannot play.
- Each clip has one speed (no speed ramps). There is no reverse and no stabilisation.
- The built-in music is three short synthesised loops.
- Loudness match is one measured gain: measure again after changing the sound.
- 4K exports are memory hungry (about 13 GB at the peak on a 64 GB machine; smaller machines render
  less in parallel, which was calculated but not tried).
- Text in scripts the bundled fonts lack uses macOS system fonts.
