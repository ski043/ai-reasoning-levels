# Rushes

A complete video editor that runs in the browser, with its own server. Bring in what you filmed, cut it on a timeline with as many tracks as you like, add titles, captions, music and effects, and export a video that is ready for YouTube. Nothing leaves your computer, and every change is saved by itself.

## Start

Needs Node 22.13 or newer and `ffmpeg` and `ffprobe` on the `PATH`.

```
./setup.sh                              installs the packages and builds everything (needs the internet)
HOST=127.0.0.1 ./start.sh               starts the app: http://localhost:3000
```

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | where the app listens | `3000` |
| `DATA_DIR` | folder for projects, media and exports, made if it is missing | `./data` |
| `HOST` | listen only on this address | all addresses |
| `ALLOWED_HOSTS` | more names under which the app may be opened, separated by commas, such as the name of your own proxy | `localhost`, IP addresses, the name of the computer, names of private networks (`*.local`, `*.lan`, `*.internal` …), names without a dot |
| `VIDEO_ENCODER` | `x264` writes every video with the encoder x264, also on a Mac, whose own encoder is faster | the encoder of the Mac where there is one and it can do the size, otherwise x264 |

**There is no login.** Without `HOST`, everyone in the same network can open the editor, see all projects and files, and change or delete them. `HOST=127.0.0.1` keeps it to your own computer. Never make the port reachable from the internet.

`/` opens the project you worked on last in this browser. A browser that has not worked on any starts with an empty project, which offers the others. `/?project={id}` opens a certain project, `/?projects` the list.

## What it can do

- **Cut**: a main track that closes up by itself, any number of tracks above and below, split, trim, roll, slip, slide, in and out points, markers and chapters, speed and speed curves, reverse, freeze frames.
- **Picture**: colour, curves, looks and your own LUTs, effects, green screen, masks, blend modes, adjustment layers, blurring of faces and number plates, animation of nearly every value, transitions.
- **Text**: titles with ready styles and animations, shapes, stickers, captions written from speech or read from SRT and VTT files.
- **Sound**: volume lines, fades, ducking of music under speech, equaliser, compressor, noise reduction, sound effects, loudness at the level YouTube plays.
- **Record**: your voice, the camera and the screen, right into the project.
- **Speech**: search what is said, and cut the video by deleting words from its text.
- **Export**: MP4, MP3, WAV and GIF, the whole video or a part, with captions and chapters for the description. Exports run on the server, so you can go on editing or close the window.
- **Safe work**: autosave, undo and a version history. Deleted projects and files can be brought back for 24 hours, below the list of projects and in "Storage". Without a connection you go on working, and it is saved later.

**Moving and backing up.** "Save project as a file" in the menu writes one `.rushes` file with the project and all its media, and "Open project file" reads it on any computer with Rushes. To back up everything, stop the server and copy the folder of `DATA_DIR`. If the database in it (`rushes.db`) ever gets lost, the next start moves all recordings and finished videos to `found/` in that folder and deletes nothing.

**Room on the disk.** "Storage" in the menu shows what media, previews, exports and deleted files take, and removes what you do not need any more.

## Shortcuts

`?` shows all of them on a keyboard, and `Cmd+K` or `Ctrl+K` finds any command, effect or setting by its name. These are enough to begin with:

| Key | | Key | |
|---|---|---|---|
| `Space` | play or pause | `J` `K` `L` | play backwards, pause, play faster |
| `S` | split at the playhead | `Q` `W` | trim the start or end to the playhead |
| `I` `O` | set in and out point | `Delete` | delete and close up |
| `T` | add a title | `M` | add a marker |
| `Cmd/Ctrl+Z` | undo | `Cmd/Ctrl+E` | export |
| `F6` `Shift+F6` | next or previous part of the editor | `F8` | go to the messages |

"Keyboard shortcuts" in the menu can change every key, and has ready sets for people who come from Final Cut Pro, Premiere Pro or CapCut. The choice is kept in this browser.

## Speech recognition

Speech becomes text on your own computer. `setup.sh` fetches what this needs (Whisper base, 80 MB). If that did not work, everything else still does, and this gets it later, without a restart:

```
node scripts/get-speech-model.mjs          Whisper base
node scripts/get-speech-model.mjs small    Whisper small, 250 MB: fewer mistakes, above all in languages other than English, but slower
```

## Limits

- It is tested in Google Chrome and made for browsers based on Chromium.
- A file can be as large as the room on the disk allows.
- Preview pictures have at most 720 lines, whatever the size of the project. The export always uses the original files.
- From another computer over plain `http`, browsers do not allow recording, and previews have only 480 lines. `localhost` or `https` through a proxy of your own has neither limit.
- HDR footage is shown and exported in standard dynamic range.
- Speech recognition makes mistakes, mostly with names, strong accents and filler words such as a German "ähm". Read captions before you export them.
- Several people can have the same project open. Changes to different things are put together; when two people change the same thing at the same moment, the editor asks. It shows how many others are there, but not what they are doing.

## How it is built

- `src/shared` project format, timing, compositor and sound mixer. Preview and export run this same code, so what you see is what you get.
- `src/server` HTTP API, SQLite, `ffmpeg` for reading and writing video, and the export renderer.
- `src/client` the editor: React, zustand and CSS modules, built with Vite.

`SPEC.md` holds the public API, `docs/ARCHITECTURE.md` the rules between the parts.

```
npm run build                                   builds into dist/
npm run typecheck
npm test                                        everything; needs Google Chrome
npx vitest run test/app.test.ts                 one file

PORT=4600 node dist/server/index.js             the server,
API_PORT=4600 npx vite --port 4700              and the editor from its source next to it
node test/seed.mjs http://localhost:4600        makes a busy example project
```

The tests start their own servers with their own data in `.tmp/`. They never touch `./data`.
