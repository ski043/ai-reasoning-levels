# Cutline

Cutline is a local desktop-browser video editor. It uses React, Canvas 2D and Web Audio in the browser, with Node.js, SQLite, FFmpeg and ffprobe on the server. It runs offline after setup.

## Start

Run these commands in the project directory.

```sh
./setup.sh
./start.sh
```

Open http://localhost:3000 in a current desktop Chrome. Set `PORT` to change the port and `DATA_DIR` to change the data directory, which defaults to `./data`. The scripts use the installed Node.js with built-in SQLite, npm and the installed FFmpeg tools. The server has no authentication. Everyone with access shares the same projects and media.

The first browser visit to a completely empty library opens **Into the Wild**, an editable 30-second film made from six original landscape animations and an instrumental score. The media are bundled with the app. A fresh server has no API records until a client writes to it.

## Edit

- Click the project name to create, duplicate, open or delete a project. The gear opens the canvas size, frame rate and project name.
- Import files or drop them on a track. The first imported file starts an empty edit. Click a thumbnail to preview and mark source in and out points. Use its plus button to append it, or add an overlay from the preview.
- Drag clips and trim their edges. Drag a white dot at the top of a clip to set a fade. Right-click for clip actions. Use the plus beside the ruler to add tracks. Drag the divider above the timeline to resize it.
- Use the Text panel for titles. Double-click text on the picture to type, drag it to reposition, or use its corners to resize. Press Enter to finish or Shift+Enter for a new line.
- Use Captions to import SRT or VTT files, create timed lines, or download SRT. Visible captions are burned into the MP4.
- Use the Audio panel to add music, reuse a video's soundtrack or record narration. Recording requires microphone permission and localhost or HTTPS. The speaker beside the player changes monitoring only.
- Use the Video inspector for crop, framing, motion, flips, rotation and opacity. Set separate start and end positions under Motion. Use Color for adjustments and Speed for retiming.
- Select the first of two touching video clips to apply a transition. A cross dissolve uses an editable overlay and shortens the main video sequence by the overlap. Independent titles and music keep their original timing.
- Press **?** to see the keyboard shortcuts. Space toggles playback, the arrow keys step frames or jump between cuts, S splits, Shift+Backspace ripple deletes and Shift+Z fits the timeline.
- Export opens the render queue. You can close the dialog, keep editing, and return to download the finished MP4.

## Storage and recovery

The server streams uploads to a temporary file, checks the streams and decodes source samples before publishing a media item. It stores immutable originals, disposable preview files, SQLite records, render scratch files and MP4s under the chosen data directory. Stop the server before copying the entire directory for backup.

Each edit has an immediate browser draft and a versioned server save. A conflict creates a recovered copy. The server snapshots projects and retains source files for queued and running jobs, even if their library entries are deleted. Interrupted exports rerender automatically at startup. Progress retains its previous high-water mark. Two exports can run concurrently.

Preview proxies and waveform data are generated on demand. An incompatible codec or large phone video may need time to transcode before first playback. Export uses the original files. Codec support depends on the local FFmpeg build.

## Tests

```sh
npm test
npm run test:browser
```

Both suites use generated fixtures, isolated data directories and dynamically assigned ports. The browser test uses an installed Chrome with a synthetic audio stream. The API suite checks decoded frames and sound, media ranges, concurrent saves, cancellation, snapshot retention and restart recovery.

The optional artwork generator is in `scripts/landscapes.mjs`. Setup uses the finished assets and does not regenerate them.

The optional `node tests/large.mjs` check streams a generated 2 GiB WAV upload and verifies the last bytes. It needs at least 2 GiB of free space for the temporary upload.
