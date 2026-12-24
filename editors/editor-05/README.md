# Kerf

A video editor that runs in the browser, and the server behind it.

```sh
./setup.sh    # once: installs and builds everything inside this folder
./start.sh    # http://localhost:3000
```

It needs Node.js 22.13 or newer, `ffmpeg` and `ffprobe`. `PORT` and `DATA_DIR` choose another port and another data folder.
The finished app needs no internet, no account and no other service.
`setup.sh` also fetches a model for captions from speech (190 MB). If that fails, everything else works, and running `setup.sh` again later adds it.

## What it can do

- **Timeline**: a main track that closes gaps and makes room by itself, and free tracks above and below it. Move, trim, split, join, roll, slip, slide, speed changes and speed ramps, freeze frames, reverse, snapping, linked clips, groups and locked tracks. It shows pictures and sound waves at every zoom. Markers and chapters stay on their picture when something before it is cut out, and marks on the beat stay on the music. The file of a clip can be replaced by another one, and everything done to the clip stays.
- **Script**: the server listens to the video and writes down what is said. Deleting words in the text cuts them out of the video. “Um”s, repeated words and long pauses go with one click. The jump cuts this leaves can be softened by going a little closer in every second part.
- **Several cameras**: select the recordings of one moment and choose “Edit as one scene with several cameras”. They are brought in step by their sound. All cameras play side by side under the preview, and a click or a number key cuts to one of them, also while playing. The sound comes from the recording you choose, for example a separate microphone.
- **Picture**: place, crop and turn directly on the preview, zoom in on a detail for a moment (`Z`), keyframes with curves for almost every value, masks, green screen, blend modes, colour with wheels, curves and LUT files, 37 effects, 36 transitions, 30 looks, picture in picture. Shaky shots can be stabilised. HDR videos from phones are converted to normal colours.
- **Following**: draw a box around a face, a car or a number plate, and the server finds it in all other pictures of the shot. Titles, shapes and areas go along with it, it can be hidden behind large squares, or the picture can stay on it, for example to make an upright video out of a wide one.
- **Text**: titles that are edited on the picture, designs, animations, word-by-word captions, SRT and VTT import and export.
- **Sound**: volume lines, fades, equaliser, compressor, noise reduction, voice and music that make room for each other, loudness, recording of voice, camera and screen. 24 pieces of music and 78 effects are built in. Music can be made exactly as long as the video, cut on its beats.
- **Other formats**: change a video from wide to upright or square, and clips, titles and captions are arranged again to fit. Guides show what the apps for short videos cover.
- **Own styles**: designs, looks and caption styles can be saved and used in every project.
- **Safety**: saves by itself, keeps every change in the browser until the server has it, keeps earlier versions, merges the changes of two open windows, unlimited undo.
- **Export**: MP4 in all usual sizes with chapters, also ProRes, GIF or only the sound, for the whole video or a part of it. The queue goes on after a restart.

Press `?` in the editor to see all shortcuts, or `⌘K` / `Ctrl+K` to find any command, also by the names other programs use for it.

## How it is built

One idea carries the design: **the preview and the export run the same code.**

| | Preview (browser) | Export (server) |
|---|---|---|
| Timeline, keyframes, layout | `shared/timeline`, `shared/render` | the same |
| Picture | shaders in `shared/render/shaders`, run as WebGL2 in a worker | the same shaders, run as WebGPU (Dawn) |
| Text and shapes | CanvasKit (Skia) with the fonts in `assets/fonts` | the same |
| Sound | mixer in `shared/audio` | the same |
| Files | small pieces prepared by the server, decoded with WebCodecs | the originals, decoded with ffmpeg |

- **Server**: Node.js with its own `http` and `sqlite` modules, so there is no database to install. Files are written to a temporary name, flushed to the disk and then renamed. Every change of a project is a transaction. ffmpeg, the picture renderer and the speech model run in processes of their own, so a broken file can stop a job but never the server.
- **Exports** render several parts of the video at the same time and join them without encoding again. Finished parts are kept, so after a stop the export continues where it was.
- **Editor**: React for panels, plain canvas and DOM for the timeline. Every edit is a function from one project to the next one (`web/src/edit`), which makes undo, merging and tests simple.
- **Preview pieces**: the beginning of a video is prepared as soon as it was imported, everything else when it is needed. A piece is sent while it is still being made, so playing starts before it is finished.
- **Jumping**: a place the server has not prepared yet is shown at once with a small picture from the filmstrip, then with that one exact picture, and then the piece around it is prepared. Work for places the playhead has left is stopped. When the playhead rests, the picture is fetched once more in the full size of the file, so it is as sharp as the export. On a Mac the graphics chip decodes videos from Full HD up. If it has trouble with a file, the processor decodes it instead.
- **Stabiliser**: the server measures how the camera moved, once for each file and in parts of a few seconds. The shared renderer turns this into a correction, so the preview needs no copy of the video.
- **Following**: a filter that learns what the marked thing looks like, together with single points that are followed from picture to picture. The way of a thing belongs to its file, so everything still fits after the clip was cut, moved, made faster or stabilised ([shared/render/follow.ts](shared/render/follow.ts)).
- **Cameras**: the parts of a scene are ordinary clips that also know the other recordings of the same moment and how far these are shifted ([shared/timeline/takes.ts](shared/timeline/takes.ts)). Changing the camera only changes the file of a clip, so all tools work on scenes as well.
- **Speech**: whisper.cpp with the small multilingual model, on the graphics chip if there is one.

```
shared/    model, timeline, renderer, text and sound mixer, used by both sides
server/    API, media, exports, speech
web/       the editor
assets/    fonts and sounds (all free to use), speech model
scripts/   build and the program that composed the built-in music
tests/     unit, API, browser and picture tests
```

## API

The API is the one in [SPEC.md](SPEC.md). Projects may contain more fields than it names: everything the editor adds is optional, checked, stored and given back unchanged ([shared/model/types.ts](shared/model/types.ts)). The editor also uses some more addresses, for example for thumbnails, waves, preview pieces and saved styles ([server/api.ts](server/api.ts)).

## Tests

```sh
npm test              # everything, a few minutes
npm run test:unit     # or test:api, test:e2e, test:render
npm run check         # types
```

The first run makes its test files with ffmpeg. The browser tests use the installed Chrome, or with `BROWSER=firefox` or `BROWSER=webkit` a browser installed by Playwright. `test:render` draws 207 scenes in the browser and on the server and compares every pixel, and most of them once more from close up.

## Good to know

- The export needs a graphics device on the server (Metal, Vulkan or Direct3D 12). There is no fallback to the processor.
- Over plain `http` from another computer, browsers switch off some features (WebCodecs, microphone, clipboard). The editor then shows a simpler preview and keeps its own clipboard. With `https` or on `localhost` everything is there.
- There are no accounts. Everybody who can open the page sees the same projects, media and saved styles.
- `DATA_DIR/cache` can be deleted at any time. It is made again when it is needed.
