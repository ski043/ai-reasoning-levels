# Rushes: how it is built

Rushes is a video editor in the browser with its own server. `SPEC.md` fixes the start scripts and the API; this file fixes everything between the modules. Read both before changing code.

## The one idea

**Preview and export run the same code.** The picture is drawn by one compositor (`src/shared/render`) on a Canvas 2D context: Chrome's canvas in the browser, Skia (`@napi-rs/canvas`, the same engine) on the server. The sound is mixed by one mixer (`src/shared/audio`), in a Web Worker in the browser and in Node on the server. Timing comes from one file (`src/shared/timing.ts`). A feature that exists in the shared code works in both places; never implement a look or a sound twice.

```
src/shared/            pure TypeScript, no DOM/Node APIs
  types.ts             project format (base = SPEC.md, rest optional extensions)
  timing.ts            frames, fades, keyframes, sceneAt(), voicesOf()
  speed.ts             how items play their file: one speed or a curve, length, place in the file and back (use it through timing.ts)
  validate.ts          what the API accepts
  render/              compositor, titles, shapes, transitions, effects, colour, catalogues, fonts
  audio/               mixer, DSP, analysis, sound effects synthesis
src/server/            Node 26, node:http, node:sqlite, ffmpeg child processes
  ffmpeg.ts            probing and decoding to normalised frames
  export/              export queue, render workers, audio worker, single frames
src/client/            React 19, zustand, CSS modules, Vite
  state/  edit/        store, history, autosave, uploads, pure edit operations, command registry
  engine/              player: segment loading, WebCodecs, audio, clock
  ui/  styles/         design system
  app/ library/ viewer/ inspector/ timeline/
```

Units: seconds in the project format, fractions of the picture for positions and sizes, degrees clockwise. Anything visible is laid out in project pixels (`project.width x project.height`) and scaled as a whole to the canvas, so a small preview and a 4K export have the same layout.

## Timing rules (implemented in timing.ts, do not re-derive)

- Output frame `n` shows time `n / fps`. Item edges are rounded to the nearest frame, so neighbours never leave a gap or share a frame. An item shorter than a frame still gets the frame its middle lies in.
- `projectFrames()` is the length of the video for everyone: player, picture and sound of the export. The last frame always shows the item that ends there; an upper item that ends less than a frame after the one below adds none, so a video never ends on a black frame.
- **Frame identity.** Each video has a normalised constant rate `media.fps`; normalised frame `k = sourceFrameIndex(sourceTime, media.fps)`. `ffmpeg.ts/decodeArgs` returns exactly that frame from any start point. Previews use `previewFps` (at most 60).
- Sound uses exact seconds, not frames.
- **Speed.** Nothing but `speed.ts` (and the mixer in `audio/source.ts`, which counts in samples) multiplies or divides by `speed`: `itemLength()` is the length, `sourceAt()` the place in the file at a moment of the item, `localOf()` its inverse, `averageSpeed()` what a curve comes to as a whole. `speedCurve` is a list of points `{ at, v }`: at the share `at` of the used part, in the direction it plays, the item runs at `v * speed`. Between two points the speed changes evenly in time (steady acceleration), so a leg of `d` file seconds from speed `p` to `q` takes `2d / (p + q)`, and `v²` is a straight line over the file. Everything has a closed form, and `partOf()` cuts a curve into two with the same motion. Outside the item the speed of its edge goes on. An item without a curve takes the short way with exactly the numbers it always had.
- **Smooth slow motion** (`slowMotion: 'blend'`): where an item runs forwards and so slowly that pictures of the file would be repeated, the next picture is mixed over the one that is due (`FrameRequest.mix`). `frameRequests()` asks for both, so the preview and the export load and mix the same two.
- A transition is stored on the later clip, centred on the cut, half on each side. The earlier clip plays on past its `out`, the later one starts before its `in`; beyond the file the edge frame is held. The timeline length does not change. `fadeIn`/`fadeOut` on an edge with a transition are ignored.
- Fades are linear. A picture fade multiplies the opacity of the item (main track over black = from/to black).

## Server

One Node process owns SQLite and all files. `render-worker`, `audio-worker` and `speech-worker` are child processes, so a crash in native code cannot take the server down; they exit when the IPC channel closes.

`DATA_DIR`:
```
rushes.db                      SQLite, WAL, synchronous=FULL
tmp/                           uploads in progress, emptied at start
tables/                        generated HDR tables
media/<id>/original.<ext>      exactly the uploaded bytes
media/<id>/image.png|jpg       images only: upright, 8 bit sRGB, longest side <= 4096
media/<id>/frames.png          animated WebP only: the same as animated PNG, which ffmpeg can read
media/<id>/audio.pcm           s16le, 48 kHz, stereo, sample 0 = start of file
media/<id>/peaks.bin           waveform, see below
media/<id>/poster.jpg          320 px wide
media/<id>/h264/<n>.bin        preview segments (also mjpeg/<n>.bin)
media/<id>/strips/<n>.jpg      filmstrips
exports/<id>/                  finished chunks while it runs, then only the final file
parts/<projectId>/<key>.mp4    chunks kept to make the next export of that project faster, see "Export"
found/                         only if there were files the database did not know, see below
```
Files are written under a temporary name, fsynced, then renamed; a row is only inserted once its file is in place. So a killed server leaves nothing half-done that anything refers to.

**Files the database does not know** (`found.ts`). A lost database, or a backup without `rushes.db-wal`, must not cost anybody their recordings. So at the start everything in `media/` and `exports/` without a row moves to `found/`, and the log says so in one line. If the database is empty, all of it stays in `found/media` and `found/exports` until somebody deletes it. Otherwise it goes to `found/until-<date>/` and is deleted after that day, 30 days later; at once goes only what is empty, or what has a name this server gives and nothing in it but the previews or pieces the server makes itself. In doubt nothing is deleted: folders with other names, single files and links all move to `found/`. Before that, each start looks the other way round: what lies in `found/` and has a row in the database goes back to its place (`bringKnownBack`), so whoever puts the right database back has everything again, and the log says how much. The editor does not show `found/`: without the database, whoever wants a file back uploads it from there.

**Room on the disk** (`storage.ts`). Nothing limits the size of an upload but the disk; it is streamed with constant memory. Whoever writes something large calls `ctx.storage.need(bytes)` before, and again now and then while writing: as far as necessary it deletes pieces of finished exports that only make the next export faster (`parts/`), then what is in the trash, oldest first. It adds up first what that would give; if it is not enough, nothing is deleted and it rejects with a 507. What goes from the trash is gone for good, so `need` is only for what is certain to be written. For a guess, such as how large the rest of an export gets, there is `prepareFor(bytes)`, which only takes pieces. 64 MB are never touched, so that the database can go on writing down what people do. A deleted file stays in the trash for 24 hours, and longer while a kept version of a project uses it, because somebody may go back to that version. Previews that lack room stay `pending` and go on by themselves once there is some.

