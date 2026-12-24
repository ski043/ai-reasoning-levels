# Offcut

A video editor that runs in the browser, with the server that stores media and projects and makes the finished MP4.

```
./setup.sh                 # install packages into this folder and build the editor (needs the internet once)
./start.sh                 # start it, http://localhost:3000
PORT=8080 DATA_DIR=/videos ./start.sh
```

Needs Node.js 24 or newer, and `ffmpeg` and `ffprobe` on the PATH. Runs offline after the setup. The editor is made for a current desktop Chrome or Edge.

## How it is built

| Folder | What is in it |
| --- | --- |
| `shared/` | Code that the browser and the server both run: the project format and its checks, the picture (`scene.ts`, `text.ts`, `color.ts`) and the sound mix (`mixer.ts`). This is why the export looks and sounds like the preview. |
| `server/` | HTTP API (`main.ts`), SQLite (`db.ts`), import and preview copies (`media.ts`), export queue (`exports.ts`) and the process that draws one piece of an export (`render-worker.ts`). No server framework. |
| `web/` | The editor: React, WebGL for colours, WebCodecs for exact frames, Web Audio for sound. |
| `tests/` | API, export, recovery and browser tests. |

- **Media** is written to a temporary file, checked with ffprobe, synced to disk and only then listed. A smaller copy for smooth playback, thumbnails and the sound curve are made in the background and made again if the server was stopped.
- **Projects** have a version number. Saving an old version is refused with 409, so nobody overwrites the work of somebody else. Older versions are kept. The browser keeps unsaved changes too, so a reload or a server that is down loses nothing.
- **Exports** work on a snapshot of the project. They are made in pieces by separate processes. After a crash the finished pieces are used again.

The project format is the one in `SPEC.md`. Everything beyond it (effects, tracks, captions and so on) is stored in extra optional fields, see `shared/model.ts`.

## Tests

`npm test` makes its own media with ffmpeg and starts its own servers on free ports. The browser test needs Google Chrome (or `CHROME=/path/to/chrome`).
