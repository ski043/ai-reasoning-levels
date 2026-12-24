# Cutline

A video editor that runs in a desktop browser, with its own server. The API and
the way it starts are defined in [SPEC.md](SPEC.md).

## Run

```sh
./setup.sh                              # needs Node 24+, ffmpeg and ffprobe; uses the internet
PORT=3000 DATA_DIR=./data ./start.sh    # then open http://localhost:3000
```

Setup also downloads the speech model (about 210 MB) used for automatic
captions. Without it everything else still works.

## What it does

- **Timeline:** magnetic main track, any number of overlay and audio tracks,
  thumbnails and waveforms, drag, trim, split, snapping, markers, multi-select.
- **Sound:** volume, fades, pan, ducking under speech, normalize, detach,
  voiceover recording, silence removal.
- **Picture:** 13 transitions, colour looks and manual grading, green screen,
  crop, position/scale/rotation with keyframes, speed changes, freeze frame,
  picture in picture, shapes, blur and pixelate areas, screen and camera recording.
- **Text:** animated titles typed directly on the picture, automatic captions,
  SRT import and export, cutting the video by deleting words from the transcript.
- **Safety:** every change can be undone (also after a reload), saves itself,
  and exports continue after the server restarts.

Press `?` in the editor for the keyboard shortcuts.

## Layout

| Folder    | Contents |
|-----------|----------|
| `shared/` | The engine used by **both** preview and export: compositing, text, colour, audio mixing, validation |
| `web/`    | The editor (Preact, built with Vite) |
| `server/` | HTTP API, SQLite database, media processing, export and transcription workers |
| `tests/`  | `npm test`: API tests (they start their own server) and editing logic |

Preview and export match because they run the same drawing and mixing code.
The browser draws small preview copies of the videos; the export draws the
original files.

## Known limits

- Exported frames differ very slightly from the preview (the MP4 stores colour
  at half resolution, and text is anti-aliased a little differently).
- Transparency inside video files is not kept. Transparent images work.
- There is no sign-in: everyone who can reach the server shares all media and projects.
- Automatic captions need the spoken language to be chosen, and like all speech
  recognition they make mistakes.
- Tested with desktop Chrome on macOS.
