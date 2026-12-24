# The Keeper's Light

A room for the hotel at the bottom of the ocean: the lamp room of a sunken lighthouse, and the booking system behind it.

```
npm install && npm run build && npm start     # PORT, DATA_DIR and HOLD_SECONDS are read from the environment
npm test                                      # tests the built app over HTTP
```

| Where | What |
|---|---|
| `lib/`, `app/api/` | Booking API. SQLite through Node's own `node:sqlite` (Node 22.13 or later), one write lock per request |
| `room/` | The 3D room: `engine` (camera, input, frame loop), `model`, `ocean`, `keeper`, `audio`, `boards` |
| `components/` | Title screen, on-screen controls and the log book |
| `art/` | Python that paints the textures, models the room in Blender and path-traces its light |

To rebuild the art: `pip install bpy==5.3.1 pillow numpy scipy` (Python 3.13), then
`python art/textures.py && python art/room.py work && python art/bake.py work 3072 80` with an existing `work` folder.
The results are already in `public/room`, so this is never needed to run the app.

Controls: drag to look, WASD or click the floor to walk, click things to use them, `L` for the lamp, `B` for the log, `Esc` to get up.
