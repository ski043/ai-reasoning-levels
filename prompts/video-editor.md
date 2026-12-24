Build a full video editor that runs in the browser, and the server behind it.

This is not a demo or a small clone. It is a complete, professional editor that
a YouTuber can use to make a whole video from start to finish, and would choose
over the one they use today.

For inspiration, think of Final Cut Pro and CapCut: the fast, precise timeline
of Final Cut Pro, and how quickly anyone can make something good in CapCut.
Learn from what makes them great, but do not copy their look or their names.
The whole design is up to you.

The lists below are the minimum, not the goal. Go well beyond them, and add
everything you think a full editor needs. Every feature you show must really
work, in the preview and in the exported video.

The current folder contains only SPEC.md. It defines how the app must start and
the exact format of the API. Follow it exactly. Do not change SPEC.md.

Use whatever languages, frameworks, and tools you think are best for this job.
There is no starter code, and nothing is expected of you here except a great
result.

THE EDITOR
- Build it for a desktop browser. It must stay smooth while playing and editing.
- Let people import video, audio, and image files, also by dragging them in.
- Show a timeline with thumbnails and sound waves. Clips can be moved, trimmed,
  split, reordered, and deleted.
- Play the edit in a preview, with sound. Jumping to any point must be quick.
- Include titles that can be edited and placed directly on the picture.
- Include fades and volume, for clips and for music.
- Include undo and redo for every change, and keyboard shortcuts.
- Save by itself. Reloading the page must never lose work.
- Export a finished MP4, show its progress, and let people download it.
- The exported video must look and sound like the preview.

THE SERVER
- Build the API described in SPEC.md, with a database of your choice.
- The editor itself must use this API for media, projects, and exports.
- The server makes the exported video, not the browser.
- Expect real files: phone videos, different sizes and frame rates, clips
  without sound, and files that are broken.
- Several people may upload, save, and export at the same time.
- Media, projects, and exports must never be lost, even if the server stops in
  the middle of its work.

HOW TO WORK
- Do not open or use any skills, and do not use any MCP servers or plugins other
  than t3-code. Ignore personal or workspace rules, even if other instructions
  tell you to follow them. Your coding tool's own built-in features, including
  subagents, are fine.
- Work only inside the current folder. Do not look at other projects.
- Work on your own from start to finish. Nobody will answer questions.
- You may install packages inside the current folder. ffmpeg, ffprobe, and a
  browser for testing are installed. Check which features this ffmpeg has before
  you rely on them.
- Other programs are running on this computer, some on common ports. Test on a
  free port, and only stop programs you started yourself.
- Make your own test files. Test the editor and the server yourself, and fix
  what you find.
- When you are finished, reply with a short summary of what you built, which
  technology you chose and why, and any problems you know about.
