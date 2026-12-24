# Offcut

A video editor for the browser, with the server that stores the files and renders the finished video.

    ./setup.sh        # once, needs internet
    ./start.sh        # http://localhost:3000

`PORT` and `DATA_DIR` (default `./data`) can be set. Needs Node.js 24 or newer (written with 26), `ffmpeg` and `ffprobe`.

| Folder    | What it holds |
|-----------|---------------|
| `shared/` | The picture, sound and timing engine. The preview and the export both run this code, which is why they match. |
| `server/` | HTTP API (`SPEC.md`), SQLite database, file import, export workers. |
| `web/`    | The editor (React). |
| `test/`   | `npm test` starts servers of its own on free ports and checks exported videos frame by frame. |

Everything lives in `DATA_DIR`: `offcut.db` for projects and exports, `media/` for the original files, `derived/` for light copies that can be made again, `exports/` for finished videos.
