# The Drowned Light

A hotel room at the bottom of the ocean: the lantern room of a lighthouse that slid
into the sea in 1911 and never went dark. Guests walk around in it, and book it in the
logbook on the keeper's desk. `SPEC.md` is the contract with the hotel.

## Running it

```sh
npm install && npm run build && npm start
```

| Variable | Default | |
|---|---|---|
| `PORT` | `3000` | |
| `DATA_DIR` | `./data` | holds `bookings.sqlite` |
| `HOLD_SECONDS` | `600` | how long a hold lasts |

Node 22.13 or newer is needed, because the database is the SQLite built into Node.
`npm run build && npm test` runs the tests, the second half of them against the built app.

`/?inside` skips the way in.

## In the room

- **Light switch**: the copper lever in front of the lamp puts out the great lamp. The room is another one in the dark.
- **Window**: all the way round. The telescope shows the hotel.
- **Red button**: "Fog horn. Do not sound." It takes about a minute, then it can be pressed again.
- **Booking**: the logbook on the desk, or the first button at the bottom. A held room lights a candle that burns down with the hold.

## Where things are

| | |
|---|---|
| `lib/server/booking-store.ts` | the booking system: all rules, holds and the waiting list, one transaction per request |
| `lib/server/validation.ts` | what counts as a valid request |
| `app/api` | the API of `SPEC.md`, as thin routes over the store |
| `components`, `lib/client` | the page on top of the 3D room, and the logbook |
| `lib/room` | the room itself, drawn with Three.js; `engine.ts` is the way in, `sound.ts` makes every sound while it plays |
| `public/room` | model, textures and baked light, all made by the scripts in `art` |
| `art` | Python scripts that paint the textures, and build and light the room in Blender. Not needed to run the app. |

## Good to know

- A `PATCH` to a booking that does not exist is a 404, whatever its body says.
- Spaces at either end of a guest's name are dropped.
- One request can ask for the availability of up to 36,600 nights.
- The room draws fewer points when a computer cannot keep up, and goes back to more later.
