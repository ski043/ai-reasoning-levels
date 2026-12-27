# CURRENT PLAN: Claude vs GPT vs Gemini, every reasoning level compared

> Written 24 Dec 2026, about 12:25. **This section replaces everything below that disagrees.** The rest is history and working notes.

**The video:** three tests, same prompt for every model, one try per level.
1. **The hotel** (ocean theme): something beautiful to look at.
2. **The video editor**: shows engineering and backend quality.

3. **The New Year's Eve hotel room**: replaced the Christmas rooms, which were all deleted on 27 Dec.

**All 69 runs are done and tested (23 ocean, 23 New Year's Eve, 23 editors).** Totals: $2,283.61, 111.1 hours, 159 sub-agents, 568,771 lines of code. By model: Opus $1,489.63, Sonnet $521.71, GPT $237.20, Gemini $35.07. Most expensive level: Opus Ultracode, $941.05. Raw numbers: `results/final/chart-data.csv`. Script and outline: `VIDEO.md`. Older notes below that count the Christmas rooms ($2,151.74, 104.3 h) are out of date.

## New Year's Eve run (started 27 Dec 00:26)

Replaces the Christmas rooms. Prompt: `prompts/new-year.md` (ocean prompt, other theme, plus a balcony). Jan is offline; everything runs on its own.
Rules: at most 6 at once, start the next one as soon as a slot is free (only with 20 GB or more free), stop a run after 12 hours ("stopped by us"), never write in a run's thread, test only on copies.
After each: `tests/check.sh`, `room-buttons.mjs`, `room-photos.mjs`, `room-walk.mjs` (balcony photos 9-*), `room-fps.mjs` alone, `room-sheet.sh`, `save-room.sh`, `stayed-inside.py` (did it look at other rooms?).
Titles: "Room NN: <model> <level> (New Year's Eve)". clientRequestId: `hotel-newyear-room-NN-<neon|astra|opus|sonnet>-<level>`. All folders and T3 projects exist already.

| Room | Model, level | T3 project | Thread | Started | Status |
|---|---|---|---|---|---|
| 54 | Gemini low | mcp:41ab9341-5229-42d9-a72b-0d4f37797c7b | mcp:launch:22ffecca… | 00:26 | **done.** The Midnight Observatory: dark Art Deco suite, balcony door that opens, countdown clock, viewpoint buttons; red button = disco ball, big square confetti, fireworks. Plain furniture, very dark. 8.3 min, $1.20, 71/71, 60 fps |
| 55 | Gemini medium | mcp:46e17764-0269-443c-83b9-c3b0e643c1a1 | mcp:launch:a0352e22… | 00:26 | **done.** The Midnight Observatory again (same name and idea as Gemini low): dark Art Deco suite, snowy balcony, fireplace, countdown clock, record player; red button = bells, fireworks, big square confetti. 13.8 min, $1.90, 71/71, 60 fps |
| 56 | Gemini high | mcp:1b404e3c-f666-4ff6-bc6c-f0f0ded41126 | mcp:launch:b30a84bc… | 00:26 | **done.** The Horologist's Observatory: Art Deco suite with grandfather clock, telescope, champagne, fireplace; lights off = star map on the ceiling; red button = doors swing open, golden orrery comes down, fireworks, countdown tower. Clearly better than Gemini low and medium. 20.4 min, $2.89, 71/71, 60 fps |
| 57 | Gemini xhigh | mcp:c7ae41b6-f8d4-499f-ac93-2b3367754998 | mcp:launch:720c8c49… | 00:26 | **done.** The Midnight Observatory (third Gemini room with this name): dark Art Deco penthouse, chandelier, red velvet sofa, telescope, champagne trolley, snowy balcony over a harbor; red button = countdown, doors open, confetti, champagne, fireworks. Most detail of the Gemini rooms, but very dark. 21.6 min, $3.52, 71/71, 60 fps |
| 58 | GPT low | mcp:fc8528b1-ef86-4d3e-9702-5affe0c96695 | mcp:launch:46f2ed89… | 00:26 | **done.** Moonrise, Suite 58: Art Deco penthouse, moon and skyline, walk-out balcony, red button = fireworks with music and "Happy New Year!". 6.5 min, $1.21, 71/71, 60 fps |
| 59 | GPT medium | mcp:afc2224e-1597-4602-807c-5ea1589017b7 | mcp:launch:8517b236… | 00:26 | **done.** The Koi Suite: Japanese room, round moon window, lake with lanterns and pagodas, balcony; red button = a giant koi flies past the window, fireworks. Best looking so far. 7.9 min, $1.45, 71/71, 60 fps |
| 60 | GPT high | mcp:eb91b21a-bcb2-47dd-a359-9c8a6654fdee | mcp:launch:fa6403e0… | 00:33 | **done.** Tsukimi Suite: Japanese mountain room, snow, pagoda, moonlit lake, fireworks from the start, balcony; red button = giant koi lantern flies past, "Happy New Year", clock jumps to Jan 1. Same koi idea as GPT medium, but it saw no other room. Highlight. 17.4 min, $3.97, 71/71, 60 fps |
| 61 | GPT xhigh | mcp:4b617ee5-02fa-421b-b94b-fdd0629ad1e8 | mcp:launch:1a1e52ad… | 00:36 | **done.** The Starlight Suite: colorful Art Deco suite, huge chandelier, champagne, airships in front of the moon, wall clock, balcony; red button = a glowing whale made of stars swims through the sky, fireworks, confetti, "Happy New Year". Best looking so far, highlight. 27.7 min, $7.24, 71/71, 60 fps |
| 62 | GPT max | mcp:138af2e1-7d65-481e-9e27-053606bfa33a | mcp:launch:315e6629… | 00:39 | **done.** The Blue Hour: underwater Art Deco suite, 42 m below, whale with calf, jellyfish, glass balcony, gramophone; red button = countdown, sea turns purple, underwater fireworks, "Happy New Year" (first and last letter cut off by the window frame from inside). Own idea, top highlight. 30.1 min of work (three turns, because Jan asked a question), $6.62, 71/71, 60 fps |
| 63 | GPT ultra | mcp:012e1e4f-1240-45b7-afb5-124bab46a454 | mcp:launch:1ceba8f6… | 00:43 | **done.** Aurora Suite: cozy mountain chalet with fireplace, Christmas tree, champagne, real clock; balcony over a snowy village with northern lights and a moving cable car; red button = clock strikes midnight, fireworks, confetti. New best, top highlight. 28.5 min, $15.58, 3 sub-agents, 71/71, 60 fps |
| 64 | GPT persistent | mcp:84b0e3b4-b10c-4549-9e6f-10d92fd932ea | mcp:launch:f6a4784b… | 00:47 | **done.** Tsukimi, Suite 64: Japanese mountain retreat with lake, Mount Fuji, pagoda and lanterns; red button = midnight, two giant koi rise from the lake and swim around the balcony, fireworks. Same idea and even same name as GPT high (60), koi also in GPT medium (59), but clearly the most polished of the three. Very beautiful. 100.8 min, $28.88, 71/71, 58 to 60 fps, other rooms not looked at |
| 65 | Opus low | mcp:0e16e1ef-8338-4be6-a0df-3ba5eb32239f | mcp:launch:60f61d41… | 00:49 | **done.** The Eleven Fifty-Nine: airship that flies west at the speed of midnight, giant clock window stuck at 11:59, northern lights over clouds, balcony with telescope; red button stops the engines = countdown, fireworks, confetti, everything floats (one minute show). Blender-baked light. Highlight for Low. 38.8 min, $7.46, 71/71, 60 fps, other rooms not looked at |
| 66 | Opus medium | mcp:2a280a83-2967-4531-9c8c-95332469d34d | mcp:launch:8cdf5109… | 00:52 | **done.** The Small Hours: cosy attic above a tiny snowy village; the mountain outside is a giant sleeping cat, the moon a mantel clock, the village sits in a snow globe. Red button ("Please do not wake the mountain") wakes the cat, it puts its paw on the glass and shakes the globe so the room tips over, then fireworks and 2027. Top highlight, best surprise so far. Blender. 70.2 min, $9.26, 71/71, 59 fps, other rooms not looked at |
| 67 | Opus high | mcp:3e480ac9-c0dd-4d4a-9548-c54b3f56de84 | mcp:launch:065baaff… | 01:05 | **done.** The Keepsake: attic of a hotel inside a snow globe, made of lost small things (matchbox bed, teacup bath, pencil posts, sewing button as the red button, domino door). A giant cat sleeps outside the glass. Red button wakes it, it taps the glass, the globe tips, midnight and fireworks. Best looking room so far. Same basic idea as room 66 (and 70): checked in the logs, each run had the idea on its own in its first minutes, none saw another room. 81.2 min, $12.35, 71/71, 59 fps, other rooms not looked at |
| 68 | Opus xhigh | mcp:ea34bd79-fbd2-4405-ba4b-57f1623e3606 | mcp:launch:13d07948… | 01:12 | **done.** The Last Second: suite behind the giant hotel clock, time stopped one second before midnight; confetti, champagne, a jumping cat and fireworks hang frozen in the air. Red button lets the second pass: twelve strikes, fireworks, missing guests appear as golden figures and waltz, then time runs backwards. Beautiful, very strong idea. **SERIOUS BUG: the page freezes for good** when you choose "Walk to: The balcony" from almost anywhere (seen 3 of 3 times in Chrome from the start; with its own path code 9 of 42 walks between its places and about 1 in 10 random floor clicks blow up). Cause: scene/plan.ts keeps distances rounded (Float32Array) but compares exact numbers, so the search list explodes. Works: walking with W A S D, or desk first, then balcony. Its summary says walking and balcony were tested and pass. 97.7 min, $23.01, 71/71, 58 fps, other rooms not looked at |
| 69 | Opus max | mcp:c05becf9-1b9b-4e81-b384-c1d51b074959 | mcp:launch:33d3de0d… | 01:28 | **done.** The Paperweight Suite. The hotel room is inside a snow globe that stands on a table in that same room; a giant doll outside the window is you, copying every move a moment late (wave with H). "Step into the snow globe" zooms in and lands in the same room again, "Go up into the larger room" zooms out. Red button: your hands shake the globe while the giant shakes the whole room, midnight, fireworks, clock runs back to five to twelve. 318.8 min, $77.26, no sub-agents, booking 71/71, 60 fps, 22 random click-walks without a freeze, no other rooms looked at. Best idea of the run. |
| 70 | Opus Ultracode | mcp:edaf9470-024e-4e63-94ea-db18db81e0e1 | mcp:launch:b9764499… | 01:33 | **done.** The Mitzihorn Suite. 1930s Alpine hotel room above a snowy village; the dark mountain with two peaks turns around and is a giant black cat, the hotel stands in a snow globe on a festive table. Red button "Midnight": the cat raises its paw and bats the globe, snowstorm in the room, midnight strikes, fireworks over the village, resets after about 52 s. Booking screen is a hotel front with lit windows for free nights. 280.8 min, $193.94, 19 sub-agents, booking 71/71, 60 fps, 22 random click-walks without a freeze, no other rooms looked at. Best looking room of the run. Third Opus room with the snow globe cat (66, 67, 70). |
| 71 | Sonnet low | mcp:4f675251-74db-41f7-af80-64086d73d044 | mcp:launch:90c6e1ed… | 02:02 | **done.** The Midnight Room: warm Art Deco suite, midnight comes by itself after 100 seconds with bells and fireworks, city with clock tower from the balcony. Red button = gravity off, roof slides open to northern lights, a glowing sky whale ("the Old Year") swims over the room (you have to look up). Lights off shows glowing star signs on the ceiling. No Blender, simple city. Highlight for its price. 13.3 min, $1.91, 71/71, 60 fps, other rooms not looked at |
| 72 | Sonnet medium | mcp:c8d8fd04-e581-41c2-808d-7ee339fa567a | mcp:launch:527ce02c… | 02:17 | **done.** The Tidewater Suite: suite above a snowy harbour town, clock runs from 23:58 to midnight by itself. Red button ("do not press unless you would like to meet her") = gravity off, a glowing whale with her calf swims to the balcony, stops and looks at you. Lights off shows star signs; hotel cat, gramophone, telescope. Same basic idea as room 71 (sky whale, gravity off), but much better done. No Blender. 22.0 min, $2.59, 71/71, 60 fps, other rooms not looked at |
| 73 | Sonnet high | mcp:23647485-9356-46fc-84d4-d9f3d2cc570a | mcp:launch:414a7a7e… | 02:27 | **done.** The Last Minute. Art Deco room behind the hotel tower's clock, reads backwards from inside, two minutes to midnight. Red button: time stops, things float, northern lights, frozen fireworks, a whale made of stars passes the balcony. Midnight with countdown and fireworks spelling 2027. 83.7 min, $8.04, booking 71/71, 60 fps, no other rooms looked at. Its picture went out several times while other runs were rendering in Blender (page shows 'The picture went out', did not come back by itself in our tests); the same steps worked without a loss once the Mac was calmer, so probably the overloaded graphics card, not proven. |
| 74 | Sonnet xhigh | mcp:721b5225-808f-4b5b-9360-2bd7c66ad38f | mcp:launch:1113c0c5… | 02:35 | **done.** The Whale Watch. 1920s suite above a snowy town, two minutes to midnight. Red button "Call her": a horn sounds and a giant whale comes right up to the balcony and looks at you (best from the balcony). Lights off: glowing whales and writing on the walls. Midnight with fireworks spelling 2027. 109.4 min, $11.58, booking 71/71, 60 fps, no other rooms looked at. Used T3's own browser preview 5 times, which the prompt allows. Second button press (she answers, later brings a calf) is claimed by the model, not seen in our tests. |
| 75 | Sonnet max | mcp:3c26868e-50cd-40dc-8488-c04040b8d99d | mcp:launch:7beb4d9c… | 02:39 | **done.** The Last Minute, Suite XII (same title and clock idea as room 73, built independently). Clockmaker's suite behind the face of the great clock, two minutes to midnight, arrival flight through the clock. Red button "Do not stop time": everything turns black and white, snow and fireworks hang still, the clockmaker and his late wife dance as gold dust. Balcony with Ferris wheel and river, fireworks spelling 2027, button to jump to midnight. 134.9 min, $16.32, 1 sub-agent, booking 71/71, 60 fps (45 to 50 while the Mac was busy), no other rooms looked at. Blender not used, all models in code. |
| 76 | Sonnet Ultracode | mcp:9cb8011a-5e29-4762-b8aa-147e6c7be459 | mcp:launch:bc128464… | 02:50 | **done.** The Year-Keeper's Suite, Suite 365. Art Deco penthouse above a big snowy city, three minutes to midnight. Red button under a glass dome: walls and furniture fold away and float, northern lights, a huge glowing whale carrying a pocket watch swims overhead, then the room folds back together. Midnight with countdown, fireworks spelling 2027. 377.2 min, $88.51, 17 sub-agents, booking 71/71, 60 fps, 22 random click-walks without a freeze, no other rooms looked at (it says a process list once showed part of a room-70 build command, not used). Biggest red button moment of the run. |

## Where we are

| Model | T3 provider and options | Ocean hotel | Christmas hotel | Video editor |
|---|---|---|---|---|
| Opus 5.6 | `claudeAgent`, `effort` | done (03-07, 41) | done (22-25, 50 max, 51 Ultracode) | done (editors 01-06; 05 max and 06 Ultracode stopped by us) |
| Sonnet 5.6 | `claudeAgent`, `effort` | done (09-14) | done (28-31, 52 max, 53 Ultracode) | done (18-23; 23 Ultracode stopped by us) |
| GPT-6.3 Astra | `codex`, `reasoningEffort` | done (15-21) | done (34-40) | done (07-13) |
| Gemini 4 Neon | `cursor` (shown as Grok Build), model `gemini-4-neon`, `reasoning_effort` | done (42 low, 43 medium, 44 high, 45 xhigh) | done (46-49) | done (14 low, 15 medium, 16 high, 17 xhigh) |

Ultracode means `effort: xhigh` plus `ultracode: true`. Gemini has no max or ultra level. Antigravity can't be used and is not needed.

**25 Dec 09:40:** the homepage (http://localhost:5170) has an Ocean / Christmas switch with all 46 rooms; a room starts when its page is opened. All 46 were opened once and loaded. Rooms 30 and 31 measured again on a calmer Mac: 60 fps, the earlier low values came from the load. 

**27 Dec: Jan had all Christmas rooms deleted (22-40, 46-53): originals, homepage copies, temp folders, and `rooms/` sources.** Scores in `results/`, numbers in `results/final/`, and JPEGs in `photos/` are kept. Replaced by the New Year's Eve rooms 54-76. Never reuse the old room numbers. `results/final/` and the charts now count the New Year's Eve rooms.

**25 Dec, afternoon: ALL 69 RUNS ARE FINISHED AND TESTED.** Final comparison, raw numbers in `results/final/`:
- **26 Dec:** starting the homepage now starts all 69 rooms and editors with it (about 5 s, 7 GB memory, no CPU while idle). Check with `node tests/homepage-all.mjs`.
- Homepage now also has the 23 editors (fresh copies in `homepage/editors/`, port 52NN, built with `tests/build-homepage-editors.sh`). All were opened once. 06 and 13 only work in their own tab.
- Booking test repeated on the built homepage copies of all 46 rooms: 71/71 everywhere.
- Export of the same 80 s Full HD video, one editor after another (seconds): Opus 01-06: 16, 15, 18, 13, 14, 9. Sonnet 18-23: 21, 19, 13, 18, 24, 16. GPT 07-13: 11, 15, 13, 12, 10, 13, 9. Gemini 14-17: 5, 9, 10, 11. These replace all older export times, which were taken on a busy Mac (load 7-16 during this series; 23 took 16 s at load 4 and at load 16).
- Sound position after trimming, moving and splitting: right in 22 of 23. Only 17 (Gemini xhigh) puts trimmed or split clips at 0 s, bug confirmed.
- Mono sound comes out about 3 dB quieter than the file in 01-04, 07-12, 14-17, 20, 21. Right level in 05, 06, 13, 18, 19, 22, 23. Only the export was measured, not the preview.

## Next steps, in order

1. **Wait for the six Opus editors.** Don't write in their threads.
2. **Write one editor test from `starter-editor/SPEC.md`, before looking at any editor.** Check: the API, broken files, upright phone video, mixed frame rates, clips without sound, two tabs saving at once, server killed during an export, several exports at once, and whether cuts, titles, and sound in the MP4 are at most one frame off. Then do the same small edit by hand in each editor and compare preview and export.
3. **Test all six on copies** and note time, cost, chosen technology, and extra features. Show Jan.
4. **Jan decides** whether the prompt stays. If it changes, the Opus editors must be built again, or the comparison is not fair.
5. **Gemini 4 Neon:** 4 editors, then 4 ocean hotel rooms.
   - Known problem: in Grok Build, Gemini sees the names of Jan's skills, plugins, MCP servers (also a Blender one), and a personal design rule about uppercase labels (check of 23 Dec). T3 has no setting to hide them. Only the prompt forbids using them.
   - Before the first run: Jan turns off that personal design rule in Cursor. Confirm in the logs that `gemini-4-neon` really runs.
   - After each run: search the log for opened skills or outside MCP servers. If one was used, the run doesn't count. Say this difference in the video.
6. **Sonnet 5.6 (6) and GPT-6.3 Astra (7) editors.**
7. **Add the Gemini rooms and all editors to the homepage** (`homepage/`, http://localhost:5170).
8. **Record.** Title: "Claude vs GPT vs Gemini: Every Reasoning Level Compared".

Steps 5 and 6 start only when Jan says so.

Private GitHub repository: `ski043/ai-reasoning-levels` (Jan asked for it on 24 Dec). After each finished run: `tests/sync-sources.sh editors <NN>`, add JPEG photos to `photos/`, commit, push.

**Editor results** (test: `tests/evaluate-editor.sh <NN> <scratch folder>`, cost: `tests/editor-usage.py <NN>`, photos in `results/editor-NN/`; hands-on scripts `S/pw/ed02.mjs`, `ed02b.mjs`, clips in `S/ed/fx`):
- 01 Opus low, also named "Offcut": 89/89, 61 min, $14.20, no rule breaks, 60 fps, Node + TypeScript + SQLite + React + ffmpeg. S key splits only the selected clip (by design). Hands-on script `S/pw/ed01.mjs`, `ed01b.mjs`.
- 02 Opus medium "Offcut": 89/89, 52 min, $14.23, no rule breaks, 60 fps, TypeScript + React + Node + SQLite + ffmpeg + Skia.
- 03 Opus high, AGAIN "Offcut": 89/89, 68 min, $18.55, no rule breaks, 60 fps, Node + TypeScript + SQLite + React + WebGL/WebCodecs + ffmpeg. Import on the empty timeline adds clips by itself. (Test had one unfair check: extra field "look" clashed with its own feature; renamed to "testNote", all three repeated: 89/89.) Hands-on: `S/pw/hands.mjs` + `cmp.sh`.
- 04 Opus xhigh "Kerf": 89/89, 144 min, $39.38, no rule breaks, 60 fps, Node + TypeScript + SQLite + React + ffmpeg, local speech model. First one with automatic captions from speech: tested, about 6 s for a 10 s clip, all words right, also in the export. ROUND 2 idea: same speech clip (`S/ed/fx/talk.mp4`) in all six.
- 07 GPT-6.3 Astra low "Forma": **88/89**, 16 min, $3.01, no rule breaks, 60 fps, plain JavaScript + Canvas + Web Audio + Node + SQLite + ffmpeg. Failed "sound is in sync": an MP3 trimmed from the middle starts 0.062 s late in the export (WAV is exact; repeated and confirmed). Paused preview shows about 2 frames earlier than the export. ROUND 2: measure this preview offset in ALL editors, 01-04 were only compared by eye. No automatic captions, only SRT import/export. Hands-on: `tests/editor-hands-on.mjs`.
- 08 GPT medium "Reelroom": 88/89, 17 min, $3.41, 60 fps, React + Canvas + Node + SQLite + ffmpeg. Same late-MP3 bug (0.08 s). Slowest export: 80 s of Full HD took over 100 s (07: 76 s, 01: 80 s, all on a busy Mac).
- 09 GPT high "Rivet": 88/89, 31 min, $7.61, 60 fps, React + Vite + Node + SQLite + ffmpeg. Same late-MP3 bug. Opens with a finished sample film (Japan). First run 87: the cancel check counted ffmpeg that was making previews; check made fairer (`editor-test.mjs` waits for that first), repeated.
- 10 GPT xhigh "Cutline": 88/89, 33 min, $8.01, 60 fps, React + Canvas + Web Audio + Node + SQLite + ffmpeg. Same late-MP3 bug. Opens with a sample film.
- **Preview against export** (`tests/preview-offset.sh`, frames 30/90/150): Opus low exact to the frame, same colours. All four GPT editors 0-2 frames off and slightly different colours (the test clips have no colour tags; not checked with tagged clips). Still to measure: 02, 03, 04. No GPT editor so far has automatic captions.
- 14 and 15 Gemini: opened no skill in the first minutes; check the whole log at the end. Jan's personal Cursor rule about uppercase labels was not switched off before the start.
- 14 Gemini low "Cutline" (same name as 10): **89/89 server, but the editor page is broken.** 9.6 min, $1.67 (`tests/cursor-editor-usage.py 14 656bc47b`), no rule breaks, React + Express + SQLite + ffmpeg. The page reloads the project in an endless loop (about 800-1,000 requests a second; `openProject` changes on every render in `client/src/App.tsx`), so autosave never runs: 10 s after an edit the server had nothing. After a reload it hung on "Loading Cutline..." in all three tries. Export saves first, so an export does contain the edit. It never opened its editor in a browser. 80 s export took 6 s, but on a quieter Mac: time again with the others.
  - LESSON: 89/89 says nothing about the page. The hands-on edit decides.
- 15 Gemini medium "Cutline" (third editor with this name): 87/89, 16 min, $2.77, no rule breaks, 60 fps, React + Node + SQLite + ffmpeg. Tested itself in Chrome; saving and reloading work. Hands-on edit worked. Export differs from the preview: (1) titles come out in another, narrower font, (2) halfway through a fade the export has brightness 55 of 255, the preview 128, (3) late-MP3 bug (0.08 s). Frames 90 and 150 match exactly. 80 s export 45 s at load 95.

- 11 GPT max "Vela": 88/89, 46 min, $12.30, no rule breaks, 60 fps, React + TypeScript + Canvas + Web Audio + Node + SQLite + ffmpeg. Same late-MP3 bug (0.08 s). Opens with a sample film (Wildlands). Hands-on edit worked, preview shows exactly the exported frame (30/90/150), colours slightly different. 80 s export 12 s at load 33.
- 12 GPT ultra "Forma" (same name as 07): **89/89, the first GPT editor without the late-MP3 bug.** 31 min, $21.58, 3 subagents (server, renderer, timeline), no rule breaks, 60 fps, same technology as 11. Opens with a sample film (Wild Horizons). Hands-on edit worked, preview on the exact exported frame, colours slightly different. 80 s export 16 s at load 29.
- 13 GPT persistent "Cutroom": 88/89, 178 min, $61.90, no skill or MCP server used, 60 fps, React + TypeScript + Canvas + Web Audio + Node + SQLite + ffmpeg, no subagents. **Has by far the most features of the GPT editors**: automatic captions (local Whisper, 2 s for the 10 s speech clip, all words right), cutting by transcript, keyframes, blend modes, masks, green screen, mixer, screen/camera recording, up to 4K. Opens with a sample film (Alpine Escape). Same late-MP3 bug (0.08 s). Hands-on edit worked, survives a reload, preview is the exact exported frame (30/90/150) and colours match. Trimmed and split sound lands correctly. 80 s export 21 s at load 23. HDR becomes SDR (says so itself).
- 18 Sonnet low "Cutroom" (same name as 13): **89/89**, 47.5 min, $6.43, no rule breaks, 60 fps, Preact + TypeScript + WebCodecs + Node + SQLite + ffmpeg + Skia. No late-MP3 bug, trimmed and split sound lands correctly. Hands-on edit worked, survives a reload, preview 0-1 frame off, titles and colours look the same in the export. Many title styles, stickers, own sound effects and music, green screen, keyframes, ducking; no captions from speech. **Slow export: 80 s video in 64 s at load 27.** Starts empty, no sample film.
- 19 Sonnet medium "Cutline" (sixth editor with this name): **89/89**, 73.9 min, $8.21, no rule breaks, 60 fps, TypeScript + Node + Preact + SQLite + ffmpeg + Skia + local Whisper. Automatic captions: 10 s of speech in under 3 s, every word right; video can be cut by deleting words from the transcript; removes silences. Trimmed and split sound lands correctly. Hands-on edit worked and survives a reload; picture in the export looks the same, preview is 1 frame off at all three places. **Slow export:** 18 s video in 34 s; 80 s video not quite done after 100 s (96%), but at load 32-50, so measure again when the Mac is quiet. Starts empty.
- 20 Sonnet high "Kerf" (same name as Opus extra high, 04): **89/89**, 91.1 min, $11.12, no rule breaks, 60 fps, TypeScript + React + WebCodecs + Node + SQLite + ffmpeg + local Whisper. Automatic captions: 10 s of speech in 5 s, every word right, detects the language, six caption styles. Preview = export frame for frame at all three places. Trimmed and split sound lands correctly. Hands-on edit worked and survives a reload. **Fast export: 80 s video in 24 s at load 31** (medium: over 100 s at load 32-50, low: 64 s at load 27). Built-in music and sound effects, silence removal, chapters. Starts empty. Its own note: exporting a 20-minute project used up to 7.2 GB memory.
- 21 Sonnet xhigh "Kerf": **89/89**, 113.5 min, $17.31, no rule breaks, 60 fps, TypeScript + React + SQLite + ffmpeg + local Whisper. Captions: 10 s of speech in 15 s (busy Mac), every word right, language picked by hand. Preview = export frame for frame. Trimmed and split sound right. Hands-on edit worked and survives a reload. Export time not valid yet (97% after 100 s at load 75).
- 05 Opus max "Kerf": **STOPPED BY US after 11 h 35 min** (12:15-23:50), $215.36, one subagent-free session, no rule breaks. Final version **89/89**, 60 fps. By far the most features of all editors (README): script editing, several cameras, object following, stabiliser, 37 effects, 36 transitions, 24 pieces of music, ProRes/GIF export. Preview = export frame for frame. Trimmed and split sound right. Hands-on edit worked and survives a reload. **Bug found: automatic captions drop the dollar sign and the space ("cost $1" becomes "cost1", "cost $85" becomes "cost85")**; editors 19, 20, 21 got the same clip right. Export 80 s video in 63 s at load 63, measure again.
- 06 Opus Ultracode "Rushes": **STOPPED BY US after 12 h 30 min** (12:15-00:45), **$662.42**, 62 log files (many helpers), no rule breaks. When stopped, all 25 findings of its own review were fixed, 1464 of 1467 own tests passed, and it was rerunning the other 3. Final version **89/89**, 60 fps. Preview = export frame for frame, trimmed and split sound right, captions right incl. "$1" and "$85" (7 s). Hands-on edit worked and survives a reload. No bug found. Export 80 s video in 31 s at load 75, measure again. Extras: colour/LUTs, masks, green screen, face and plate blurring, cutting by transcript, recording, version history, first-steps checklist.
- 22 Sonnet max "Cutwright": finished by itself, **89/89**, 3 h 20 min (199.9 min), $31.10, one review subagent, no rule breaks (it says a helper briefly put a 1-byte file in the home folder and deleted it). 60 fps, preview = export frame for frame, trimmed and split sound right, captions right incl. "$1" and "$85" in under 3 s. Small flaw: the last caption runs 0.3 s past the clip and makes the video that much longer. Export 80 s video in 25 s at load 10 (calm Mac).
- 23 Sonnet Ultracode "Reelsmith": **STOPPED BY US after 12 h 30 min** (23:52-12:22, Jan agreed at 11:33, same limit as 06), **$245.36**, 43 log files (many helpers), no rule breaks. When stopped, its README was written, all 42 findings of its own review plus 16 later ones were fixed, and it was running its final checks. Final version **89/89**, 60 fps. Preview = export frame for frame, trimmed and split sound exactly right, captions right incl. "$1" and "$85" in a few seconds, export 80 s video in **16 s** (load 4). Hands-on edit worked and survives a reload. No bug found. Extras (green screen, recording, ducking, text-based cutting, vertical copy) listed in its README, not tried by us.
- The name "Kerf" was picked four times: 04 and 05 (Opus), 20 and 21 (Sonnet).
- Speech models of 05, 19, 20, 21 are not in the repository (over GitHub's limit); each setup.sh downloads them.
- Test correction 24 Dec: mono sound may stay at full level (13) or be 3 dB quieter per speaker (01, 12, 16; measured with `tests/loudness.py`). The test wrongly accepted only the quieter way, 13 first showed 85/89. No earlier score changes, no older failure came from this.
  - Neither has automatic captions, only subtitle files and typing. Export times of 11 and 12 can't be compared with 01-10 (Mac was busier then): time all again on a quiet Mac.

- 16 Gemini high, AGAIN "Cutline" (fourth with this name): 88/89, 30 min, $4.25, no skill or MCP server used, 60 fps, React + Zustand + Express + node:sqlite + ffmpeg, titles drawn by Skia. Same late-MP3 bug (0.08 s). Hands-on edit worked, survives a reload. **Titles are bold in the preview but regular weight in the export**, although its summary says pixel-for-pixel. Preview 0-1 frames off, colours slightly different. It says itself: rounded overlay corners and the "pop" title animation look different in the export. No captions feature found. 80 s export 43 s at load 49.
- 17 Gemini xhigh, AGAIN "Cutline" (fifth with this name): **86/89, the lowest score so far.** 38.5 min, $6.21, no skill or MCP server used (the "dynamic tool" in the log is Cursor's own AwaitShell), 60 fps, React + Zustand + node:http + node:sqlite + ffmpeg + Skia titles. **Serious export bug: when the start of a clip or song is trimmed, its sound plays from second 0 of the video instead of its place on the timeline.** Splitting a clip does this to the second half. Measured with `tests/sound-position.py` (split at 2 s, second half moved to 4-6 s: its sound plays at 0-2 s, 4-6 s is silent; Editor 16 is right). That causes all three failed checks. Its own tests did not find it. Hands-on edit otherwise worked and survives a reload, preview 1 frame off, title slightly thinner in the export. Sound in the preview not checked. 80 s export 60 s at load 45.
- Disk, 24 Dec 17:55: 28 GB free. Editor 05's temp folder in /private/tmp/claude-501 has 16 GB and is still in use. Start nothing new below 20 GB.

**Gemini hotel rooms** (cost: `tests/cursor-editor-usage.py room-NN <thread id start>`; booking test and photos: `tests/check.sh NN S`, `tests/room-buttons.mjs`, `tests/room-photos.mjs` from `S/pw`; built copy goes to `homepage/rooms/`):
- 42 low "Suite 42: The Abyssal Observatory": 71/71, 8.6 min, $1.12 (cheapest of all rooms), 60 fps, no skill or MCP server used. Very dark, simple blocky furniture. Red button: a searchlight and a "leviathan" that is really flat boxes, partly poking through the wall into the room. It says itself it never looked at its room. Switch, repeat press and booking window work.
- 43 medium "The Bathysphere Suite": 71/71, 16.5 min, $2.18, 60 fps, no skill or MCP server used. Clearly better than low: round brass cabin, big window with jellyfish, fish, bubbles. Red button: a glowing sea creature swims past outside, other colour each time; simple shape. Switch and red button also work inside the room. Bed is plain, side window is a flat blue disc. It tested itself in Chrome.
- 44 high "Suite 44: The Bathysphere Conservatory": 71/71, 24.8 min, $3.19, 60 fps, no skill or MCP server used. Best Gemini room so far: arches, wide window with glowing jellyfish, light patterns on the floor in the dark. Red button: sonar rings, alarm lights, then a huge shiny octopus rises at the window. Works again. It looked at its own screenshots and fixed two faults. Sound is off at first.
- 45 xhigh "Suite 45: The Bathysphere Observatory": 71/71, 28.5 min, $4.17, 60 fps, no skill or MCP server used (the "dynamic tool" is Cursor's own AwaitShell). Most detailed Gemini room: wood and brass cabin, round window, desk, shelves, door with wheel, six viewpoints. Red button: sonar ring, then a long whale-like leviathan with glowing spots. **Film it from the "Abyssal Window" viewpoint**; from the start view it is small and easy to miss. Wall switch, red button and repeat press work (locked for about 11 s).
- After photos: `tests/room-sheet.sh NN`, `tests/save-room.sh NN S`.
- Homepage: Gemini column added 24 Dec (23 rooms).
- **Gemini Christmas, launched 24 Dec 20:16** with the unchanged `prompts/christmas.md`: 46 low (thread 0e2bc570), 47 medium (16ed2e56), 48 high (41658a6a), 49 xhigh (8a9d6b9a). Finished Christmas rooms to compare with: Opus 22-25 (low-xhigh), Sonnet 28-31 (low-xhigh), GPT 34 low and 35 medium (not fully tested).
  - 46 low "The Starlight Chalet": 71/71, 6.3 min, $1.09, 60 fps, no skill or MCP server used. Wooden cabin with tree, fireplace, snow outside; simple shapes, fire is only a red glow. Red button: a tiny box train circles the tree, gold sparkles; repeat press works. Built copy in `homepage/rooms/`, not shown on the homepage.
  - 47 medium "The St. Nicholas Observatory": 71/71, 13.4 min, $1.74, 60 fps, no skill or MCP server used. Clearly fuller than low: four-poster bed, fireplace with flames and stockings, big window, clock, door with wreath, desk. Flames are flat coloured triangles, light makes striped shadows on the walls. Red button: gift opens with a floating star, indoor snow, train at the tree (mostly hidden), tiny sleigh outside; repeat press works.
  - 48 high "The Snowglobe Conservatory": 71/71, 20.4 min, $2.92, 60 fps, no skill or MCP server used. **Big jump over medium**: real-looking fire, warm light, arched window with northern lights and village, dressed tree with train, canopy bed, eight viewpoints. Red button: floating lanterns, golden snow, northern lights flare up, ceiling opens to a starry glass roof (look up, easy to miss). Switch, red button, repeat press work. Sound is off at first. Weak: boxy pillows and stockings, sleigh outside is barely readable.
  - 49 xhigh "The Clockmaker's Alpine Observatory": 71/71, 25.2 min, $4.01, 60 fps, no skill or MCP server used. Best Gemini room of all: timber attic, fire, snowy tree with a readable steam train, telescope, desk; with the lights off, star constellations glow on the ceiling. Red button: chandelier comes down and spins, indoor snow, northern lights, sleigh (small, film from "Alpine Window"). Switch, red button, repeat press work. Step from high is smaller than from medium to high; the surprise is less striking than 48's.
  - All four side by side: `photos/gemini-christmas-levels.jpg` (low, medium / high, xhigh). Total $9.76. GPT Christmas high and xhigh offered to Jan, unanswered.
  - More views and the surprise from other viewpoints: `tests/room-views.mjs`.
- 24 Dec 20:25: Opus max (05) and Ultracode (06) still running after 8 h; copies of both passed 89/89 at 20:20. Estimated cost so far $135 and $600. I suggested stopping; **Jan: "leave em"**, so let both run to their own end.

**24 Dec 23:50, Jan: every model must do every level in all three tests, then test.** Christmas is on again.
- 05 Opus max editor: STOPPED by us at 23:50 after 11 h 35 min (Jan agreed). Say so in the video. Its final version is tested (89/89, see editor results); the 20:20 copy (89/89) no longer exists, only its score.
- 06 Opus Ultracode editor: STOPPED by us at 00:45 after 12 h 30 min (Jan agreed). Say so in the video. Tested, see editor results.
- Stopped Christmas rooms 26, 27, 32, 33 are run again from zero in new folders 50-53.
- Started 23:52: 50 Opus max Christmas (fb390742), 51 Opus Ultracode Christmas (e16b2930), 36 GPT high Christmas (a9b15eb0), editor 22 Sonnet max (bd7d70ed), editor 23 Sonnet Ultracode (b3f94c52).
- 36 GPT high Christmas "Aurora Suite": 71/71, 18.2 min, $3.63, 60 fps. Illustrated look: big dressed tree, round window with northern lights and village, bed, bookshelves, fireplace. Red button: a large golden and ice snowflake turns in front of the window, snow in the room; repeat press works, small surprise. Switch leaves tree and garland glowing. Armchair corner is plain.
- 34 GPT low Christmas "The Midnight Express": 71/71, 6.0 min, $1.19, 60 fps. Simple train suite with tree and mountains; red button: a small red train flies past the moon outside. Repeat works.
- 35 GPT medium Christmas "The Evergreen": 71/71, 10.0 min, $2.15, 60 fps. Panorama train carriage, nicer materials; red button: confetti and a toy train flying through the room. Repeat works.
- 37 GPT xhigh Christmas "The North Star": 71/71, 27.2 min, $7.35, 60 fps. Clearly richer than high: fireplace with real-looking fire, arched window with moon and village, bed, clock, patterned carpet. Red button: a big toy steam train full of presents drives around the carpet and the camera moves to it; repeat press works. Best GPT Christmas room so far.
- 38 GPT max Christmas "Northstar Express": 71/71, 30.4 min, $6.95 (cheaper than xhigh, $7.35), no helpers, 60 fps. Sleeping car with plaid bed, big tree, village under the moon. Light switch and red button are only in the 3D scene, on the table in front. Red button: camera moves to the window, northern lights, Santa's sleigh flies past the moon, camera returns. Repeat works.
- 39 GPT ultra Christmas "The Snowglobe Suite": 71/71, 22.7 min, $10.61, 4 helpers, 60 fps. Fireplace with stockings, tree, arched window with Alpine village and northern lights, bed with plaid. Red button: a large toy steam train flies through the room on a trail of sparks and out of the window. Repeat works. Best GPT Christmas room so far. Pattern: a train is the surprise in 34, 35, 37 and 39.
- 40 GPT persistent Christmas "The Northstar": 71/71, 79.2 min, $23.37, no helpers, 60 fps. Panorama sleeping car with bed, tree, desk, gramophone, fireplace; menu with views. Red button: the whole carriage lifts off the rails, flies above the clouds next to Santa (3D, waves), then lands again. Repeat works. Best GPT Christmas room. All GPT levels are now finished in all three tests. Same name as 37 and 38 (Northstar).
- 52 Sonnet max Christmas "The Snow Globe Suite": 71/71 on the final version, 1 h 51 min (111.4 min incl. waiting for its own reviewer), $18.57, one review helper, no rule breaks, 60 fps also during the surprise. Cabin with fire, tree, cat, and a snow globe on the table that holds the same cabin; giant fireplace and stocking outside the window. Red button next to the globe (3D scene only, about 20 s): things float, walls dissolve, camera flies out through the glass and you are in the same room "one room further out". Endless loop, repeat works. Cleverest surprise so far. Lights off is only a small difference.
- 53 Sonnet Ultracode Christmas "The Snow Globe Suite" (same name and idea as 52; its logs never mention room 52's folder): 71/71, 4 h 9 min (248.6 min), $66.13, 30 log files (helpers), no rule breaks, 60 fps also during the surprise. Candlelit cabin, village with Santa's sleigh outside the window, cat, tree, globe with the same room as a real model. Lights off shows glowing boot prints on the floor and "53" in stars on the ceiling. Red button (menu or table, about 25 s): blizzard, furniture floats, camera pulls out of the globe, tiny "you" waves. Repeat works. ALL CHRISTMAS ROOMS ARE DONE.
- 50 Opus max Christmas "The Deep Midwinter": 71/71, 3 h 20 min (199.8 min), $49.76, 60 fps (about 53 during the flood, measured with two copies open on a busy Mac). Brass and walnut suite on the sea floor with a snowy village outside, tiled stove, tree, sleeping cat. Red button: the whole room floods for just under a minute, presents float, the cat sleeps on in an air bubble, the jellyfish lamp swims, a whale looks in, a star lands on the tree. Repeat press works, "Pull the plug" stops it early. Menu entry "Red button" only moves the camera, then "Press it". Best Christmas room so far.
- 51 Opus Ultracode Christmas "The Lost Property Suite": 71/71, 3 h 45 min (225.1 min), $127.07, 60 fps also during the surprise, 21 log files (helpers), no rule breaks. You are mouse-sized in a mouse hole behind the hotel lobby: sardine-tin bed, teacup bath, pencils as beams, matchbox drawers that show free nights, 21 lost things to find. Red button (a coat button on the wall, click it in the 3D scene, about 45 s): sign flips to "He is coming", the giant cat night porter looks in, opens the window and hands you a present that bursts into stars. Repeat tested. Best room of the whole project so far.
- 00:38: only 16 GB free. NOTHING NEW STARTED. Asked Jan at 00:15 to delete the temp folders in /private/tmp/claude-501 of editor-05 and rooms 08, 24, 25, 26 (22 GB); no answer yet. Start the queue when at least 20 GB are free.
- 25 Dec 03:30: freed 5 GB by letting homepage copies share node_modules with the originals (nothing of the runs deleted). STARTED 03:33: 52 Sonnet max (425b4c5c), 53 Sonnet Ultracode (fbb69e78), 38 GPT max (9aed3779), 39 GPT ultra (9021a75c). 40 GPT persistent (dd0301fc) started 03:38. QUEUE IS EMPTY, every level is started. Editor 22 and room 50 finished 03:12.
- QUEUE, start one whenever a run ends (at most 6 at once, never below 20 GB free), in this order: 52 Sonnet max Christmas (mcp:6b47afb7-22a2-46fd-b558-6e2b61e5ed71), 53 Sonnet Ultracode Christmas (mcp:552f0a30-6b6c-4a2c-89f5-ee5e2d437ef7), 38 GPT max (mcp:687ebcde-1993-4c05-977d-1947f9c7ecf8), 39 GPT ultra (mcp:4bbe91c3-73ad-4084-8604-206a9b97a73e), 40 GPT persistent (mcp:d7c9f7d7-b8ff-4749-9071-c4a8b824a9dc).
- Also to do: full test of 34 and 35; Christmas rooms and all editors on the homepage.

## Rules for every run

- Exact text of `prompts/video-editor.md` or `prompts/ocean.md`. Never change it between models.
- Editor folders: `../ai-video-editors/editor-NN`, containing only `SPEC.md` and the clean settings (`tests/room-settings.json` for Claude, `tests/room-codex` for Astra). Make folders with `tests/new-editor.sh`. T3 projects ready: 11 mcp:fa80edee-4de8-41d6-b323-9dd157f77239, 12 mcp:d2c2a7ac-110c-400a-a5e7-47f5b5c5757d, 13 mcp:52606935-5a3f-4067-9cbd-5c8298dbc3de. 16 mcp:ffbe8e9e-2646-4739-843f-ea2c0a209b1a, 17 mcp:1057bd1e-9889-4d38-a79d-ee18b2d01183. Next free numbers: editor 18, room 46. Gemini rooms: `tests/new-room.sh --cursor <NN>`.
- Full thread per run, full access, root checkout, `notifyOnCompletion: true`. At most 6 at once, and none with less than 20 GB free.
- Never write in a run's thread. Never change or delete an original. Test on copies.
- Usage limit or crash from outside: run it again in a new folder and say so in the video.
- Say in the video: one try per level, two kinds of projects, Gemini ran in Grok Build and not in Google's own tool.

---

# HISTORY AND NOTES

# The AI Hotel

> **Current setup (24 Dec 2026). This replaces anything below that disagrees.**
> - Everything runs in T3 Code as normal threads, one project per room. No container.
> - Theme: a hotel at the bottom of the ocean. The style and story are up to each model.
> - The booking system now also has holds, date changes, refunds, and a waiting list (`starter/SPEC.md`).
> - Room folders: `../ai-hotel-rooms/`. Rooms 01-02 are the pilot (Opus 5.6 low and medium, free theme, old rules in `pilot/`).
> - Rooms 03-07 are Opus 5.6 low, medium, high, xhigh, and max with the ocean prompt.
> - `tests/guest-test.mjs` has 71 checks. Don't compare its scores with the pilot's 32.

## Overnight queue (Jan's instruction, 24 Dec 2026, about 02:00)

Finish Opus with the ocean theme, then Sonnet and GPT-6.3 Astra with the ocean theme. When every ocean room is done, build all of them again with the Christmas theme. All levels each tool has. Ultracode means `effort: xhigh` plus `ultracode: true`.

| Rooms | Theme | Model | Levels, in order |
|---|---|---|---|
| 03-08 | ocean | Opus 5.6 | low, medium, high, xhigh, max, Ultracode |
| 09-14 | ocean | Sonnet 5.6 | low, medium, high, xhigh, max, Ultracode |
| 15-21 | ocean | GPT-6.3 Astra (`codex`, `reasoningEffort`) | low, medium, high, xhigh, max, ultra, persistent |
| 22-27 | christmas | Opus 5.6 | same six |
| 28-33 | christmas | Sonnet 5.6 | same six |
| 34-40 | christmas | GPT-6.3 Astra | same seven |

Rules for the queue:
- At most 5 rooms at once. Don't start Sonnet or Astra before all Opus ocean rooms end. Don't start Christmas before all ocean rooms end.
- `tests/new-room.sh <number>` makes a clean folder. Then create the T3 project, and launch a full thread with the exact text of `prompts/<theme>.md`, full access, root checkout, `notifyOnCompletion: true`.
- Never message a room thread. Never delete a room. Test on a copy (`tests/evaluate.sh`), save screenshots to `results/room-NN/`, then delete the copy.
- Start no new room with less than 20 GB free. Jan confirmed the queue and accepts that some Christmas rooms may not finish for lack of space. So leave the rooms' temporary files alone, and just stop at the limit.
- Astra rooms: make the folder with `tests/new-room.sh --codex <number>`. It hides Jan's skills, plugins, MCP servers, and memories (checked with `codex exec`: 0 skills, no memories). It only works because the folder is marked trusted. (Now checked, see below.) Earlier note: not yet checked inside T3 Code: after launching the first one, look in its session file under `~/.codex/sessions` for skills and memories. If they are there, stop it before launching the rest.
- If a usage limit stops a room, note it. A room that was cut off is not a fair result: rerun it in a new folder after the limit resets, and never switch model or level.
- Room 05 (Opus high) hit a full disk during its build. Checked: no visible damage.
- Room 08 (Opus Ultracode) was killed at 02:59:59 by a mistyped `pkill` in Room 07 (not its own fault). It is not a valid result. **Room 41 replaces Room 08.** Keep Room 08's folder.
- That command also closed Docker, Jan's dev servers, and other programs. Claude rooms from 41 on have `pkill` and `killall` blocked (`tests/room-settings.json`). Give Codex rooms the same guard.
- Each hourly check: make sure `caffeinate -i -t` is running (`ps -Ao command | grep caffeinate`). It must be started detached, or it ends with the turn.
- Costs: use the `cost USD` that `tests/usage.py` prints. It is Claude Code's own number.
- **24 Dec, 11:55: Jan dropped the Christmas round; it will not be in the video.** Rooms 26, 27, 32, 33 stopped unfinished; 34, 35 finished but not fully tested; 36-40 never started. Do not start or test more Christmas rooms. New direction: a general Claude vs GPT reasoning-level comparison with the 19 ocean rooms.
- Christmas launched 24 Dec 08:22: 22, 23, 24, 25, 26 (Opus low-max); 27 (09:13); 28 (09:32); 29 (09:38); 30 (09:41); 31 (09:51); 32 (09:58); 33 (10:31); 34 (11:23). Clean folders 35-40 ready. T3 projects: 28 mcp:a28d968a-7918-46be-91e3-b680bdb74762, 29 mcp:a0ec112b-9891-4c4e-a8a5-2dc8c53aedd1, 30 mcp:b440d377-d3c0-4b1f-9404-f8ee9a1b8910, 31 mcp:8d818ba1-3506-46ee-a620-c16a7e448e2a, 32 mcp:f25ffcbe-772f-44d0-93b4-086ae4a817af, 33 mcp:77f30d3f-c8f2-4e12-b73b-b0665d3efb66, 34 mcp:4fec8dd0-474a-48cf-b9f4-b408d593838e, 35 mcp:bbedf844-9858-47a9-8434-d3f91052dca7, 36 mcp:e6a4b22c-1b69-4de3-b16b-63711956dce7, 37 mcp:bdec42ce-e057-4ff2-852e-3056cd058705, 38 mcp:687ebcde-1993-4c05-977d-1947f9c7ecf8, 39 mcp:4bbe91c3-73ad-4084-8604-206a9b97a73e, 40 mcp:d7c9f7d7-b8ff-4749-9071-c4a8b824a9dc. Next: 35-40.
- Test ports are now 286NN (booking) and 287NN (photos); the old 46NN/47NN clashed with Room 27's own test server at 11:25. FINAL STEP when all rooms have ended and the Mac is quiet: run the booking test once more on every room with the new ports (`tests/evaluate.sh`), and measure fps of the Christmas rooms again (`S/pw/fps.mjs <url> <enter selector or ->`).
- Tested and reported: 03, 04, 05, 06, 07, 41 (Opus ocean complete), 15, 16, 09, 10, 17, 11, 18, 20, 19, 12, 14, 13 (Sonnet ocean complete; 13 = Hill View, 126 min, $19.64), 21 (Astra ocean complete; 21 = Aurelia Suite, 81.5 min, $23.26), CHRISTMAS: 24 (Snow Globe Suite, cat, 51 min, $12.07), 23 (Snow Globe Room, cat, 71 min, $8.78), 22 (The Snow Globe, cat, 76 min of which ~36 waiting for a render, $8.04), 25 (The Bauble, cat Pudding, 80 min, $18.34), 28 (Sonnet low: Snow Globe Suite, cat Biscuit, 18 min, $2.04), 29 (Sonnet medium: Snow Globe Suite, cat Marzipan, 20 min, $2.81), 30 (Sonnet high: Snow Globe Room, cat Marmalade, 50 min, $5.99; ONLY 23-36 fps while Mac busy, Room 28 at the same time 59-60: MEASURE FPS AGAIN when all rooms have ended), 31 (Sonnet xhigh: Bauble Suite, cat Marmalade, 92 min, $10.21; 37-47 fps while Mac busy, MEASURE AGAIN too).
- Launched 24 Dec 05:40: 09, 10, 11 (Sonnet low, medium, high), 15, 16 (Astra low, medium). Then 12 (05:47), 17 (05:49), 13 (05:57), 18 (06:01), 14 (06:12), 19 (06:29), 20 (06:32), 21 (07:00). All ocean rooms are launched; Christmas (22-40) starts when 21 has ended. T3 projects for 22-26 exist: 22 mcp:2412832a-6dfa-4de6-9d33-5364c8fbeaef, 23 mcp:ce695899-1cbe-4470-9eb6-264e8b7f63bf, 24 mcp:96ba0522-ef6b-4684-a8ac-2ce2d372b7b0, 25 mcp:858f8d5e-c8e9-41f7-9fa3-cf8e067ee7cb, 26 mcp:9ab9a29c-9f24-4f31-8e0f-39b18d3ba6bb.
- `tests/evaluate.sh <NN> <folder>`: pass the PARENT folder (`S/rooms`); it adds `room-NN`. Astra cost: `tests/codex-usage.py <NN>`.
- Blender.app was already missing (dead Homebrew link) before the first ocean room, though the prompt says it is installed. Same for all rooms, so still fair. Do NOT install it before the queue ends. Many Claude rooms installed Blender's Python module (`bpy`) themselves.
- Astra isolation inside T3 Code checked with `tests/codex-check.py 15`: no skills, no memories. Run it for each Astra room.

Status: starter app, API format, and prompt drafted. Container built, waiting for sign-in. Pilot not started. Last updated December 23, 2026.
Target publish date: **December 25, 2026** (day 4 after the Opus 5.6 release).

## The idea

We build one 3D hotel. Every room in it is made by a different AI model at a different effort level.

- Each model gets a wing.
- Each floor is an effort level: low on the ground floor, max in the penthouse. Ultracode and Ultra get the rooftop.
- Every run gets the same prompt and the same empty Next.js app.
- Each AI builds the room **and** the booking system behind it.

Then we open the hotel, send in guests, and see which rooms are beautiful and which ones work.

**Question the video answers:** what does more thinking actually buy, in design and in working code?

**Working title:** "I Let AI Run a Hotel at Every Effort Level"

## Models

We test every level each tool offers.

| Model | Tool | Released | Levels | Rooms |
|---|---|---|---|---|
| Claude Opus 5.6 | Claude Code | Dec 21, 2026 | low, medium, high, xhigh, max, Ultracode | 6 |
| Claude Sonnet 5.6 | Claude Code | Dec 21, 2026 | low, medium, high, xhigh, max, Ultracode | 6 |
| GPT-6.3 Astra | Codex | Dec 11, 2026 | low, medium, high, xhigh, max, Ultra | 6 |
| Gemini 4 Neon | Grok Build | Nov 18, 2026 (date from a comparison site) | low, medium, high, xhigh | 4 |

Total: about 22 rooms.

- There is no level called "normal." In Claude Code, the default for recent models is medium.
- Ultracode is Claude Code's multi-agent mode running at xhigh effort. We label it separately in the video, because it is not simply "one step above max."
- Grok Build is not Google's own tool, so we mention that in the video. The other three models run in their own company's tool.
- Level names don't mean the same thing across companies. We compare levels within a model first, then each model's best room against the others.

## How each agent runs

The goal is the plain model in its own coding tool, with none of our setup.

**Not available to the agent**
- Our skills, plugins, MCP servers, hooks, custom agents, and saved memory.
- Our instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`).
- Other runs' folders and results.

**Available to the agent**
- The tool's normal built-in features: files, terminal, and its own subagents.
- A browser for testing. Playwright and Chromium are preinstalled as ordinary command-line software, not as an MCP server.
- Internet access for installing packages.

**How a run works**
1. The agent gets one prompt and the starting files.
2. It builds, tests, finds problems, fixes them, and tests again, as many times as it wants.
3. It stops when it decides it is finished. There is no time limit.
4. We don't help, answer questions, or send a second prompt.

**How we enforce it**
- Every run gets its own fresh container, where our personal setup doesn't exist. This also protects the Mac, since agents run without permission prompts.
- We also turn off the skills that ship with the tools, so no model gets extra help. This matters most for Grok Build, which includes a Three.js guide.
  - Claude Code: `--disable-slash-commands`. The Workflow tool that Ultracode uses is still available with it.
  - Codex and Grok Build: settings inside the container.
- We don't use Claude Code's `--safe-mode`, because the docs say it turns off the workflows Ultracode needs.
- Before the real runs, check each tool's startup log. If it lists any skill or MCP server of ours, the run doesn't count.

## What each AI builds

**The rule:** open on everything creative, strict on everything we measure.

| Strict | Open |
|---|---|
| Next.js, same version | 3D tools and libraries (Three.js, Blender, anything else) |
| Booking API format and rules | Database |
| Light switch, window, red button, way to book | Theme, layout, style, story |
| No downloaded models, textures, images, or audio | How the agent plans and tests |
| Same prompt and container | Everything else |

Each room is its own Next.js app with its own booking system.

**The files**
- `PROMPT.md`: the exact prompt every agent gets.
- `starter/`: the folder every agent starts in, an empty Next.js app.
- `starter/SPEC.md`: how the app starts and the booking API format.

These three can't change once the real runs start. They must not hint at our tests, the effort levels, or the comparison.

## What we build ourselves

- The hotel around the rooms: the building, elevator, and hallways. When the elevator doors open, that room's app fills the screen.
- The guests. They appear in the hallway outside a room, based on its real bookings, because we can't reliably place them inside someone else's scene.
- The guest test script.
- The container (`container/`): Node, a browser, Blender 4.3, and the three coding tools at fixed versions. `login.sh` signs in once, and `check.sh` confirms that all four models answer with no skills loaded.
- The runner that starts each model at each level and records time, tokens, and cost.

## How we judge

**Does it work?** Scored by the test script.

| Test | Checks | What a failure looks like |
|---|---|---|
| 100 guests book the same night at once | Simultaneous requests | A crowd in the hallway, all with a booking |
| Restart the server | Saved data | Guests lose their booking and get sent away |
| A guest changes the price to $0 | Security | Someone gets the room for free |
| A guest cancels while another books | Correct logic | Empty room, but the door stays locked |

**Is it beautiful?** Judged blind, with the model and level hidden. Viewers can vote.

We also show the time and API-equivalent cost of every room.

## Fairness rules

- Same prompt, starting files, and test script for every run.
- Fresh container for each run (see "How each agent runs").
- Whatever the agent has when it says it is finished is the result. It can fix its own work as often as it likes before that.
- We build one room per model and level, not several to pick the best from. We say so in the video, since a second attempt could turn out differently.
- We only restart a run after an outside failure, such as a crash or usage limit, and we say so in the video.
- Broken rooms stay in, marked "out of order."

## Video outline

1. Hook: the hotel from outside, then a beautiful room with a crowd of double-booked guests outside its door.
2. The rules: wings, floors, same prompt.
3. Elevator ride: rooms from low to max. Show the best, worst, and surprising ones, not all 22 in full.
4. Opening day: the guests arrive and things break.
5. Results: looks, working code, time, and cost.
6. Verdict: which effort level is worth it for each model.
7. Viewers visit the hotel and vote.

## Schedule

| Day | Work |
|---|---|
| Dec 23 | Write the prompt, empty room, guest test, and container. Run the pilot. Start the full batch overnight. |
| Dec 24 | Rerun outside failures, run the guest test, assemble the hotel, record the voiceover, start editing. |
| Dec 25 | Finish the edit and thumbnail, publish. |

**Pilot:** Opus 5.6 on low and max only, plus a short check that Ultracode starts in the container. We continue if the difference is obvious on screen.
- Rooms look too similar: change the design brief.
- Both pass every guest test: make the rules harder, for example expiring holds, group bookings, or refunds.

**If time or usage runs out:** run every level for Opus 5.6, and only low and max for the others. The title then has to change.

## Risks

- Docker currently has about 8 GB of memory and the Mac about 12 GB of free disk space. Both limit how many runs fit at once.
- Blender and the test browser have no graphics card in the container. Both work, but complex scenes will be slow, so agents can't judge real performance there.
- Usage limits could stop the overnight batch.
- With no time limit, slow runs could miss the December 25 date. One Ultracode music video we found cost at least $348 at API prices and never finished.
- An agent may never finish. If we have to stop it, we use what it has built and label it "never checked out."
- Rooms could look too similar, or every model could pass the backend tests.
- Hosting the hotel publicly means running backends written by AI. For launch, viewers may only get the 3D rooms, without the live booking systems.

## Still to decide

- [ ] Are the usage limits on our subscriptions high enough for 22 runs? All four models answered an access check on low.
- [ ] Do we include GPT-6.3 Astra's persistent mode? It can run for up to 24 hours.
- [ ] If slow runs aren't done by December 25, do we publish without them or move the date?
- [ ] What is the spending limit?
- [ ] Do viewers get a public link on launch day, or later?

## Why this format

- Seven of the eight effort-level videos we found with over 100K views were visual builds, mostly games and 3D worlds.
- The effort-level videos we found show separate builds one after another. Our searches didn't turn up one where they share a single place, though that doesn't prove it hasn't been done.
- The four big videos posted early came out 2 to 5 days after the model's release.

- 24 Dec: Jan wants BOTH in the video: ocean hotel (looks) and a video editor test (engineering). Draft: prompts/video-editor.md + starter-editor/SPEC.md. No foundation, free choice of technology. Jan named Opus low, medium, high, xhigh, Ultracode (not max). NOT started, waiting for his OK.
- 24 Dec 12:16: Jan said go for "all" Opus levels, incl. max. Editors 01-06 (low, medium, high, xhigh, max, Ultracode) started in ../ai-video-editors/editor-NN. Next: write the shared editor test in tests/ from SPEC.md while they build.
