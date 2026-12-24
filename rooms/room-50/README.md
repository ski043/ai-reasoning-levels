# The Deep Midwinter

Room 2512 of the hotel: a brass and walnut suite on the sea floor, 2,512 metres
under the lobby. The only room in the hotel with a guaranteed white Christmas.

```sh
npm install && npm run build && npm start
```

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | port of the app | `3000` |
| `DATA_DIR` | folder of the booking database | `./data` |
| `HOLD_SECONDS` | how long a hold lasts | `600` |

It needs Node 22.13 or newer, because the bookings live in Node's own SQLite.

## Where things are

| Folder | What it does |
|---|---|
| `app` | the page and the booking API |
| `lib/booking` | the booking rules. `store.ts` is the whole system, `dates.ts` the calendar |
| `components` | the lift, the front desk, and the buttons over the room |
| `scene` | the running room: light, water, creatures, sound, walking and touching |
| `blender` | the model as Python code, and the light bake |
| `public/room` | what `blender` made: geometry, light maps, textures |
| `tests` | tests for the booking system |

Nothing in the room was downloaded. The models and textures are computed by the
scripts in `blender`, the sounds and both pieces of music by `scene/sound.ts`.
The two typefaces, Goudy Bookletter 1911 and Jost, are open fonts installed by npm.

## Tests

```sh
npm test            # the rules, and thousands of random days against a second, simpler hotel
npm run build && npm run test:http   # the real server: many guests at once, restarts, expiring holds
npm run typecheck
```

## Building the room again

Only needed after a change in `blender`. It uses Blender as a Python 3.13 package.

```sh
pip install bpy==5.3.1 scipy pillow fonttools
python blender/textures.py            # paints the textures
python blender/preview.py start all   # a quick look, saved to .work/shots
python blender/bake.py 2048 96        # models, lights and exports the room
```
