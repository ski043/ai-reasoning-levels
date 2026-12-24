# Cutroom

A video editor in the browser, with its own server. The API is described in `SPEC.md`.

```sh
./setup.sh          # installs into this folder and builds
./start.sh          # http://localhost:3000   (PORT and DATA_DIR change this)
```

Needs Node.js 24 or newer, `ffmpeg` and `ffprobe` on the PATH, and Chrome, Edge or Safari.

## Layout

| Folder | What is in it |
| --- | --- |
| `shared/` | Drawing and sound mixing, used by both the preview and the export |
| `server/` | API, media preparation, export workers, SQLite |
| `web/` | The editor (Preact, TypeScript) |
| `tests/` | API tests and browser tests |

## Tests

```sh
npm run typecheck
npm test            # API: starts its own server on a free port

# browser tests: need a running server, Google Chrome and a folder of sample media
BASE=http://localhost:3000 MEDIA=/path/to/media node tests/ui.e2e.mjs
BASE=http://localhost:3000 MEDIA=/path/to/media node tests/features.e2e.mjs
BASE=http://localhost:3000 node tests/tabs.e2e.mjs
```

## Known limits

- The preview uses WebCodecs, which browsers only offer on `localhost` or over HTTPS.
- There are no accounts: everyone who can reach the server sees all media and projects.
- Captions are typed, pasted as a script or imported as SRT; speech is not transcribed.
- A clip that was just imported can be edited once the server has finished preparing it.
