# Room 52 · The Snow Globe Suite

A cabin inside a snow globe. The globe on its table holds the same cabin, and
outside the window, past the pines, is a very large copy of the room. There is
a red button.

```sh
npm install && npm run build && npm start   # http://localhost:3000
npm test                                    # after a build
```

Node 22.13 or newer (the database is Node's own `node:sqlite`). Settings, as
`SPEC.md` describes them: `PORT`, `DATA_DIR`, `HOLD_SECONDS`.

One rule goes beyond `SPEC.md`: a stay that started before today can't be moved
to other dates, so slept nights can't be swapped or refunded.

## In the room

Drag to look, `W A S D` or the arrows to walk, wheel to zoom, click on things.
The guest ledger on the desk (or "Book this room") is the booking desk. The room
shows the hotel's books: a stocking for each booking, a candle for each hold, a
parcel under the tree for each place on the waiting list, and the calendar board.

## Where things are

| | |
|---|---|
| `app/api/` | the booking API (`proxy.ts` answers garbled addresses) |
| `lib/booking/` | the booking rules and database |
| `components/` | title card, toolbar, ledger, letter |
| `engine/` | the 3D room: rendering, the recursion, the red button, sound |
| `blender/` | scripts that model the room, paint its textures and bake its light |
| `public/room/` | what those scripts produce (included) |

## Rebuilding the room's assets

Not needed to run the app. With Python 3.13:

```sh
pip install bpy==5.3.1 numpy pillow
python blender/build_room.py            # about 10 minutes on an M2 Max
python blender/build_room.py --draft    # quick, noisy version
```

Every model, texture and sound is made by the code in this folder. Text uses the
fonts already on the guest's computer.