**Frame rates.** `ffmpeg.ts` derives `media.fps` from the average rate of a file, except where the pictures follow each other faster than that while something moves (screen recordings, phones in the dark): then from the short gap that at least a tenth of the pictures have. Both are snapped to a common rate.

**Sound tracks.** If a file has several (`tracks.ts`), those that can be decoded are added up, like microphone and game from a screen recorder. Left out are tracks that another one already contains, which shows in how strongly the two follow each other: usually the first is the finished mix, or all are copies. Tracks in another language than the first, commentaries and dubs are left out too. Surround is mixed down like in browsers (centre and surround at 0.71), with a limiter for peaks above full level.

**Damaged sound.** A track counts as sound if its first 10 s decode without many errors, or else if at least a tenth of the whole track does, in stretches of 20 packets or more; random bytes never do that. Damage is silent, and what follows is in its place. ffmpeg's AAC decoder can stay silent, play noise or give up after a damaged packet, so when it complains about an AAC file, `makeSound` decodes it once more without the damaged packets (`skipDamage`). MP3 and AAC files without a container have no times in them: there what follows the damage moves up.

**Who may ask** (`hosts.ts`, `routes.ts`). There is no login. Two things keep the pages of other websites out: a request that changes something must come from this server's own address (`Origin`), and every request must name this server by a name that no website can have (`Host`), or a page could point its own name at this computer and read everything (DNS rebinding). Allowed are `localhost` and `*.localhost`, IP addresses, the name of the computer, the endings of private networks (`*.local`, `*.lan`, `*.internal` …), names without a dot, and the names in `ALLOWED_HOSTS` (separated by commas, `*` for all). Whoever puts a proxy with a name of its own in front of Rushes has to list that name there. Anything else gets a `403` that says so.

### API beyond SPEC.md

SPEC.md wins wherever it says something. Project responses contain exactly what was saved plus `id` and `version` (no extra fields). Media and export responses are `MediaItem` and `ExportJob` from types.ts (base fields plus extensions).

| Request | Returns |
|---|---|
| `POST /api/media?name=&project={id}` | `project` is optional: where it was imported, kept as `projectId` of the item, so the library can show a project's own files first |
| `GET /api/media/{id}` | the item |
| `PATCH /api/media/{id}` `{name}` | renamed item |
| `POST /api/media/{id}/restore` | brings back a deleted item, `404` when gone. It is kept for 24 h, and longer while a version of a project uses it, unless the disk is short of room |
| `POST /api/media/{id}/still?t=1.5` | `201`, a new image item with that frame at full size ("freeze frame") |
| `GET /api/media/{id}/file` | the original, as in SPEC.md. `404` with `{error}` when it is missing on the disk though the item exists; the same for `still`, `image`, `poster`, previews and packages that need it |
| `GET /api/media/{id}/image` | upright display version of an image |
| `GET /api/media/{id}/poster` | small JPEG |
| `GET /api/media/{id}/audio` | raw `audio.pcm`, range requests. `409` while pending, `404` without sound |
| `GET /api/media/{id}/peaks` | binary: 100 buckets per second, 2 bytes each: peak 0..255, rms 0..255 (mono mix, linear amplitude) |
| `GET /api/media/{id}/preview/{h264|mjpeg}/{n}` | segment n, made on demand if missing |
| `GET /api/media/{id}/strips/{n}` | filmstrip n: 10 frames side by side, one per second, for seconds `10n .. 10n+9`, each `90 px` high and `round(90 * w/h / 2) * 2` wide, but at least 8 and at most 6550 (`stripFrameWidth`), because a JPEG cannot be wider than 65500 |
| `GET /api/projects/{id}/versions` | `{versions:[{version, savedAt, name, clips, duration}]}`, newest first (recent ones all, older ones thinned) |
| `GET /api/projects/{id}/versions/{v}` | that version of the project |
| `POST /api/projects/{id}/restore` | brings back a deleted project with its versions (kept 24 h, also over a restart) and with files deleted after it; `404` when gone. What uses a file that is gone for good is left out, as a new version. Only then the answer also has `leftOut: {items, files}`, which is no part of the project: how many clips, upper items and sounds are missing, and the names of their files as far as they are still known |
| `GET /api/projects/{id}/frame?t=1.5&h=720` | PNG of one finished frame, rendered by the export renderer. With `&v={present version}` browsers may keep it |
| `GET /api/overview` | `{projects:[{id,name,version,width,height,fps,duration,createdAt,updatedAt,posterMediaId,clipCount,blank}]}`, newest change first; `blank`: see "Blank projects" |
| `GET /api/exports?projectId=` | `{exports:[]}`, newest first |
| `POST /api/projects/{id}/exports` | may carry `ExportOptions`; an empty body means the defaults (MP4). `400` with the reason when a format does not suit, such as a GIF of more than 60 s |
| `GET /api/speech` | `SpeechInfo` (`src/shared/speech.ts`): whether speech can be turned into text here, and which languages |
| `POST /api/media/{id}/transcript` `{language?, again?}` | `202` with the `Transcript`, queued. The same one with `200` if it exists or is under way already for that language (`auto`, the default, suits any); `again: true` makes a finished one anew. `400` for a file without sound or an unknown language, `404`, `409` when there is no model |
| `POST /api/exports/{id}/remove` | `204`: takes an export that has ended out of the list and off the disk (`DELETE` only cancels, as SPEC.md says); `409` while it runs. Event `export-removed` ({id}) |
| `GET /api/exports/{id}/captions?format=srt` | the captions as they were in the exported project, `srt` or `vtt`, in the time of the finished file; `404` without any |
| `GET /api/deleted` | `DeletedThings`: `{projects: [{id, name, deletedAt}], media: [{id, name, type, size, deletedAt}]}`, what was deleted in the last 24 h and can come back with the `restore` addresses, the last one first. `deletedAt` is an ISO date |
| `GET /api/storage` | `StorageInfo`. `POST /api/storage/empty-trash`: deleted files go for good now, then the same answer. The server does this by itself when room is short and it helps |
| `POST /api/projects/{id}/presence` `{client}` | `{others: n}`: how many other editors have it open. `client` is any text that no other editor has. An editor repeats this every 20 s; whoever is silent for 90 s has left (`DELETE` with the same body: left now). Browsers wake hidden pages only once a minute, hence the long time. Event `presence` ({projectId, count}) with everybody counted, whenever somebody comes or leaves |
| `GET /api/projects/{id}/package` | one `.rushes` file with the project and the originals of its media, streamed: a tar with `project.json` (`{rushes: 1, project, media: [{id, name, entry}]}`) first. `POST /api/projects/package` with such a file as the body: `201` with the new project. Its files are checked like any upload; one that is here already with the same content is used again. `400` for anything else, and then nothing was added |
| `GET /api/transcripts` | `TranscriptNews[]`, the newest one of every file that has one |
| `GET /api/media/{id}/transcript` | the newest `Transcript` with its words, `404` if nobody asked for one |
| `DELETE /api/media/{id}/transcript` | `204`, stops and removes the newest one; `404` if there is none |
| `GET /api/events` | server-sent events: `media` (item), `media-removed` ({id}), `project` ({id, version}), `project-removed` ({id}), `export` (job), `export-removed` ({id}), `presence` ({projectId, count}), `transcript` (`TranscriptNews`), `transcript-removed` ({mediaId}, nothing is left of it) |
| `GET /fonts/{file}` | bundled fonts, cached for ever |

