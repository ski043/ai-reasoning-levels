# Room 73 · The Last Minute

A hotel room behind the great clock of the hotel tower, on New Year's Eve, and
the booking system behind it. `SPEC.md` defines how it runs and what the API does.

```sh
npm install && npm run build && npm start   # http://localhost:3000
```

Needs Node 22.13 or newer (it uses the built-in `node:sqlite`). `PORT`,
`DATA_DIR` and `HOLD_SECONDS` work as described in `SPEC.md`.

## In the room

| | |
|---|---|
| Look around | drag |
| Walk | `W` `A` `S` `D`, or click the floor |
| Turn | `Q` `E` or the arrow keys |
| Use something | click it |
| Lamps | the switch by the door, or `L` |
| The guest register (booking) | the book on the desk, or `B` |
| Sound | `M` |

Things to find: the red button, the telescope on the balcony, the gramophone,
the clock on the mantelpiece (it winds the night back), and midnight.

## Where things are

| | |
|---|---|
| `lib/booking/`, `app/api/` | booking rules, database and API |
| `room3d/` | the 3D room, its textures, weather, sounds and surprise |
| `components/` | the page around it, including the guest register |
| `tools/build_room.py` | models the room and bakes its light |
| `public/room/` | what that script writes |

## Tests

```sh
npm run build && npm run test:api
```

## Rebuilding the room

The files in `public/room/` come with the project, so this is only needed after
changing the model. It needs Blender 5 as a Python module (Python 3.13) and takes
about a quarter of an hour on an Apple M2 Max:

```sh
python -m pip install bpy numpy
python tools/build_room.py          # --draft for a quick, noisy preview
```
