# The Mitzihorn Suite

A 1930s Alpine hotel room on New Year's Eve, a few minutes to midnight, with a balcony, a village and a view of a dark,
twin-peaked mountain. Walk to the window and wait. Then press the red button.

One Next.js app: the 3D room at `/` and the booking API from [SPEC.md](SPEC.md) at `/api`.

```bash
npm install && npm run build && npm start     # http://localhost:3000
npm test                                      # after a build, because half of the tests talk to the real server
```

Needs Node 22.13 or newer. Nothing else: the database is Node's own SQLite, and no request ever leaves the machine.

| Variable | Default | |
|---|---|---|
| `PORT` | 3000 | |
| `DATA_DIR` | `./data` | created if missing; holds `bookings.db` |
| `HOLD_SECONDS` | 600 | how long a hold lasts |

## In the room

Drag to look, click the floor or use W A S D / arrow keys to walk, click things or press E to use them, Page up and down
to look up and down.
B opens the reservations, P the room plan (which also walks you to places), M turns the sound off, H helps.

`/?quality=low|medium|high` overrides the automatic choice. The picture also adapts its resolution to keep the frame rate.

## Where things are

| | |
|---|---|
| `lib/booking/` | Booking rules. Plain TypeScript with an injected clock, one SQLite transaction per change, no Next imports |
| `app/api/` | The HTTP side of it, one thin file per address |
| `lib/client/bookings.ts` | The browser's view of the bookings; feeds the dialog and the Night Board on the wall |
| `components/reservations/` | The booking dialog |
| `components/room/` | Title card, buttons, room plan, help |
| `lib/room/experience.ts` | The room as a whole: input, what can be used, light, loop |
| `lib/room/surprise.ts` | What the red button does, second by second |
| `lib/room/` (others) | The suite, the cat, the village, the living room, snow, glass, fireworks, sound |
| `tools/` | How the models, textures and baked light were made (Blender and Python); not needed to run the app |
| `docs/DESIGN.md` | Story, coordinates, light conventions |

All models, textures, pictures and sounds were made for this room, in code. The sounds are synthesised in the browser.
Fonts: Federo, Sorts Mill Goudy and La Belle Aurore (SIL Open Font License, bundled through `@fontsource`).

## Limits beyond the specification

SPEC.md names no limit for these two. They are deliberate, and they only protect the hotel from requests no guest would send:

- `GET /api/availability` answers for up to 200,000 nights at a time, which is more than 500 years. Longer ranges get a `400`.
- The body of a request may be up to 1 MB long. Longer ones get a `400`.

The 100 characters of a guest's name are counted as Unicode code points, so a plain emoji is one character.

## How bookings stay safe

- A night can only have one row in the database, so two guests can never share one, whatever happens above it.
- Every change is a transaction that is on the disk before the guest gets an answer. Changes that arrive together share one flush.
- Expired holds and the waiting list are settled before every read and change, in the order in which things happened.
  Nothing depends on a timer, so it is also right after the server was off.
