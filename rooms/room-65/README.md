# Room 65: The Eleven Fifty-Nine

An airship suite that flies west at the speed of midnight, so it is always one minute to New Year.
The red button stops the engines.

    npm install && npm run build && npm start     # PORT, DATA_DIR and HOLD_SECONDS as in SPEC.md
    npm test                                      # API tests against the built app

Needs Node 22.13 or newer (the database is Node's built-in SQLite).

- `lib/`, `app/api/`: the booking system. Every operation is one SQLite write transaction that first
  settles expired holds, one expiry moment at a time. The `nights` table has one row per occupied
  night, so a double booking violates its primary key.
- `scene/`: the 3D room (Three.js), its shaders, player, and synthesised audio.
- `ui/`: the ledger and the controls around the room.
- `art/`: the scripts that made everything in `public/room/`. Only needed to change the room.

To rebuild the art (Python 3.11 with `bpy` 5.0 and `pillow`):

    python art/textures.py      # paints all textures
    python art/room.py          # models the suite and bakes its light in Blender
    python art/lightmaps.py     # denoises and packs the bakes

Add `#debug` to the URL to get `window.__room`.