**Blank projects.** `Project.blank` (only ever `true`) marks a project that the editor made by itself, for somebody who opened `/`, and that nobody has touched. Whoever changes anything takes the mark away with the same step. It counts for the server only at version 1, without content and without files that were imported in it; whatever was saved again is a project like any other, whatever its mark says. Deleting a blank project removes it at once and for good, so it never shows up in `GET /api/deleted` and `restore` answers `404`. A day after it was made the server deletes it by itself, unless an editor has it open. A project without the mark never goes away by itself, however empty it is. A project that comes in a package has no mark.

**Transcripts.** While a finished transcript is made anew (`again`, or another language), `GET` shows the new one with its progress, and the finished one stays underneath: it goes when the new one is `done`, and comes back when the new one is stopped with `DELETE` or fails. In that last case it is `done` with the reason of the failure in `error`. Each change is told with a `transcript` event about the one that now counts. A file without speech is `done` with no words and, if nobody named a language, `language: null`. Transcripts go away and come back together with their media.

**Preview segments.** Segment `n` holds frames `[n*F, (n+1)*F)` at `previewFps`, with `F = segmentFrames(previewFps) = max(1, round(previewFps * 2))`. h264: Annex B, one access-unit delimiter (NAL type 9) before each frame, no B-frames, a keyframe every `gopFrames(previewFps) = max(1, round(previewFps / 2))` frames, High profile, yuv420p BT.709 limited, short side at most 720 (both sides even). mjpeg: JPEG files one after another, short side at most 480, for browsers without H.264 or WebCodecs. Media with `alpha`: twice as high, colour on top, alpha as grey below. The last segment is shorter. `src/shared/segments.ts` holds these formulas for both sides.

## Contracts between modules

### Compositor: `src/shared/render/index.ts`

```ts
type Ctx2D = CanvasRenderingContext2D;                    // or anything with the same methods
interface Surface { ctx: Ctx2D; image: CanvasImageSource; width: number; height: number }
interface Picture { image: CanvasImageSource; width: number; height: number }   // any resolution; always drawn as the whole media frame
interface PixelFx { split?: { dx, dy }; chroma?: ChromaKey; lut?: Lut; sharpen?: { amount, radius }; curve?: Curve }   // per-pixel work canvas cannot do; applied in this order
interface Lut { size: number; data: Uint8Array; key: string }                    // size^3 rgb triples, red fastest; key identifies content for caching
interface RenderEnv {
  media: MediaLookup;
  draft?: boolean;                                        // preview only, while something is dragged: colour tables with fewer steps
  picture(req: FrameRequest): Picture | null;             // synchronous; null = not there yet, draw nothing for it. With `mix` it goes over the one before
  surface(w: number, h: number): Surface;                 // cleared; pooled
  release(s: Surface): void;
  pixels(src: Picture, fx: PixelFx): Picture;             // WebGL2 in the browser, CPU on the server, same maths
}
renderFrame(ctx: Ctx2D, cp: CompiledProject, n: number, env: RenderEnv, size: { width: number; height: number }): void

// geometry for on-canvas editing, in project pixels
itemBox(cp, item: Clip | Overlay | Title, local: number, env): { cx, cy, w, h, rotation } | null
layoutTitle(title, project, ctx): TitleLayout             // lines, boxes, caret geometry

// catalogues that drive the UI: { id, name, category, params?: ParamDef[] }[]
TRANSITIONS EFFECTS LOOKS PICTURE_ANIMS TEXT_ANIMS SHAPES TITLE_PRESETS BLEND_MODES MASKS FONTS
interface ParamDef { key: string; label: string; type: 'number' | 'color' | 'choice'; min?; max?; step?; default; unit?; choices? }
// PICTURE_ANIMS also say: whole = a loop that runs once over the whole item, so its `duration` changes nothing; shapes = only does something for shapes ("Draw")
```
Rules both sides rely on:

- **Fonts.** All families of the catalogue and one symbol font (`SYMBOLS`: arrows, ticks, stars, geometric signs) are files in `assets/fonts` that both engines load. Scripts they do not cover come from the system; `systemFonts(text)` names the families by script, so that Chrome and Skia choose the same one. `scripts/fonts.mjs` and `scripts/symbol-font.mjs` make the files.
- **Text that does not fit.** A word wider than the text box makes the whole title smaller, down to half its size; only then is it cut. `TitleLayout.em` is the size that is really drawn. Captions with a marked or growing word have a little more room between the words.
- **Colour.** Adjustments, tone curves (`ColorAdjust.curves`, monotone through the points, first the one for all colours, then each colour), look and LUT become one table (`colorTable`), so every colour change costs the same in the preview and the export.
- **Chroma key.** The distance to the key colour is measured at the strength of the key, so any brightness of the screen can be picked. `ChromaKey.edge` moves the edge inwards and softens it, in a second step after the key.
- **Masks and borders.** A border follows the outline of the mask, also with a soft edge, which then fades from the outline inwards. `linear` has no outline and no border.
- **Loops on a picture that fills the frame** zoom in just as much as they move, so that no edge shows. "Spin" is the exception.
- After changing `wasm/build.mjs`, build `pixels-wasm.ts` anew and run `test/render-parity.test.ts`. Nobody has to raise a version for the export: its kept chunks are only used by the very same renderer (see "Export").
- **The same input gives the same picture everywhere.** Nothing may depend on the language of the browser or the system (no `toLocaleUpperCase()`, no `Intl` without a fixed language). Keyframes may come in any order from other programs; `evalKeyframes` puts them in order.
- **Caches** of the renderer live longer than one project or one export: whatever has a say in a kept value belongs to its key, such as the size a still picture was loaded at. `test/export-warm.test.ts` draws two states of a project one after the other in the same process and compares the second with a new process; add a case there with every new cache.
- **Imported tables** (`parseCube`): one-dimensional, three-dimensional, or a shaper followed by a three-dimensional table, each with its own input range. All become one table of at most 33 steps.
`src/server/export/canvas-env.ts` (`createNodeEnv`) and `src/client/engine/browser-env.ts` (`createBrowserEnv`) provide the environment. Both belong to the compositor's author because they must match pixel for pixel.

