# Reelsmith architecture

A professional browser video editor and its server. `SPEC.md` is binding; this file says
how the pieces fit. **Read `SPEC.md` first.**

## Stack
- Node 26, TypeScript run directly by Node (type stripping): import paths end in `.ts`,
  use `import type` for types, no enums, namespaces or constructor parameter properties.
- Server: `node:http`, `node:sqlite` (WAL, `synchronous=FULL`), ffmpeg/ffprobe,
  `@napi-rs/canvas` (text and shapes only), `@huggingface/transformers` (offline captions).
- ffmpeg 8 here has **no** drawtext, subtitles/ass or zscale filters.
- Web: React 19, zustand, lucide-react, Vite 8, plain CSS (`web/src/styles/tokens.css`).
  Preview: WebCodecs + WebGL2 + Web Audio. Desktop browsers (Chrome is the reference).
- All dependencies are already installed. Do not add any without a strong reason.

## How preview and export stay identical
1. `shared/plan.ts` turns (project, media, time) into a list of layers. The WebGL2
   compositor and the server's CPU compositor both execute it. Its header comment is the
   exact drawing specification.
2. `shared/raster.ts` draws titles, captions and shapes on any 2D canvas, with the fonts
   in `assets/fonts` (family names from `shared/fonts.ts`; never use system family names).
3. `shared/color.ts` turns colour adjustments and looks into a 3D LUT.
4. `shared/audio/` mixes all sound; preview and export call the same `createMixer`.
5. `server/media/conform.ts` is the only definition of source file -> frames and samples.
   The preview proxy and the export decode through it, so source frame N is the same
   picture in both. Do not decode source video any other way.

Time: output frame n shows time n/fps. An item is on screen when
`start - 1e-6 <= t < end - 1e-6` (`shared/timeline.ts`). Total length = latest end of
anything; frame count = `ceil(duration*fps - 1e-4)`.

## Contracts already written (treat as given; small compatible fixes are fine)
`shared/{types,timeline,plan,raster,color,fonts,sfx}.ts`, `shared/audio/types.ts`,
`server/{config,ffmpeg,types}.ts`, `server/media/conform.ts`, `web/src/api.ts`,
`web/src/state/{store,ops}.ts`, `web/src/engine/types.ts`, `web/src/styles/tokens.css`.
If one of them has a bug, fix it with the smallest possible change and say so in your report.

