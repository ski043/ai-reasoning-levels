# Room 68, The Last Second

A suite behind the hotel's great clock, where it has been one second to midnight
for a very long time. The red button lets the second go.

`npm install && npm run build && npm start` runs it, as described in `SPEC.md`.
`npm test` checks the booking API; it needs a build, and starts its own servers
with their own temporary data.

| Folder | What is in it |
|---|---|
| `lib/booking` | The booking rules and the SQLite database (Node's own, no service needed) |
| `app/api` | The API routes |
| `components` | The page around the room, and the reservation desk |
| `scene` | The room: light, clockwork, party, cat, city, walking, sound |
| `tools` | Where the assets come from: Blender models and baked light, painted textures |

Everything that moves in the room is a function of one number, the story time in
`scene/time.ts`. That is why midnight can be taken back exactly.

The assets in `public/room` are already built. To make them again, with Python's
`bpy`, `numpy` and `Pillow`: run `tools/textures/make.py`, then
`tools/blender/build.py bake 192 2048`, then `tools/pack.mjs`.
