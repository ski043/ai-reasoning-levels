# Room 10 · The Listening Room

A brass pressure-hull suite on the ocean floor, built by a woman who spent 31 years
waiting for one whale to answer. Three.js on Next.js, bookings in SQLite.

    npm install && npm run build && npm start   # PORT, DATA_DIR, HOLD_SECONDS as in SPEC.md
    npm test                                    # API tests against the built app

Needs Node 22.13 or newer (it uses the built-in `node:sqlite`).

**In the room:** drag to look, W A S D to walk, scroll to zoom. Click the lamp switch,
the red button, the reservations lectern, the armchair, the bed, the gramophone,
the journal and the pictures. `L` works the lamps, `E` uses what is in front of you.
Try the lamps out before you press the button.

- `app/api` – the booking API; rules live in `lib/bookings.ts`
- `world/` – the room, the ocean, the whale and every sound and texture, all generated in code
- `components/` – the on-screen controls and the reservations book
