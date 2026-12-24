# The Lantern Room

One room of a hotel at the bottom of the ocean: the top of a lighthouse that sank standing up in 1897, 3,800 metres down and still lit. Next.js, Three.js and SQLite. `SPEC.md` is the contract with the hotel.

```sh
npm install && npm run build && npm start
npm test        # needs the build; starts its own servers on free ports
```

| Variable | Default | |
|---|---|---|
| `PORT` | `3000` | |
| `DATA_DIR` | `./data` | Holds `bookings.db`. Created if missing. |
| `HOLD_SECONDS` | `600` | |

Node 22.13 or newer is required, because the bookings are stored with Node's built-in SQLite. Nothing else has to be installed or running.

## Where things are

- `lib/booking`: the booking rules and the store. `store.ts` settles every hold that has run out, in order and at its exact instant, before it answers anything.
- `app/api`: the HTTP side.
- `components`: the log book and the page around the room.
- `lib/room`: the 3D room, the sea, the ride and the sound. All sound is synthesised in the browser.
- `blender`: Python that models the room, paints its textures and bakes its light into `public/room`. Only needed to change the room; see `blender/bake.sh`.

Everything in the room was made for it. The two typefaces, Old Standard TT and Work Sans, are open source and served from this app.