### Mixer: `src/shared/audio/index.ts`

```ts
const SAMPLE_RATE = 48000;
interface PcmReader { /** interleaved s16 stereo; samples outside the file are silence */ get(mediaId: string, start: number, count: number): Int16Array | null }   // null = not loaded
class Mixer {
  constructor(cp: CompiledProject, media: MediaLookup);
  update(cp: CompiledProject, media: MediaLookup): void;            // keeps DSP state of voices that still exist
  needs(from: number, count: number): { mediaId: string; start: number; count: number }[];   // sample ranges to load before render()
  render(from: number, count: number, pcm: PcmReader, left: Float32Array, right: Float32Array): void;   // consecutive calls are seamless; a jump pre-rolls
}
```
Along a speed curve a voice reads its file on a `Path` (`path.ts`), exact to the sample. Neighbours that go on in the same file, as after a split, share one path, so the cut cannot be heard. With the pitch kept the `Stretcher` follows the path, otherwise the `Resampler` does and the pitch moves with the speed.

Analysis (pure functions over PCM or peaks): silent ranges, beats, loudness gain, ducking keyframes, transcript timing. `SFX` catalogue and `synthSfx(id): { left, right }`.

### Speech: `src/shared/speech.ts`

`src/server/speech/**` turns the sound of a media file into words with times (Whisper, on this computer, in its own process). The model is fetched by `setup.sh` (`scripts/get-speech-model.mjs`, list with checksums in `src/server/speech/models.json`) and nothing is ever fetched later; without it everything else works and the editor hides what needs it. The way of the sound: a voice detector (Silero) finds where somebody speaks, windows of at most 28 seconds are cut in the pauses, Whisper writes each of them down, and what it looked at while writing gives the times, which are then moved to the edges of the voice. Music and noise never reach Whisper, because it invents text for them. Each finished window is a row in `transcript_parts`, so a killed server goes on behind it. Files are heard one at a time, with low priority; the process ends a minute after the last one. `src/client/speech/**` maps words onto the timeline (through `in`, `out`, speed and reverse of each item), makes captions from them, lets people cut the video by its text, and finds in the media panel what is said in the files. It first checks the words against the waveform (`settle.ts`), because Whisper likes to put a word next to a pause on its wrong side; a cut would then miss it. `Title.wordTimes` holds the start of each word of a caption, in seconds from the caption's start, for highlighting word by word.

### Export: `src/server/export`

