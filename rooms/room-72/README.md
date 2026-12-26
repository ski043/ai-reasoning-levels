# The Tidewater Suite (Room 72)

It is two minutes to midnight on New Year's Eve. Do not press the red button.

    npm install && npm run build && npm start   # needs Node 22.16 or newer
    npm test                                    # booking API tests (after a build)

## In the room

- Drag to look, WASD or arrows to walk (Shift is faster), click or E to touch.
- Red button: the gravity goes, and somebody swims past the balcony.
- Light switch (by the balcony doors, or by the entrance): then lie on the bed.
- Also: clock (replays midnight), telescope, champagne, cat, gramophone, fire,
  snow globe, bell and guest register (bookings).

## Code

- `lib/bookings.ts` — booking rules on SQLite (`node:sqlite`, `$DATA_DIR/hotel.db`).
- `app/api/` — the HTTP API from SPEC.md.
- `app/room/` — the room. All meshes, textures and sounds are generated in code.
