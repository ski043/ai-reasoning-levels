# Rivet

A desktop browser video editor with a local Node server. Run `./setup.sh` once, then `./start.sh`. Setup downloads the locked npm dependencies, builds the client with Vite and generates an original set of illustrated shots and music. Runtime uses no remote services. Use the Node 26 and FFmpeg 8 toolchain on this machine.

The server listens on `PORT` (default 3000) and uses `DATA_DIR` (default `./data`). The first visit to an empty library opens an editable short film. Use **New project** to start with an empty timeline. The project name opens a list of projects. Each project has a shareable local URL of the form `/?project={id}`.

## Editing

- Drag files into Media or directly onto a track. Click a thumbnail to watch the source and mark in and out points. Its plus button appends the file. Right-click for audio-only, overlay and original-file options.
- Drag a shot across another shot to reorder. Drag the edges to trim. Double-click a gap in the main video row to close it. Use the magnet to snap or hold Option / Alt to bypass snapping.
- Click the ruler to seek. Click the orange timecode to enter a time in seconds or hours, minutes, seconds and frames. Use the arrow keys for frame and edit navigation. Press **?** for the shortcut list.
- Drag text or images in the viewer. Double-click text for direct editing. The diamond beside Position adds a keyframe. Move the playhead and drag the object to add another. For titles, Position is under Layout.
- Audio files can overlap. Use the Audio tab of a video clip to detach its sound. Monitor volume only affects playback. Clip levels and track mute buttons affect the exported mix.
- Captions accepts SRT and WebVTT. Imported cues are editable titles. Exports include them in the picture, and the caption panel can also download SRT.
- The horizontal divider resizes the timeline. Double-click it to reset. Export history includes previous downloads and in-progress jobs, even after a restart.

## Storage and rendering

SQLite in WAL mode holds media metadata, versioned project documents and queued export snapshots. The server streams uploads into staging and publishes the original only after a probe and decode check. Original files are retained while any active export needs them. Preview derivatives, including short-GOP video proxies, thumbnails and waveform peaks, can be regenerated from originals.

An export uses FFmpeg on the server. It renders groups of clips at project frame boundaries, mixes stereo audio at 48 kHz and muxes H.264 with a single AAC encode. A job interrupted by shutdown is requeued and rendered again from its snapshot. Completed MP4s are published by rename. The browser and server use shared timeline math, title drawing and bundled fonts. The editor journals edits locally before saving via version-checked PUT requests. If another session changes the same version first, the editor saves a separate recovered project.

Use a single server process per data directory. As specified, there is no authentication. Anyone with access to the port can view and modify the shared library. Keep the service on a trusted network. To back up the installation, stop the server and copy the whole data directory.

## Tests

After setup, `npm test` runs the generated-media API suite and a Chrome test through Playwright. These start isolated servers on OS-assigned ports, use temporary data directories under the working folder, and remove them on exit.
