# Forma

Run `./setup.sh` once, then `./start.sh`. Open http://localhost:3000. The server uses the installed Node.js runtime with built-in SQLite, FFmpeg and ffprobe. Setup downloads local dependencies, bundles the browser application and generates the artwork and music. Editing and rendering work offline.

Set `PORT` to choose another port and `DATA_DIR` to change the database and file location. Keep the entire data directory together. Projects share a media library. This is an unauthenticated application for a trusted network.

## Editing

On first opening an empty workspace, Forma creates an editable landscape sequence. Open the folder beside the project name to create an empty project, duplicate a cut or switch projects.

- Click an asset to append it, drag it onto a track, or right-click it for more options. Use Layers to place a picture over video. Drag an overlay or title in the viewer. Double-click a title to type directly on the picture.
- Drag clip edges to trim. Drag a video across another clip to reorder. Hold Alt to bypass snapping. Drag the divider above the timeline to resize it.
- Space plays or pauses. Left and right step by frame. Shift with either arrow jumps between edit points. S splits, I and O trim to the playhead, and Shift with Delete closes the gap on that track. The keyboard button lists more shortcuts.
- Import SRT or WebVTT in Text. Export SRT to save all titles as subtitles. MP4 exports burn in the visible text.
- Export takes a saved snapshot. The history button opens progress, cancellation and downloads. Interrupted unfinished jobs render again after startup.
- The server checks project versions. A conflicting browser save creates a separate copy. The browser also stores a draft while saving. Undo history lasts for the current editing session.

## Tests

After setup, run `npm test`. Tests create temporary data directories here, use free ports and launch the installed Chrome in headless mode. They generate video and audio fixtures, exercise the API and editor, and decode exported frames and audio.

## Implementation

The browser uses Canvas 2D and Web Audio, with FFmpeg fallback proxies for media it cannot decode directly. SQLite stores metadata, projects, immutable snapshots and job state. Sources remain on disk while any export still needs them. Two exports can run concurrently. FFmpeg builds the video from frame-counted segments and mixes sound against a project-length stereo clock. The preview and export share title drawing code.

Real-time playback depends on browser decoding and available memory. Large sources may take time to proxy. Export cost and open input count grow with the number of clips. The editor does not provide collaborative live cursors, motion tracking or automatic speech transcription.
