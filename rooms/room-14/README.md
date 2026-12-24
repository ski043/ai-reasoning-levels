# Room 14 · The Neighbour's Window

A cabin 3,812 metres down, with one round window wider than a person is tall and
one very large neighbour. A hotel room in two parts: a 3D room to explore and
the booking system behind it. `SPEC.md` is the contract for starting the app and
for the API.

```sh
npm install && npm run build && npm start   # http://localhost:3000
npm test                                    # end-to-end API tests, after a build
```

Node 22.13 or newer (the database is the built-in `node:sqlite`). `PORT` and
`DATA_DIR` work as described in `SPEC.md`. Everything runs offline.

## In the room

| | |
|---|---|
| Drag | look around |
| W A S D, arrows | walk |
| Scroll | look closer |
| Click, or E | use what you are pointing at |
| L, R, M | lamps, reservations, sound |

Try the lamp switch by the door, the red bell by the window, a knock on the
glass, the guestbook beside the bed, the gramophone, and lying down. Turn the
lamps off and give your eyes a moment.

## Where things are

| Path | What |
|---|---|
| `app/api/`, `lib/server/` | booking API, rules and database |
| `components/booking/` | the reservation ledger (the guest's side of the API) |
| `lib/room/` | the 3D room: rendering, ocean, neighbour, sound |
| `blender/build_room.py` | builds the room model and bakes its light |
| `public/room/` | the result of that script, shipped with the project |

## Rebuilding the room model

Only needed after editing `blender/build_room.py`. Building and running the app
never needs Blender.

```sh
blender --background --factory-startup --python blender/build_room.py
# or, with `pip install bpy`:
python blender/build_room.py
```

Everything you see and hear is made by code in this repository. No downloaded
models, textures, images or audio.
