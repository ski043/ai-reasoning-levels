# Reelroom

Run `./setup.sh` once and `./start.sh` to launch. Open http://localhost:3000 in a desktop browser. Set `PORT` and `DATA_DIR` to override the port and storage location. The default storage directory is `./data`. The app uses the local Node runtime, FFmpeg and FFprobe. Setup installs the JavaScript packages and bundles the UI, fonts and icons locally.

## Editing

- Drop files into the library to import them, or onto the timeline to place them at a specific time. Click a thumbnail to preview a source, set in and out points, add audio only, or place an overlay at the playhead. The plus button appends an entire shot.
- Drag a clip to move it. Drop it onto another shot to reorder. Drag either edge to trim. Hold Alt to bypass snapping. Use the numeric inspector for precise times.
- Double-click a title in the preview to type, or drag it to reposition. The Text panel can import timed SRT and WebVTT cues. Its SRT download includes all titles. Exports burn titles into the picture.
- Click open space in the timeline to return to project settings. Drag the horizontal divider above the timeline to resize it. Press ? for keyboard shortcuts.
- Click the folder in the header to manage projects. Saves use optimistic version checks. A conflict offers to preserve the local edit as a separate project.
- Export queues a server-side snapshot. The export dialog shows progress and previous downloads for the project. Closing the page leaves rendering active.

## Development

Run `npm run build` after changing client code and restart the server after changing server code. Run `npm test` after building. The tests generate synthetic fixtures in the tests directory, start servers on free ports, drive installed Chrome with Playwright, and check MP4 output with FFmpeg and FFprobe.

SQLite stores project versions, media metadata and export snapshots. The data directory also holds originals, derived previews and finished videos. Back up the whole directory with the server stopped. A restarted server rerenders unfinished snapshots. Two exports can run simultaneously. This is a shared, unauthenticated workspace. All connected users can view and edit its contents.
