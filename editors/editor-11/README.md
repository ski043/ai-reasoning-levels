# Vela

Vela is a desktop browser video editor. Run these commands from the application folder.

```sh
./setup.sh
./start.sh
```

Open [localhost on port 3000](http://localhost:3000/). Set `PORT` and `DATA_DIR` before starting to choose a different port or storage folder. The default data folder is `./data`. Setup uses npm and the lockfile. The built app works offline with the installed Node.js, FFmpeg and ffprobe. Development and verification used Node.js 26 and FFmpeg 8.1.

The editor opens an editable landscape film on the first visit to an empty workspace. Choose **New project** for a blank timeline. The project picker opens saved edits, duplicates them, or creates a new copy of the sample. You can also open a project directly with `/?project={id}`. Media and exports are shared across projects on the same server. The API has no login.

## Editing

- Drop files into the library to import them, or onto a timeline track to place them. Click a thumbnail to preview its source. Hover for the add button and file menu.
- Drag a shot onto another to reorder. Drag the edges to trim, or the small top handles to fade. Hold Alt to bypass snapping. Use **G** to remove gaps from the main video track.
- Choose the incoming shot at an adjoining cut for a dissolve, push, or dip. A dissolve or push continues the outgoing shot into the transition, holding its last frame if necessary.
- Drag text, graphics, and overlays on the picture. Double-click text to edit it, or drag a corner handle to resize. Import timed SRT or WebVTT captions in **Captions**.
- Right-click a clip to duplicate, disable, detach audio, or ripple delete. Audio can overlap. The preview speaker only silences monitoring. Track and clip mute controls affect export.
- Click the timecode to jump, drag the divider to resize the timeline, and press **?** for keyboard shortcuts.
- Set output dimensions and frame rate by clicking the project name. **Export** saves pending edits and starts a server render when you choose **Export MP4**. You can keep editing, cancel a render, and download completed files from export history.

## Storage and rendering

SQLite in WAL mode stores project versions, media metadata, and export snapshots. Uploaded originals and completed MP4s are published through file renames after being written to staging. Deleted sources remain available to unfinished exports. Restarting with the same data folder requeues interrupted jobs. Progress is retained, although encoding can repeat earlier work. Run one server process per data folder. Stop it before copying the entire folder for a backup.

The editor writes a temporary local draft before autosaving to the API. A conflicting project version produces a recovered copy. Undo history is held in the current tab. The canvas preview uses browser video decoding and Web Audio. FFmpeg handles export from the original files, using shared edit decisions and title layout. Non-native formats can take time to prepare for the first preview. Large projects are partitioned at frame boundaries to limit simultaneously open decoders.

## Verification

```sh
npm run check
npm test
node tests/large-upload.mjs
```

The tests use isolated folders under `.work` and OS-assigned ports. The last command is optional and needs about 2 GiB of free space. Source files for the original sample animations and music are in `art/`. Their rendered media is bundled in `public/studio/`.
