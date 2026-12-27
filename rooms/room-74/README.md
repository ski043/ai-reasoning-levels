# Room 74 · The Whale Watch

A top-floor suite on New Year's Eve, two minutes before midnight, and the booking
system behind it.

```bash
npm install && npm run build && npm start     # http://localhost:3000
```

`PORT`, `DATA_DIR` and `HOLD_SECONDS` work as described in [SPEC.md](SPEC.md).
Node 22.13 or newer is needed (the database is Node's built-in SQLite).

## In the room

| | |
|---|---|
| Look, walk | drag to look; `W A S D` or arrows to walk; `Shift` to hurry; click the floor to walk there |
| Use things | click them, or `E` for what is in the middle of the view |
| Shortcuts | `L` lights, `B` reservations, `F` mouse look, scroll to zoom |

- **The red button** calls a star whale across the town. Press it again after she
  leaves and she brings company.
- **The light switch** by the door. Look around once it is dark.
- **The balcony** is through the middle doors: telescope, horn, a chair in the snow.
- **Midnight** comes about two minutes after you walk in. The mantel clock winds
  time back if you want to see it again.
- **Booking** is at the writing desk (ledger, telephone, availability board) or
  behind the *Reservations* button.

*Things to do* in the top right lists the rest and can take you there.

## How it is made

Nothing is downloaded: every model, texture and sound is made by code here.

- `blender/` models the room and bakes its lighting into three layers (lamps,
  moonlight, fire) that the page can dim and tint separately. The results are in
  `public/room/`. Rebuild them with
  `blender -b -P blender/build.py -- --bake --size 2048 --samples 240`
  (add `--cpu` if the graphics card is busy).
- `app/room/engine/` is the Three.js room: town, sky, whale, fireworks, fire,
  snow, synthesised sound and controls.
- `lib/server/` and `app/api/` are the booking system.

## Booking system

SQLite in `DATA_DIR/bookings.sqlite`, written ahead and synced on every commit.
Each change runs in one `BEGIN IMMEDIATE` transaction which first expires due
holds in the order they ran out and serves the waiting list after each one, so
the result is the same whether or not anyone was asking at the time.

```bash
npm run build && node scripts/test-api.mjs    # end-to-end checks, including crashes and concurrency
```
