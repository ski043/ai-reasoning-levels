# Room 71 · The Midnight Room

Every hotel loses a minute at the end of the year. This one keeps it in Room 71.

## Run

    npm install && npm run build && npm start

Needs Node 22.13 or newer (the database is Node's built-in SQLite).
`PORT` (default 3000), `DATA_DIR` (default `./data`), `HOLD_SECONDS` (default 600).

## In the room

WASD / arrows walk, drag looks around, click (or `E`) uses things, `B` opens the guest ledger, `L` is the light switch.

- Balcony through the glass doors, city view through the arched window
- Midnight arrives 100 seconds after you step in; the grandfather clock winds it back
- The red button: gravity lets go, the roof opens and the Old Year swims past. Press again when it has gone
- Gramophone, champagne, and constellations on the ceiling when the lights are off

## Code

- `lib/bookings.ts` booking rules; every request is one SQLite transaction that first replays expired holds
- `app/api/` the routes from SPEC.md
- `scene/` the 3D room. All shapes, textures and sounds are generated in code
- `tests/api.test.mjs` run `node --test tests/api.test.mjs` after a build
