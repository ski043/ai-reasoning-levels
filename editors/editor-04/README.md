# Kerf

A video editor that runs in the browser, and the server behind it. Import footage, cut it on a
timeline, add titles, captions, music, colour and effects, and let the server make the MP4.
Everything runs on your own computer, without an account and without the internet.

    ./setup.sh     installs and builds everything inside this folder (once, needs the internet)
    ./start.sh     starts Kerf on http://localhost:3000

`PORT` sets another port, `DATA_DIR` another folder for media, projects and exports (`./data`).
You need Node.js 22.18 or newer, and `ffmpeg` and `ffprobe`. Use a current Chrome, Edge or
another Chromium browser; that is where the editor is tested.

## How it is made

| Folder | What is in it |
|---|---|
| `shared/` | The renderer. It draws one frame of a project and mixes its sound. The browser and the server run the same code, so the export looks and sounds like the preview. |
| `server/` | The API of [SPEC.md](SPEC.md) on `node:http`, the database (`node:sqlite`), preview files, and exports. |
| `web/` | The editor: React for the interface, WebCodecs, WebGL and Web Audio for the preview. |
| `kernel/` | Pixel work for colour, keying and blur, compiled to WebAssembly. |
| `assets/fonts/` | The fonts for titles, with their licences. |
| `tests/` | See below. |

**Export.** A video is made in pieces of four seconds by several worker processes and joined at
the end without encoding again. Finished pieces stay on the disk. If the server stops, the next
start goes on with the missing pieces. The project is copied into the export when it starts, and
its files are kept until it is done, whatever is changed or deleted in the meantime.

**Preview.** The server cuts imported videos into short H.264 pieces that every browser can jump
into, on demand and in the background. The export never uses these pieces, but the full quality of
the original file. Camcorder, DVD and AVI files cannot be searched exactly, so their pictures and
sound are also kept, unchanged, in a container that can be. Interlaced footage is deinterlaced.

**Saving.** Every change is saved after a moment, and is kept in the browser until the server has
it. If two windows change the same project, the editor asks which version to keep. Older versions
stay in the history of the project.

## More than the shared API

The base project of SPEC.md works exactly as described. The editor adds fields: `overlays`,
`shapes`, `effects`, `captions` and `markers` next to `clips`, `audio` and `titles`, and on every
item things like `speed`, `reverse`, `transition`, `keys` (keyframes), `crop`, `mask`, `chroma`,
`grade`, `look`, `fx`, `gain`, `pan` and `duck`. They are all described in `shared/types.ts` and
checked in `shared/validate.ts`. Fields the server does not know, or cannot use, are saved and
returned as well; the picture and the sound are then made without them.

## Tests

    npm test                                     everything
    node --test tests/export.test.ts             one part
    SHOTS=/some/folder node --test tests/ui.test.ts      with pictures of the editor

The tests make their own files, start their own servers on free ports and use their own data
folders. `preview.test.ts` compares the picture in the browser with the export. The tests in the
browser need a Chromium; `BROWSER_PATH` names one if it is not found by itself.