`ExportManager` (`index.ts`) keeps the queue in the database, together with a copy of the project and the media as they were (`snapshot.ts`). What people want to know later (chapters, captions, the project's name; `about.ts`) is worked out then too and belongs to the job, so it still fits when the project has changed or is gone. The chapters inside the file and those of the list for the description are the same: both go through `withIntro` in `src/shared/chapters.ts`. A `Production` makes one file: chunks of the picture by the `Crew` (`render-worker` processes that all exports share) and the sound by an `audio-worker`, at the same time, then everything is joined without encoding again.

- **Killed at any moment**: a chunk, the sound and the final file only get their names once they are complete and on the disk. After a start every open job goes on with what is there. Progress never goes back.
- **Formats** (`formats.ts`): MP4, MP3 (about 190 kbit/s, more or less with `quality`), WAV (48 kHz, 16 bit) and GIF, which is made from the finished chunks in two passes, one for the colours. ffmpeg runs inside the folder of the export and only sees plain names, so any `DATA_DIR` works.
- **Loudness** (`level.ts`, `audio-worker.ts`): with `loudness` the mix is measured, raised or lowered by one amount, kept under -1 dB true peak by a limiter that looks ahead, and measured again. Silence stays silence, and nothing is raised by more than 30 dB.
- **Encoder**: MP4s use the encoder inside Macs (`hardware.ts`, about a tenth of the processor time of x264 and pictures as good at these settings) where it can do the size, otherwise x264. If it gives up in the middle, the export starts its picture again with x264. `VIDEO_ENCODER=x264` in the environment switches it off.
- **Edges of chunks** (`chunksOf` in `plan.ts`) lie where something begins or ends in the project, wherever that is possible, so that a change moves as few of them as possible.
- **Exporting again** (`fingerprint.ts`, `spare.ts`): the key of a chunk is a hash of all that its pictures come from: for each frame the scene with resolved values and the frames of the files, then size, rate, quality and encoder, and the renderer itself (hash of its bundle, canvas library, fonts, ffmpeg, system). `REVISION` in `fingerprint.ts` makes all earlier chunks useless at once, for faults that this hash cannot see. Finished chunks are kept as hard links under this key, at most 6 GB in all, the longest unused go first, and are the first thing to go when the disk is full. A field of the project that the fingerprint does not know counts as a change, which is slow but never wrong. `RESOLVED` and `ELSEWHERE` list the fields that may be left out, and `test/export-reuse.test.ts` changes every kind of thing and compares pictures; add new fields there.
- **A file that cannot be read** ends the export with its name and the place. Several workers may find broken places at once: what lies before is still made, and the first one in the video is reported.

### Player: `src/client/engine/player.ts`

The interface is in the file. It reads project and media from the store by itself. UI code never touches decoders.

- **Whole items** (`engine/whole.ts`). While paused, items that were just added, or whose place or look is being changed, are drawn without their entrance, exit and fades, so that nobody works on something invisible. Moving the playhead, playing, selecting something else, and changing the entrance or the times bring the real picture back. The project is never changed for this. `player.showWhole(ids, still?)` asks for it, `shownProject(p)` is what is drawn; the viewer measures its boxes on that, too.
- **Fonts** that do not arrive are asked for again (after 2 s, then ever more rarely, and as soon as the server is back). `onFont(fn)` tells everybody who has measured text.

### Interface: `src/client/ui`, `src/client/inspector`, `src/client/viewer`

- **Whose key is it?** Pressing a control with the mouse never gives it the keyboard: Space, Enter, arrows, Home, End and Backspace keep meaning the timeline. Only who comes to a control with the keyboard uses it with the keyboard (`focusFromKeys()` in `ui/lib/focus.ts`; `pressWithoutFocus` for pressing, `refuseMouseFocus` for things that can be dragged). In the picture, arrows nudge only while the last click was in the picture. **Undo in a text field** first takes back what was typed there in one go, then goes to the project. The fields remember this themselves (`undoTyping` in `ui/lib/typing.ts`), because browsers begin a new step whenever something else on the page changes, and here the picture and the timeline change with every letter. The project follows: the step of the typing gets the old text again, and what was typed becomes a step "Type text" that can be redone (`typedAhead` in `state/store.ts`), so it is not lost when undo also takes the title and its field away.
- **Menus** run an item after they have closed, so an item may open a field or a dialog that takes the focus. **Popovers** close when a window opens over them (`closePopovers()`). **Windows** opened with the mouse take the focus themselves, without a frame on a button and without a tooltip; Enter still presses their main button. Escape closes them at once as long as nothing was typed: a field holds Escape (`data-holds-escape`) only while there is something to go back to. **Messages** never take Escape or clicks from a dialog; the command `messages` (F8) goes to them, also while a window is open.
- **Typing that has to be kept**: `useLeavingPage(fn)` runs `fn` when the page is hidden or left, for a field that otherwise saves only when somebody leaves it.
- **Times and lengths** are read and written in one place, `ui/lib/timecode.ts`: `readTime()` for everything that is typed, `formatPosition()` ("0:17 12f") for places and `formatSpan()` ("1s 15f") for lengths. A plain number means seconds, `12f` frames, `1:02:03` hours, minutes and seconds, four groups end in frames, and a sign means from here on.
- **Speeds** from `PERCENT_FROM` (17) on are meant as percent, because no speed is that high (`percentFrom` of `NumberField`).
- **Match to another shot** (`model/match-color.ts`) sets five of the ordinary colour sliders and nothing else, so preview and export need to know nothing about it. Colours of a few pictures of both shots are paired with their most similar ones in Oklab; what is only in one of the shots hardly counts.
- **Names** of things that appear in several places are in `NAMES` (`app/words.ts`).
- **Inspector sections** are one table, `inspector/sections.tsx`: `all` = every selected item has to fit, `some` = the section works on those that fit and the tab says how many. `ScopeContext` carries the ids. A section that can be switched off can be opened to look at it; only its switch changes the project.
- **Speed curves** are edited in `sections/SpeedCurve.tsx`. From left to right lies the used part of the file, not the time, so a point stays at its picture while the length changes. For a clip selected with its detached sound, the picture's curve is shown and both change.
- **Tone curves** are edited in `sections/Curves.tsx` and drawn with the renderer's own `curveThrough`. **Scopes** read the canvas of the player (`viewer/picture.ts`), at most ten times a second and only while the section is open.

### Library: `src/client/library`

- **Files** are shown as "This project" (imported here, or used in it) or "All files" (`media/scope.ts`). An upload carries the project it was started in; files from before have none and belong to where they are used.
- **The part of a file that is wanted** lives in `media/state.ts` (`parts`, in source seconds, for as long as the page is open). `I`, `O` and `X` mean the file under the pointer or with the focus (`media/pointed.ts`) and only otherwise the timeline. Tiles, the preview window, dragging and the commands `media-append`, `media-insert`, `media-overwrite` and `media-connect` all hand it on as `parts` of `AddMedia`. `media/frames.ts` counts frames the way the file does; the preview and the tiles never show a frame between two.
- **Titles**: a click on a style adds one and starts writing in the viewer (`writeNewTitle` in `viewer/text.ts`). While its text is still the example, a click on another style changes this title and adds no second one.
- **Templates** (`data/templates.ts`) are what the clipboard holds, with the size and frame rate they were made for, the imported looks they use and the names of their files. `insertTemplate` fits them to the project as a whole project would be fitted. Files are referenced; the ones that are gone are left out and named.
- **What people made themselves** (templates, title styles, favourites) is kept with `kept()` (`common/kept.ts`): in this browser, in step between open tabs. Whoever saves something asks `isKept` whether there was room for it.
- **Dragging** (`drag.ts`): the payload is a `LibraryDrag`; the timeline and the viewer call `applyDrop`. A new kind needs a case in `applyDrop`, `describeDrag` and `timeline/drop.ts`.
- **Tiles** draw with the renderer itself (`live/`), the static picture first and the moving one under the pointer. Effects are shown on a painted scene, because the picture of the moment often has nothing they could change; looks are shown on the current shot.
- File names are shown with `FileName` (`isFile` of a `Tile`), which shortens in the middle so that the number at the end stays readable.

### Timeline: `src/client/timeline`

- **One listener** (`press.ts`) finds out what lies under the pointer (`hit.ts` for items, `cuts.ts` for transitions) and starts a session (`session.ts`). While a session runs, only Escape and the modifier keys count: other keys, the wheel and other buttons do nothing. A press anywhere in the timeline takes the keyboard (`takeKeyboard`).
- **Edges** (`selection.edge`, drawn by `EdgeMark.tsx`): a click on an edge or a cut chooses it, comma and period or a typed number move it (`MoveBy.tsx`; a sign followed at once by a digit begins a number, a sign alone zooms). The line between two clips is the cut. While a cut is dragged the viewer shows both sides (`TwoUp.tsx`).
- **Snapping** (`snapping.ts`): the nearest point wins, and what holds something already gives way to a nearer one. The start of the video comes first within 8 pixels.
- **Zoom** goes down to where the whole video is in sight (`lowestZoom()` in `view.ts`), however long it is. A click on the ruler always moves the playhead, also on the bar of the chosen part; only dragging the bar moves that part.
- **Transitions** lie on the upper 60 % of the main track: their ends change the length, the middle rolls the cut. Below them the edges of the clips can be taken as always. Where there is no room, they are thin lines (`tileOf`).
- **Drops** are moved aside by at most 12 pixels (`fit.ts`); without room the time stays and another track is taken. A drop that is not allowed changes nothing.
- **Rows stay where they are** while something is dragged (`keepRows`, `layoutAround` in `layout.ts`): a new row is shown in the free zone above or below, and the row under the pointer is the one that counts.
- **Looking without moving** (`peek.ts`, `skim.ts`): the viewer shows another moment while the playhead line stays, during trims, under the blade, and with skimming on.
- **View** (`remember.ts`): scale and place are kept per project in `localStorage` (`rushes.views`, the last 100). `navigate.ts` brings new items into sight, also across tracks.

### Store, edits, commands: `src/client/state`, `src/client/edit`

- `useEditor` (zustand): project, media, selection, history, save state. All project changes go through `commit(label, fn)` or a gesture (`begin`, `update`, `end`/`cancel`); a gesture is one undo step however many updates it has. `coalesce` merges quick repeats (typing, arrow keys) into one step.
- **What arrives by itself** (an upload, a frozen picture, a sound effect, captions, a transcript, what others changed) never touches the selection, the focus, the tool or a text that is being written if the person has done anything since it was begun. Keep `const late = moment()` at the start, wait for `quiet()` (`state/elsewhere.ts`: no gesture is running), then `commit(label, change, { late })`. Also ask whether it is still the same project. If it moves the title that is being written, the playhead goes along, so the writing continues.
- **What an edit does besides** what was asked for, it says itself: `ctx.tell(text)` in an op becomes a message when the change is made, or when the gesture ends. For example when clips have to move although the magnet is off.
- `selection.edge` (`selectEdge(id, 'start' | 'end' | 'cut')`) is the chosen edge or cut. `moveEdge`, `nudgeEdge` and `edgePartners` in `edit/trim.ts` work on it.
- **Somebody else changed the project** (`state/save.ts`). `mergeProjects(base, mine, theirs, media)` in `edit/merge/` puts both together: item by item and field by field, clips of the main track by their order, everything on top of it by the moment of the clip under it. What only one side touched is taken; what both changed differently is named in `contradictions`, with my value in the result. Only a result without contradictions that passes `checkProject` is taken silently (`state/elsewhere.ts` says in a few words what changed). It waits until no gesture runs and nobody has typed for a second. A clip that one of them divided (`merge/pieces.ts`) is compared piece by piece with the same part of the other one's clip: removing, speed, volume, look, animations and a moved end reach every piece they are meant for, while reversing, another file, slipping or a removed piece that was worked on is asked about. Speed, curve and direction count as one value, and all versions are brought to one picture format with `setProjectSize` first. Otherwise the save state becomes `conflict`; `keepBoth`, `keepMine`, `takeTheirs` and `saveCopy` answer it. `base` is the version last known to both, from memory or from `GET /api/projects/{id}/versions/{n}`; without it nothing can be put together.
- **Undo and other people** (`state/history.ts`). Their changes make no step. They slide in under the own ones: an older step is brought up to date when somebody goes to it (`HistoryEntry.turn`, `older`), so undo takes back only what was done here. Where an own step and another person changed the same thing, the newer change counts: undo leads to their value and not to an older one, and undoing "Add" removes the item whatever was done to it since. Steps that were not saved yet get what came in between them directly (`Arrival`, `HistoryEntry.missed`), because the present state does not show what it was put together from. Undo is a merge as well, with `undoing: true`: undoing a cut joins the pieces that are still there (`rejoin` in `edit/merge/index.ts`), whichever of them somebody removed, and leaves out only what they took away. Edges are compared in seconds of the file before they were rounded to frames (`usedPart`, `isSameEdge`), and what rounding changed in a merge is noted in `beforeSpeed`, so an undo never makes a clip shorter than it was. If somebody changed an item that an own step removes, undo brings it back as it was here: rather more of the film than less.
- **Drafts** (`state/draft.ts`) hold what is not on the server yet, in `localStorage` and IndexedDB, one per tab, told apart by a lock. Where the browser allows neither storage nor locks, everything works without them and one message says so. The save state `offline` means "not on the server, trying again": with a `message` the server was reached and gave a reason (a full disk, for example), and that is shown instead of "offline".
- **Files that are gone**: `dropMissing(project, isHere)` leaves out what uses them. The message about such a file offers it.
- **Line up by sound** (`edit/line-up/`). `worker.ts` reads waveforms and short pieces of PCM from the server; `match.ts` finds a few places where the loudness of both files changes alike, then lets pieces of about four seconds decide by the phase of the real sound (any level, tone or noise), and needs several that agree, or it refuses. The answer is exact to a fraction of a millisecond and knows how far two clocks drift apart. `op.ts` puts the item on the next frame and the rest of the difference into its `in`. With one clip or recording selected, the whole main video is its partner. `partnersOf` finds the pieces of it that really show a moment of the item and prefers the one in which it begins, or else the next one that is left; of several showings the closest one counts. Without such a piece the item stays where it is and a message says that this moment is not in the video. "And mute the camera" also cuts the separate sound to its clips and links each pair; `SoundProps.synced` then says how the two files lie to each other, and splitting, trimming, slipping, changing the speed, reversing and removing silences treat the pair like a clip with its detached sound (`partners`, `lagOf` in `work.ts`). Whoever gives files new ids has to translate `synced.to` as well.
- `edit/pending.ts`: places on the timeline where something will appear in a moment (dropped files, a frozen frame).
- `src/client/edit/ops.ts`: pure functions `(project, ctx, args) => project` (or `{ project, select }`); `commit` and `update` hand over both: `commit('Split', (p, ctx) => splitAt(p, ctx, t))`. UI code calls ops, it does not rebuild arrays itself.
- `src/client/edit/speed.ts`: `setSpeed` (one speed, removes a curve), `setAverageSpeed` (a curve keeps its shape), `setSpeedCurve` (points, or null) and `toggleReverse`. All of them keep the used part of the file. On the timeline the length is rounded to whole frames, so a fast clip may show a little less or more of it; what was used before is kept in `beforeSpeed`, and the next speed starts from there: trying a speed and going back leaves the clip exactly as it was. Any other change of the used part forgets it (`finish()` in `work.ts`). Titles, captions, pictures, sounds and markers over the clip move with it and are rounded, too: `beforeSpeed.over` has the place that each of them had, only while that cannot be told from where they are now, and only for those that nobody has moved since. They also move what lies behind and over the item, and take detached sound along even where it begins or ends elsewhere. The ready-made curves are in `speed-shapes.ts`; menus, commands and the inspector use them through `speed-actions.ts`.
- `src/client/edit/commands.ts`: every action as `{ id, title, group, keys, enabled(), run() }`, and `words` it can also be searched by (what other editors call it). Keyboard, command search, menus and tooltips all read from it.
- `src/client/edit/keymap.ts`: which keys a command really has. Own keys come first, then the ready set (`key-sets.ts`: Rushes, Final Cut Pro, Premiere Pro, CapCut), then the keys the command brings along. A key belongs to one command only. So never write a shortcut into a text: `getCommand(id).keys` are the keys of now, and `useCommand(id)` follows changes.
- `fitMode(p)` and `fitClips(p, mode, media)` (`edit/project.ts`): how clips of another shape sit in the picture, as one of `FIT_MODES`, for all of them. The format menu, the project settings and the inspector use the same words.
- **Another shape of the picture** (`edit/relayout.ts`): `setProjectSize(p, w, h, media)` and `reframe(p, w, h, media, mode)` need the files' sizes for it. What filled the picture fills the new one; things that belong together (a title on its bar) stay together and keep their look, wrap width included; everything else keeps its distance to the nearest edges, in relation to the shorter side, and stays inside. Captions keep their relative height; what was clear of them before moves away from them if need be. Hidden areas follow the picture beneath them. Text sizes are estimated here, because edits work without a canvas.
- **"Lower while people speak" follows the speech** (`inspector/sound/following.ts`). The store lets one function complete every step before it is recorded (`completeSteps`), so the new curve belongs to the step that moved the speech, and a gesture gets it when it ends. What counts as speech is decided in `spokenRanges` (`speech.ts`): sound that is loud enough and, once the file has a finished transcript, has words within 0.75 s. Without a transcript, a file whose level hardly goes up and down is noise, and only what stands out from it counts (`speechThreshold` in `shared/audio/silence.ts`); noise that swells and music cannot be told from speech this way. The curve that the settings give is always the same to the thousandth: a curve that differs was changed by hand and is left alone. One that fits all loud sound, as curves were made before there was a transcript, is not: the next step that matters renews it. The same comparison finds the tracks it was made from (`followedTracks`). When the sound of a new file is only known later, the last step gets the curve then (`completePresent`). When two versions become one, also in an undo, curves that follow the speech are left out of the merge and made again from the result (`followMerge`, registered with `completeMerges` of `state/history.ts`; everything in `state/` merges through `mergeVersions` there). For a check before the export: `await musicOverSpeech(p, media)` gives the ids of music that is loud over speech all the same, `commit('Renew lowering', (p) => renewLowering(p, ids))` puts it right.
- `setAside(fn)` (`state/uploads.ts`) takes files out of every import that are no media. The app uses it for `.rushes` files, so they open wherever they are dropped or pasted.
- `state/events.ts` hands `presence` on through `onPresence(fn)`; `dropExport(id)` in the store takes a removed export away.

### Library and speech: `src/client/library`, `src/client/speech`

- **A recording is never lost** (`library/record/keep.ts`). `Keeper` writes every piece to IndexedDB (`rushes-recordings`: `takes` with what is known about a recording, `parts` with its data) while it is recorded: a voice-over about twice a second, camera and screen every second or two. It lets go only when all files have arrived on the server (`settle`). A lock per recording tells other tabs that somebody looks after it; what nobody looks after is offered as "A recording of 0:42 was not finished" (`Unfinished.tsx`), in the open panel or, without one, over the viewer. While a recording is not on the server, or the only copy of a pasted picture is not (`isAtRisk` in `state/uploads.ts`), the browser asks before the page is left. MP4 pieces end at key frames, hence one every second (`QUALITY`).
- **A microphone, camera or screen that goes away** ends the take with what there is and a message, and the next take opens the device anew. It can also go away while it is being opened, so ask for `readyState` after listening for `ended`.
- **Captions fit their look** (`library/captions/fit.ts`). `Title.broken` remembers the lines people wanted (characters, number of lines). `fitCaptions(p, was, { wish })` breaks a run of captions anew when its look has room for fewer or more characters than before, or when people wish for other lines. It works on the words with their times (`edit/word-times.ts`), so it joins as well as divides, keeps corrected words, and leaves alone what still fits; without any difference it returns the same project. When a style is chosen (`styled`) and one line would only let captions flash by, two lines are used; `Title.broken.doubled` remembers that, so the next style starts from one line again. A block keeps the edge it stands on: the lower one in the lower part of the picture, the upper one in the upper part (`holdCaptions`, `putCaptions`). Whoever changes the look or the text of titles elsewhere passes the result through `captionsFitted(next, was)` (`captions/state.ts`), as the inspector and the bar in the viewer do.
- **Where a transition goes** (`cutFor` in `library/add.ts`): to the selected one as long as the playhead stays where it was when it was selected, otherwise to the cut nearest to the playhead.
- **The number keys** follow the rail from top to bottom (`toolCommands` in `Library.tsx`); no key set may use them for something else.
- **First tries** (`speech/takes.ts`): a sentence said again in the same words is `sure` and chosen; one that begins the same after a breath but ends differently is only offered.

### Around the editor: `src/client/app`

- **Command search** (`palette/`). `entries.ts` puts it together: commands, files, projects, `things.ts` (effects, looks, transitions, title styles, shapes, sounds; choosing one applies it), `tracks.ts` and `inspector.ts` (settings; choosing one selects the item, opens the tab and puts the focus on the control). The inspector marks its sections with `data-section="{id}"` for this. A new setting that people may look for gets a line in `inspector.ts`.
- **What the search shows first.** `match` knows words in the plural and singular; entries with `opens` only lead to a place, such as a panel or a setting, and come before those that change the video. `NEEDS` says what a command waits for while it is not possible. Something typed like a time goes to that time, except a ratio (`9:16`) that lies behind the end of the video.
- **Names** (`words.ts`). `NAMES` holds what the same thing is called everywhere; tracks get theirs from `rowName` (`timeline/layout.ts`), which counts from the main track (`TrackRow.number`) and not by the number in the key, frame rates from `fpsText`, percentages from `percentText`. `edit/**` must not import `words.ts`, which imports the edits.
- **What `/` opens** (`route.ts`). The project this browser worked on last (`last`): something was done in it here, or it was opened on purpose. If it knows none: the blank project it made for itself (`own`), as long as that is untouched, or else a new one, whose start screen offers the projects changed last (`projects/Recent.tsx`). It never takes over a project that another browser made. `normaliseProject` takes the mark `blank` away, so the first change saves the project without it. `loadOverview` leaves blank projects out wherever projects are listed. If the server has cleared the own one away, another takes its place without a question.
- **The name in the top bar** is saved 0.7 s after the last key and when the page is left. All of it is one step; Escape takes it back.
- **Deleted projects and files** (`deleted/`) are listed for 24 hours below the projects and in Storage, from `GET /api/deleted`, each with "Bring back".
- **Without the server.** `OfflineBanner.tsx` takes a line of its own at the top, above windows, too; `--h-notice` is its height for whatever is placed from the top of the page. Windows that need the server load by themselves when it is back (`keepTrying`).
- **Parts of the editor** carry `data-region`; `moveRegion(by)` in `Shell.tsx` goes from one to the next (F6 and Shift+F6). The list of imports (`files/UploadTray.tsx`) lies below windows, messages above them.
- **Paste attributes** (`paste/`) asks only about what the copied item has and the chosen ones can use (`attributesOf` and `canTake` in `edit/props.ts`).
- **Export window** (`export/`). `checks.ts` finds what is easy to miss, each with a button that repairs or shows it: gaps, short leftovers, files that are gone, solo and hidden tracks, text and pictures on top that stick out, pictures on top that leave strips of what is below, music that is loud over speech. Everything about a finished export (chapters, captions, project name, format) comes from its `ExportJob`, never from the open project, which may have changed since. `mine.ts` remembers which exports were started in this browser: only these and those of the open project send messages.
- **Conflicts** (`Conflict.tsx`). `state/save.ts` puts changes to different things together by itself; the window only asks when `save.contradictions` names something both changed, or when there is no common version to compare with. It opens without a chosen answer, and clicks and keys count only after a moment (`use-settled.ts`), because whoever is surprised by it is typing.
- **Old versions with files that are gone for good** (`versions/gone.ts`): their items are left out, everything else keeps its time, and a message says what is missing.
- **Text size** (`settings/scale.ts`) scales the type of `styles/tokens.css`. Widths that hold text have to grow with it: the tool rail (`--type-rail`, `--w-rail`), the track headers (`HEAD` in `timeline/view.ts`) and the library and the inspector (`sideWidth` in `Shell.tsx`) do.
- `place.ts` keeps the playhead of each project, `presence.ts` tells the server that a project is open here, `storage/room.ts` warns when the disk gets full.

## How editing behaves

- **Main track** holds `clips`. With the **magnet** on (default) it closes up by itself: inserting pushes later clips, deleting and trimming pull them back, dragging reorders. Items on other tracks belong to the main clip under their start and travel with it. With the magnet off, clips stay where they are put, gaps are allowed, and dropping, pasting or duplicating onto a clip overwrites that part. A clip that gets longer (slower speed, a frozen frame) takes the free room behind it; only what is missing moves the clips behind, and a message says so. "Insert" always makes room.
- **Stay in place** (`pinned`): such an item belongs to no clip and keeps its time whatever happens on the main track. Music added within the first two seconds that covers at least two thirds of the video gets it by itself, recorded voice never.
- **Links and cuts** (`split`, `settleGroups` in `edit/work.ts`). What is linked to a clip and begins behind the cut goes with the right half; what lies across the cut stays with the left one. Sound and second cameras that run in step with the clip are cut with it. A piece of a sound or title that is cut alone stays with its clip, and a half without anything of its own is not linked any more.
- **The clipboard** (`Clipboard` in `edit/place.ts`, as text `{"rushes":…}` for other tabs) brings along the imported looks that its items use, and so does "Paste attributes" (`edit/luts.ts`). **Cut** (`cutItems`) takes along what dragging a clip takes along: titles, pictures and sounds that lie on it, the words that are said in it with their captions, and its markers. These are marked `rides`, are not selected after pasting and keep their distance to the clip. `Clipboard.clips` remembers what else the cut changed (transitions, links, divided captions), so pasting at the same place gives the project from before, unless the rest was changed in the meantime. With the magnet off nothing travels with a clip, so nothing is taken along. **Copy** takes only what is selected, as "Duplicate" and Alt while dragging do: the original stays, so nothing can get lost, and nobody gets a second name tag or chapter without asking. Who wants the captions too selects them as well.
- **Subtitle files** are read by `readSubtitles()` in `edit/srt.ts` wherever they come in: UTF-8, UTF-16 or otherwise Windows-1252.
- **Cutting out a range** (`cutPart` in `edit/place.ts`) cuts every track, long voice recordings too; only items with "Stay in place" stay whole. What was cut out remembers its length, its markers and the items that went on outside it (`Clipboard.part`), so pasting it at the same place gives the old state back: divided items are whole again, with their fades, unless their pieces were changed in the meantime. A copied or cut part has no fade where an item goes on outside (`pieces`). "Keep only this part" (`keepRange`, `range-keep`) is the opposite and cuts items with "Stay in place" as well.
- **Sliding a clip** takes along what belongs to it, as moving it does. Captions of the pictures that the neighbour loses go, as they do when the cut between two clips is moved (`loseCaptions` in `edit/trim.ts`).
- **Copies of everything with Alt**: an item with "Stay in place" keeps its time, so its copy would play over the original. It goes on behind the video as it was; sound that would still overlap is left out (`keepApart` in `edit/place.ts`).
- **Markers and chapters** in a removed part go with it. If the part of a chapter goes on behind the cut, the chapter stays, at the cut. There are never two chapters on one frame.
- **Captions** never overlap on their track: where an edit brings two together, the tail of the earlier one is shortened (`settleCaptions` in `edit/work.ts`, for every edit that goes through `Work`). Where time is put into the middle of one (a frozen frame, a pasted, dropped or longer clip), it is divided: each word stays with the sound that says it, and without word times each part gets its share of the text (`partCaption`). An opening of less than half a second only makes it last longer. What a cut leaves of a caption is never shown for less than 0.2 s: words that are still said join the caption next to it or get half a second, anything else goes (`settleRests`).
- **Q and W** (`trim-start`, `trim-end`) mean the selected items, if there are any, and otherwise the main clip under the playhead. When that is not possible, nothing changes and a message says why.
- **Upper tracks** (`v1`, `v2`, ..) hold overlays and titles together; higher is in front. **Audio tracks** (`a1`, ..) hold sounds. Items on one track never overlap in the editor: a colliding drop goes to the nearest free track, or a new one.
- **Detached sound**: its own edges move it alone, so picture and sound can end at different times. An edge or a cut of the picture takes along the sound that ends at the same place. Alt while dragging does the opposite (`swap` in `edit/trim.ts`).
- **Blending only the sound**: the transition `sound` cuts the picture hard in the middle, while the mixer crossfades as in every transition. The command `blend-sound` puts it on every cut without a transition where another sound begins.
- Every edit lands on the project's frame grid. Snapping pulls to clip edges, the playhead, markers and beats.
- The first clip put into an untouched empty project sets its size and frame rate.

## Design

A dark, quiet cutting bench: the picture and the clips are the only loud things on screen. The name comes from *rushes*, the raw footage of a shooting day.

- **Surfaces** are neutral with a hint of green-grey, like an old flatbed editing table: `--bench #0f1110` (behind viewer and timeline), `--panel #171a19`, `--raised #1f2322`, `--control #292e2c`, `--control-hover #343a37`, `--line #2a2f2d`. Depth comes from these steps and 1 px lines, not from shadows or gradients. Shadows only on things that float (menus, dialogs, dragged clips).
- **Text** `--ink #eceee9`, `--ink-2 #a5aca6`, `--ink-3 #8a928c`. Body 12 px / 16 px, labels 11 px, panel titles 12 px semibold, dialogs 13 px with 18 px titles. Sentence case everywhere, no all-caps labels.
- **One accent**, `--signal #ff6b35` (the orange of editing-table controls): playhead, record, primary button, focus ring, active tool. Not for decoration.
- **Item colours carry meaning** and are used nowhere else: main clips `--clip #4d7ea8`, overlays `--over #3e9c92`, titles `--title #d3a03f`, captions `--caption #c26f86`, audio `--sound #6c9f5b`, adjustment layers `--adjust #8c7bb8`. On the timeline an item is a solid, slightly darkened body with its name on a tinted strip, never a pastel outline.
- **Selection** is a 2 px `--ink` frame with grips at both ends, so it reads on every item colour.
- **Type**: Instrument Sans for the interface, Geist Mono (tabular) for timecode and numbers.
- **Radii** 4 px for controls, 3 px for timeline items, 8 px for floating panels. Icons: lucide, 16 px, 1.75 stroke.
- **Motion**: 120 ms ease-out for hover and menus; nothing in the timeline animates while dragging, but items glide 140 ms into place after a ripple. Respect `prefers-reduced-motion`.
- **Words** are plain: "Split", "Fade in", "Export". Errors say what happened and what to do. Buttons name the action. Empty states say what to do next in one line.
- Layout for 1280x720 up to large screens: top bar 44 px; library left (tool rail 56 px + panel 300 px), viewer centre, inspector right 300 px; timeline below, about 40 % of the height. All splitters can be dragged and are remembered.
- Every control has an accessible name and a visible focus state, works from the keyboard, and has a tooltip with its shortcut if it is an icon. Timeline items are real elements with `role`, `aria-label` ("Clip holiday.mp4, 0:03 to 0:07") and `data-item-id`.
