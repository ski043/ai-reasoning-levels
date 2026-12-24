# Room 12 · The Neighbour's Window

A brass cabin 4,012 m down, with a three-metre porthole, a whale-sized neighbour,
and a red button with a plaque asking you not to call her.

```
npm install && npm run build && npm start      # PORT (3000), DATA_DIR (./data)
npm test                                       # booking API tests (after a build)
```

Needs Node 22.13 or newer (the database is the built-in `node:sqlite`).

## In the room

Drag to look, W A S D or click the floor to walk, scroll to zoom. **B** ledger,
**L** lamps, **M** sound, **V** wave, **H** help, **Esc** stand up or close.
Golden rings mark the things that respond.

Worth doing: put the lamps out and look up; read the walls in the dark; look
through the telescope; press the red button; wave.

## Where things are

| Path | What |
| --- | --- |
| `app/api`, `lib/booking` | the booking system |
| `components` | the page, the guest ledger |
| `scene` | the 3D room, the sea, the neighbour, all sound (synthesised) |
| `blender/build_room.py` | builds `public/room/room.glb` and bakes the two lightmaps |
| `tests` | black-box API tests |

Every model, texture and sound is made by code in this folder.

## Rebuilding the room model

Only needed after changing `blender/build_room.py`. It runs on Blender's Python
module (`pip install bpy==5.3.1 numpy`, Python 3.13):

```
python blender/build_room.py --size 2048 --samples 768
```
