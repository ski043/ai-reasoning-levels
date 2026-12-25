# Room 53: The Snow Globe Suite

One room of the Christmas hotel: a candlelit cabin you can walk around in, and
the booking system behind it.

## Run it

```sh
npm install && npm run build && npm start
```

Needs Node 22.13 or newer (the database is Node's built-in SQLite). `PORT`,
`DATA_DIR` and `HOLD_SECONDS` work as described in [SPEC.md](SPEC.md). Nothing
is fetched from outside at run time.

`DATA_DIR` holds the bookings (`bookings.db`) and `frame.key`, a secret that lets
this room's own page reach its API when a hotel shows it in a sandboxed iframe
without letting other websites do the same.

## In the room

| | |
| --- | --- |
| Walk | `W` `A` `S` `D` or arrow keys, or click the floor |
| Look, zoom | drag, scroll |
| Use things | click them, or `E` for whatever is in front of you |
| Light switch | by the window, or `L` |
| Book a stay | the telephone on the desk, the wall calendar, or `B` |
| Sound | `M` |
| Step back | `Esc` |

The snow globe on the table holds this very room, with a very small you in it.
The red button next to it says please do not shake.

There is more to find: switch the lights off and look at the floor and the
ceiling, look out of the window, and try the cat, the music box and the clock.

## Where things are

| | |
| --- | --- |
| `app/api/`, `lib/booking/` | the booking API from SPEC.md |
| `components/booking/` | the guest ledger (the drawer on the page) |
| `room/scene/` | the room's geometry and materials, all made in code |
| `room/engine/` | rendering, walking, clicking, the red button |
| `room/outside/` | the village beyond the window |
| `room/audio/` | every sound, synthesised in the browser |
| `room/characters/` | the cat and the guest |
| `tools/bake/` | a small path tracer that bakes the room's lighting |
| `public/bake/` | the baked result that the page loads |

Everything you see and hear is made by this code. No models, textures, images or
audio were downloaded.

## Working on it

These run TypeScript directly, so they need Node 22.18 or newer.

```sh
npm test                       # booking rules
node tools/bake/bake.ts        # rebake the lighting after changing the room
node tools/bake/bake.ts --draft   # quicker and rougher
```