## File ownership (parallel work: never edit another owner's files)
| Owner | Files |
|---|---|
| server | `server/index.ts`, `server/http*.ts`, `server/db.ts`, `server/routes*.ts`, `server/projects*.ts`, `server/media/{probe,ingest,process,store}*.ts`, `setup.sh`, `start.sh`, `test/api/` |
| render | `server/render/`, `web/src/engine/gl/`, `test/unit/render*.test.ts`, `test/unit/parity*.test.ts` |
| audio | `shared/audio/` (except types.ts), `web/src/engine/audio/`, `test/unit/audio*.test.ts` |
| playback | `web/src/engine/*.ts` (except types.ts; not `gl/` or `audio/`) |
| extras | `server/captions/`, `server/media/generate.ts`, `scripts/download-models.ts`, `test/unit/extras*.test.ts` |
| timeline | `web/src/timeline/`, `web/src/shortcuts.ts`, `test/unit/ops*.test.ts` |
| app | `web/index.html`, `web/vite.config.ts`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/ui/`, `web/src/styles/*.css` (not tokens.css) |

## Module entry points
- `server/render/manager.ts`: `export function createExportManager(deps: ExportManagerDeps): ExportManager`
- `server/captions/transcriber.ts`: `export function createTranscriber(): Transcriber`
- `server/media/generate.ts`: `export async function generateAsset(spec: GenerateSpec, outDir: string): Promise<GeneratedFile>`
- `web/src/engine/gl/compositor.ts`: `export class GlCompositor` (see below)
- `web/src/engine/audio/engine.ts`: the browser sound engine used by the player (see below)
- `web/src/engine/player.ts`: `export function createPlayer(): Player` (`engine/types.ts`)
- `web/src/timeline/Timeline.tsx`: `export function Timeline()` (toolbar + tracks, fills its parent)
- `web/src/shortcuts.ts`: `export function useShortcuts(actions)` and `export const SHORTCUTS: {keys: string; label: string; group: string}[]`;
  `actions: { openExport(): void; openShortcuts(): void; openPalette(): void; toggleFullscreen(): void }`.
  All editing and transport keys are handled inside it (using store, ops and player).

### GlCompositor (render owner writes, playback owner uses)
```ts
export interface FrameSourceProvider {
  /** picture for a media layer: decoded video frame, image bitmap or video element; null if not ready */
  get(layer: MediaLayer): { source: TexImageSource; width: number; height: number; stamp: string } | null;
}
export class GlCompositor {
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas);
  /** resizes the canvas to plan.width x plan.height and draws the whole plan */
  render(plan: FramePlan, sources: FrameSourceProvider): void;
  dispose(): void;
}
```
`stamp` changes when the picture changes (lets the compositor skip texture uploads).
Raster layers are rasterised by the compositor itself (cache by `raster.key`, LRU).

### Audio engine (audio owner writes, playback owner uses)
```ts
export class AudioEngine {
  setProject(project: ProjectData | null, media: Record<string, MediaItem>): void; // live changes while playing
  /** starts sound at `time` with playback speed `rate` > 0; resolves when audible */
  play(time: number, rate: number): Promise<void>;
  stop(): void;
  /** current timeline position according to the audio clock while playing */
  position(): number;
  setVolume(v: number): void;
  getLevels(): { l: number; r: number };
  /** short audible blip of the mix at `time`, for scrubbing */
  scrub(time: number): void;
  dispose(): void;
}
```
Sound data comes from `GET /api/media/{id}/audio` (raw s16le stereo 48 kHz, range requests)
and `GET /api/media/{id}/analysis`.

## Server: endpoints beyond SPEC.md
All errors are `{ "error": "..." }`. Extra fields on media, project and export objects are fine.
- `GET /api/media/{id}` item; `PATCH /api/media/{id}` `{name}`
- `GET /api/media/{id}/proxy` preview video (mp4) or image; range requests. 404 until ready.
- `GET /api/media/{id}/index` FrameIndex (server/types.ts)
- `GET /api/media/{id}/audio` raw PCM; `/peaks` uint8 array; `/analysis` AudioAnalysis JSON
- `GET /api/media/{id}/alpha` VP9 copy with alpha, for transparent ProRes, Animation and similar
- `POST /api/media/{id}/retry` prepares a failed file again
- `GET /api/media/{id}/thumbnail` jpg; `/strip/{n}` filmstrip sheet
- `POST /api/media/{id}/audio-track` `{track}` (1 is the first) -> the media item holding that
  further sound track of a video, as FLAC on the video's clock; 201 when it was made just now.
  A video item says how many it has in `audioTracks`.
- `POST /api/media/{id}/frame` `{time}` -> 201 new image item (freeze frame; `time` in source seconds, on the conform grid)
- `POST /api/media/generate` GenerateSpec -> 201 media item (origin "generated")
- `POST /api/media/{id}/transcribe` `{language?}` -> 202 TranscribeJob; `GET /api/jobs/{id}`
- `GET /api/system` `{captions: boolean}`
- `GET /api/exports?projectId=` `{exports: []}` newest first, each with `projectName` and
  `projectDeleted`
- `GET /api/projects/{id}/versions` `{versions: []}` newest first, with a summary of each
- `POST /api/projects/{id}/versions` `{label?, reason?, project?, savedAt?}` keeps the saved
  state, or one the editor still holds, -> 201 `{added}` (200 when it is there already)
- `GET /api/projects/{id}/versions/{n}` that version with its `project`
- `DELETE /api/projects/{id}` only marks the project: `GET /api/deleted-projects` lists them,
  `POST /api/deleted-projects/{id}/restore` brings one back, `DELETE /api/deleted-projects/{id}`
  removes it and its history. After 30 days the server does that by itself.
- Header `x-reelsmith-window` names the editor window that saves. A save over another window's
  work always keeps what it replaces.
- `POST /api/exports/{id}/remove` 204 deletes a finished, failed or cancelled export
- `POST /api/projects/{id}/exports` accepts an optional `ExportOptions` body (`range` exports
  part of the timeline, `name` names the file)
- `GET /api/exports/{id}/file?name=` downloads under that name
- `GET /api/fonts`, `POST /api/fonts?name=`, `GET /api/fonts/{key}/file`, `DELETE /api/fonts/{key}`:
  the channel's own TTF/OTF fonts
- `GET /fonts/{file}` from `assets/fonts`; `/` and other GETs serve `web/dist`

## Project validation (server, authoritative)
- `name` string; `width`, `height` integers 16..7680; `fps` number 1..240.
- `clips`, `audio`, `titles` arrays. Item ids are non-empty strings, unique in the project.
- Timed items: `mediaId` exists (failed processing does not block saving); `start >= 0`; `0 <= in < out`;
  video/audio: `out <= duration + 0.05`; images: `in = 0`; `volume` 0..2; `fadeIn`, `fadeOut >= 0`;
  `speed` (optional) 0.1..8.
- `clips` and `overlays` take video or image; `audio` takes audio, or video with sound.
- `clips` must not overlap (tolerance 1 ms). `overlays` need an integer `track >= 1`.
- Titles: `text` string, `start >= 0`, `end > start`, finite `x`, `y`, `size > 0`, `color` string.
- Optional known fields must have the right type when present (no NaN/strings for numbers);
  unknown fields are stored and returned untouched.
- `parked` holds what points at files that are gone (see below); the server only stores it.

## Version history
A save keeps the state it replaces when another window wrote it, after a minute of rest, every
two minutes of steady work, or when it takes a good part of the video away (`server/db.ts`).
Autosaved states thin out with age; at most 200 are kept, named ones longest. The state from
before a removal (`before-removal`) is not thinned by age, and neither is an autosaved state
that holds much more than the next one kept after it: age must never take the only copy of
work that was cut away. When the history is full, the states before the largest removals
(`summary.removed`) and the fullest and longest ones are the last to go (`waysBack`).

## Editing rules that are easy to break
- Unsaved work is kept in `localStorage` per project **and per tab** (`web/src/state/journal.ts`):
  a tab only writes and clears its own entry, and takes over another one only once that tab
  is closed, and only when it follows on what the server holds; older work goes into the
  version history instead. A save conflict is never settled by anything but a click. A save
  that finds the project deleted keeps trying, so that restoring it brings the changes in.
- What points at a deleted file is moved to `parked` for saving and back for editing
  (`park`/`unpark`). Anything that creates a project from a state the editor or the history
  holds sends it through `sendable` (`state/store.ts`).
- Every file an item needs is `filesOf` (`shared/audio/items.ts`): its own, `soundFrom` and
  `extraSound`. Further sound tracks of a video are part of its clips (`extraSound`), so cuts,
  trims, moves and speed changes need nothing special; detached, they become audio items with
  `follows`, which are cut together with the picture like detached speech.
- `healMain` (after every edit) also lays looped music (`fill`) again. Music that runs on over
  several pieces must be joined again after anything that moves footage (`musicLinks`/`rejoin`
  in `state/ops.ts`). A sound the editor shortened to the picture remembers `trimmedFrom`.
  A looped bed is one piece of music: it fades only at its two ends (`fadeTargets`).
- `captionsDismissed` holds, per sound file, the stretches whose caption lines were deleted by
  hand, so that captioning new footage does not bring them back.
- `syncedSound` (project) notes which video files were lined up with a separate recording,
  so footage added later sounds like the rest. Anything that reads the sound of a clip goes
  through `soundSourceId` (`shared/audio/items.ts`), not `mediaId`.
- A clip muted because its sound was detached stays muted when settings are carried to it;
  the detached copy gets them.
- Edits that take footage out of the video, or change how long it takes, run inside
  `keepingMusic` (`state/ops.ts`), so music that ended with the picture still does.
- Captions, Tidy up and Cut silences listen to every spoken track of a clip (`spokenClips`),
  not only the first: a second speaker on another track is not a pause. Cut silences also
  spares what voice-overs, detached speech and talking overlays say (`voicesOf`, `ui/cut.ts`).

## Limits worth knowing
- Word times come from a speech model that is only roughly right; `snapToSound`
  (`server/captions/words.ts`) moves them onto silences, dips and hisses. Where two vowels run
  into each other there is nothing to go by, and cuts are whole frames.
- Video is conformed to its own frame rate up to 240 fps (for slow motion).
- A recording that would pass 1.5 GB goes on in a new part (a file per upload is limited); the
  parts are placed one after another.

## Conventions
- Tests: `node --test`. Scratch files only under `.work/` inside the project (never /tmp).
  Start servers on a free port (`PORT=0` is not used: pick a random high port) with
  `DATA_DIR` under `.work/`. Stop only processes you started.
- Browser tests: `playwright-core` with `chromium.launch({ channel: 'chrome' })`.
- Keep files focused; prefer a few clear modules over one huge file.
- UI wording: plain, sentence case. Our own names and look; do not copy other editors.

## App <-> timeline
- Dragging from the library sets `dataTransfer` type `application/x-reelsmith` with JSON
  `{"kind":"media","id"}`, `{"kind":"title","title":Partial<Title>}`,
  `{"kind":"shape","shape":Partial<Shape>}` or `{"kind":"transition","type"}`.
  Also set a second empty type `application/x-reelsmith-<kind>` so the kind is readable
  during `dragover`. The timeline accepts these and OS files.
- `web/src/ui/upload.ts` (app):
  `export function importFiles(files: Iterable<File>, onEach?: (item: MediaItem) => void): Promise<MediaItem[]>`
  uploads, shows progress in the library, adds to the store, toasts failures. The timeline
  calls it for files dropped on it.
- Titles default to 3 s, shapes to 3 s, placed at the playhead.
