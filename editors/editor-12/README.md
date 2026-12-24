# Forma

A desktop browser video editor with local storage and server-side MP4 rendering. Run these commands from the project folder on the supplied machine.

```sh
./setup.sh
./start.sh
```

Open [localhost on port 3000](http://localhost:3000/). Set `PORT` to change the port and `DATA_DIR` to choose the data folder. Both relative paths and the default `./data` are relative to the project folder. Once setup finishes the editor works offline. It uses the installed Node.js, FFmpeg and ffprobe. Tests use the installed Google Chrome.

On the first visit to an empty workspace, the editor opens **Wild Horizons**, an editable project made with the original artwork and music in this repository. The API starts empty. Use the project name in the top bar to create a blank project, open an existing one, or save a copy. Project settings include resolution, format, frame rate and name.

## Editing

- Drop files in the library to import them, or drop several files onto a track to insert them together. Hover over video thumbnails to skim. Click a source to preview it and set in and out points with **I** and **O**. Double-click it to append the full file.
- Drag clip edges to trim. Hold **Shift** to ripple a trim or to slip the source inside a shot. Hold **Alt** to bypass snapping. Right-click clips for track, audio and transition actions. Drag the separator above the timeline to change its height.
- Press **T** to create a title. Double-click its text on the picture to type, drag to place it and use its corners to resize it. Import SRT and WebVTT files under Captions. Each cue becomes a styled, editable title. Download the project's titles as SRT from the same panel.
- Add another angle or logo with **Overlay** in the source window. Set volume, fades, speed, color and framing in the inspector. Record narration under Audio using a microphone on localhost or HTTPS.
- Use **Space** for playback, arrow keys for frame stepping, **S** for splitting and **M** for markers. Press **?** for the shortcut list. Monitor volume and safe area guides only affect the viewer.
- Projects autosave. If someone else saves a newer revision, save your pending edits as a separate copy. Exports use a fixed snapshot. Reopen Export to check progress or download completed files, including after a restart.

## Implementation

React and TypeScript power the workspace. Canvas and Web Audio compose the preview. Browser and server share transition timing and title layout. Express streams uploads into the data folder and serves byte ranges. SQLite uses a write-ahead log and transactional version checks. Original files are retained for the lifetime of referencing projects and queued or running exports. Preview conversions, filmstrips and waveforms are generated on demand and cached. FFmpeg renders the original sources into H.264 video with AAC audio. Interrupted jobs restart automatically and preserve their highest recorded progress.

This is a shared, unauthenticated workspace as specified. Use it on a trusted machine or network. Use one server process per data folder. Stop it before copying that whole folder for backup.

Run `npm test` after setup to exercise the HTTP API, generated-media render checks, project recovery, caption round trips and desktop browser workflows. Each integration test uses a disposable data folder and an automatically assigned port.

The separate `node tests/upload-limit.mjs` check streams a valid MP4 padded to exactly 2 GiB, reads its final bytes using a range request and removes it. Allow at least 2 GiB of free space.
