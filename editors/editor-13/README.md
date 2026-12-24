# Cutroom

Cutroom is a desktop browser video editor with a local rendering server. All editing, media processing, transcription and exports run on your computer or on the host running Cutroom. No account, cloud service or API key is required.

## Run

Use the supplied Node.js environment (22.13 or newer), npm, a C and C++17 compiler, FFmpeg and FFprobe. Setup installs the locked npm dependencies in this folder and compiles the client, render workers, server and local speech engine. Only setup needs network access.

```sh
./setup.sh
./start.sh
```

Open [localhost:3000](http://localhost:3000) in desktop Chrome. The port and storage location are configurable. For example, to use a different port and an existing library, run

```sh
PORT=43172 DATA_DIR="$PWD/my-library" ./start.sh
```

By default data lives in `./data`. A missing data directory is created automatically. Stop the server with Ctrl+C. Start it again with the same data directory to reopen the library and resume queued work. Run one server per data directory. Concurrent browser clients share its media, projects and export queue. The API has no authentication, so keep access limited to trusted users.

## Make an edit

1. **Start a project.** Opening the editor on a fresh library creates *Alpine Escape*, an editable 30-second example. Press Space to play it. Use the plus next to the name to create a blank project. Choose landscape, portrait, square or custom dimensions. The project menu holds the project list, settings, duplicate, backup and history commands. A link of the form `/?project={id}` opens that edit directly.
2. **Bring in footage.** Import files or drop them on Media or directly on a timeline track. A first batch populates an empty timeline. Later imports stay in the library until placed. Double-click a file to add it, or use its menu to preview a source range. Hold Alt/Option while dragging a replacement onto a clip to keep its settings. Organize unused footage into project bins if it belongs in your backup.
3. **Shape the cut.** Drag bodies to move or reorder, ends to trim and upper fade handles to fade. An occupied position on the main video track inserts at a nearby cut. Use overlay tracks for picture-in-picture or layered graphics. Shift-drag to select an area. Group related clips to move, split and duplicate them together. Alt/Option-click selects one member. Use the inspector for exact timecodes or decimal seconds.
4. **Work on the picture.** Drag, rotate and resize an element in the viewer. Double-click a title to edit it on the picture. Add a transform keyframe, move the playhead and change the transform to animate it. Apply a transition at a cut, select a look, or use Adjust with the live scopes. The Video tab also has crop, masks, blur fill, a chroma key sampler and scene detection. Scene detection lets you review proposed cuts and turn them into splits or markers.
5. **Mix.** Select an audio or video clip to edit volume, pan, equalization, automation and fades. Clip fades affect picture and sound together. Detach audio for independent timing. Use Normalize audio for measured loudness or peak adjustment. The mixer has track and master controls, solo, mute and stereo meters. Monitor volume and preview mute only affect listening. Duck music against a voice track, or review and remove quiet regions from a recording.
6. **Caption.** In Captions, generate timed captions from a track or selected clips, or import SRT or WebVTT. The local speech engine processes long sources in sections. Check the words and timing, split or merge cues, search and replace, and style captions. Visible captions are rendered into the video. You can also download SRT.
7. **Publish.** Add markers, then open **Manage chapters** in the timeline's More menu or press Shift+C. Choose which markers to embed as MP4 chapters. Copy timestamps or save them as text. Export the whole timeline, a marked interval, a selection's time span or a custom range. A range includes every visible and audible track. Export history shows progress, cancellation, playback and downloads. Shift+P saves the current frame as a full-resolution PNG.

### Cut a take

To cut a mistake by ear, mark the beginning with **I** and the end with **O**. Press **Shift+X** to extract that section and close the gap across unlocked tracks. To leave a gap and keep the later timecodes, choose **Lift marked range** in the timeline's More menu.

To edit by the spoken words, generate or import captions, then choose **Cut video** in Captions. Play individual passages, select lines, Shift-click to extend the selection or search for a phrase and select matches. The striped regions on the timeline show what will go. Review the duration and confirm the cut. Use the caption split tool first if you need a shorter passage. The trash button on a regular caption only removes its text from the picture.

Both tools work at project frame boundaries. They cut through picture, sound, overlays and titles, including muted or hidden tracks. Lock a track to keep it fixed in time. Unlock all members of a group to cut a linked take. Markers inside a cut are removed, including chapter markers. The entire edit is one undo step.

### Record

Open the video camera button next to **Import** to record a screen, a camera, or both. Microphone and shared audio are opt-in. Connect the sources, check the preview, record, then add the take to the edit or download individual files. A combined take creates a main picture, a movable camera overlay and a separate microphone track. These stay grouped until ungrouped. The timeline microphone also records voiceover directly at the playhead.

Recording requires localhost or HTTPS, browser support and permission for each source. The screen picker determines whether shared audio is available. During video capture, the browser journals chunks in IndexedDB when storage permits. If interrupted, reopen **Record video** on that project in the same browser and choose **Recover recording**. The latest chunk may be incomplete. Keep the tab open until import completes if a storage warning appears.

### Keyboard

Use Command on macOS or Ctrl on other desktop systems. Press **?** in the editor for the full list.

| Task | Keys |
| --- | --- |
| Play, reverse, accelerate forward, toggle loop | Space, J, Shift+L, L |
| Step one frame or ten | Left / Right, Shift+Left / Right |
| Jump to a cut or marker | Up / Down |
| Mark a range and fit the timeline | I, O, Shift+Z |
| Extract a marked range | Shift+X |
| Select, blade, slip, roll, pan | V, B, Y, U, H |
| Split selected or all tracks | S, Shift+S |
| Trim to playhead | [ or ] |
| Toggle snapping and ripple mode | N, R |
| Delete or ripple delete | Backspace, Shift+Backspace |
| Group or ungroup | Cmd/Ctrl+G, Cmd/Ctrl+Shift+G |
| Copy, paste, paste attributes | Cmd/Ctrl+C, Cmd/Ctrl+V, Cmd/Ctrl+Shift+V |
| Add text, keyframe, marker, chapters | T, K, M, Shift+C |
| Show mixer or fullscreen | A, F |
| Undo and redo | Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z |
| Import, save, export | Cmd/Ctrl+I, Cmd/Ctrl+S, Cmd/Ctrl+E |

## Persistence and recovery

- The save indicator reports server acknowledgement. Edits are also journaled per browser tab. A failed save retries after reconnection. If another writer has advanced the project version or deleted the original project, the editor preserves the conflicting edit as a recovered copy while its media remains available. This is versioned editing without live co-editing.
- Edit history includes undo and redo plus saved versions. The server keeps the latest 30 revisions and up to 24 earlier hourly snapshots. Open an older revision as a copy. Explicitly deleting an otherwise unused source can make an old revision unavailable. Deleting a project removes its version history.
- **Back up project** downloads a portable `.cutroom` file with the current project, timeline sources and bin originals. Drop the file back into Cutroom or choose **Restore project** to validate, relink and open a separate copy. To back up everything, including finished exports and version history, stop the server and copy the entire data directory.
- SQLite stores projects, revision history, media metadata, references and immutable export snapshots in `cutroom.sqlite`. The `media` directory holds originals and playback files, `exports` holds completed MP4s, and `work` holds temporary files. Publication uses a journal, file synchronization and atomic rename. Uploads still in transit must be retried if interrupted. Completed uploads and exports survive restarts.
- At most two export jobs run at once. Jobs keep their original sources even if someone edits or deletes the project afterward. After a restart an interrupted render starts encoding again and retains its last reported progress until it catches up. You may close the editor after the server accepts the job.

## Implementation

React, TypeScript, Zustand and Immer separate the edit history from the playback clock. The viewer uses a pooled set of media elements, Canvas and Web Audio. A windowed timeline limits work on long edits. The Node.js server uses SQLite in WAL mode, bounded processing queues and separate render processes. FFmpeg and FFprobe decode, inspect and transcode media. Common cuts can go directly through an FFmpeg filter graph. Layered shots use the same TypeScript layout, motion and compositing functions in the browser and on a server-side Skia canvas. Export mixes at 48 kHz and encodes H.264 and stereo AAC.

The editor uses the [specified HTTP API](SPEC.md). Starting the server alone leaves a new library empty. The browser requests the example on first open. [Project types](src/shared/model.ts) describe the extra fields for tracks, overlays, keyframes, captions, audio, markers, effects and bins. [Route handlers](src/server/server.ts) include the supplementary preview, analysis, backup, frame, version, range and export-history endpoints.

Inputs are limited to 2 GiB per file. Decoding depends on the installed FFmpeg build. HEVC, large files and some recordings can need a playback copy before precise seeking. If a preview, waveform or thumbnail fails, open the media card menu and choose **Retry media processing**. The final render reads original sources. The project pipeline outputs SDR, including tone-mapped HDR material. Browser resolution, scaling, font fallback, compression and computer load can affect preview fidelity. Use a short range export to inspect demanding edits at delivery quality.

## Verification

After a build, run the following checks from this folder. Each integration test launches its own server on an OS-assigned port with disposable data under `.work`. Browser tests use the installed Chrome. The speech fixture uses the macOS `say` command. The large upload test requires several GiB of free disk space.

```sh
npm run check
npm test
for suite in browser timeline split ranges portrait concurrent advanced analysis equalizer capture chapters playback parity production backup recovery long large
do
  npm run "test:$suite" || exit 1
done
```

For the longer delivery test, run `npm run test:long-export`. It renders and fully decodes ten minutes at 1280 × 720, then checks a synchronized picture and audio change near the end.

The tests cover raw uploads, rotation, timing, alpha, HDR, malformed files, version conflicts, crash recovery, audio and video comparisons, full-length example rendering, UHD output, real-time playback, extracting 1,200 passages from a one-hour timeline and a 2 GiB upload. Capture tests feed synthesized sources through the browser's MediaRecorder and recover a take after a forced tab closure. They do not read a physical microphone, webcam or display.

See [credits and licenses](CREDITS.md) for the example footage, synthesized audio, fonts and bundled speech engine.
