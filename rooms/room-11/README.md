# Room XI · The Night Porter Suite

A room 3,812 metres down, with one large porthole and a Night Porter who has
eight arms.

```sh
npm install && npm run build && npm start   # needs Node 22.13 or newer
npm test                                    # booking API, after a build
```

`PORT` (default 3000), `DATA_DIR` (default `./data`) and `HOLD_SECONDS`
(default 600) work as described in `SPEC.md`.

## In the room

Drag or ← → to look, W A S D or a click on the floor to walk, click things to
use them (or press E while facing them). `L` lamps, `B` register, `Esc` get up.

- The brass lever left of the window works the lamps. Put them out and look up.
- The red button calls Ottoline, the Night Porter.
- The open ledger on the desk is the booking system.

## Where things are

- `lib/booking/`, `app/api/`: booking rules and API. SQLite (`node:sqlite`),
  one write transaction per request, hold expiries replayed in order.
- `scene/`: the Three.js room, the sea, the Porter, and all sound, synthesised
  in the browser. Textures are painted on a canvas at load.
- `components/`: the page around the canvas and the register.
- `blender/build_room.py`: models the room and bakes its lighting into
  `public/room/`. The results are included, so building the app needs no
  Blender. To rebuild them, run it with a Python that has `bpy`, `numpy` and
  `pillow`.
