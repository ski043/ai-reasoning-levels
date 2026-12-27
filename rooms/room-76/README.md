# Suite 365 — The Year-Keeper's Suite

An Art Deco penthouse at three minutes to midnight on New Year's Eve, with the
booking system behind it.

## Run it

```sh
npm install && npm run build && npm start
```

Needs Node 22.13 or newer (the database is the built-in `node:sqlite`). No
internet connection, keys or extra services are needed once installed.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | port to listen on |
| `DATA_DIR` | `./data` | where bookings are stored |
| `HOLD_SECONDS` | `600` | how long a hold lasts |

The booking API is the one defined in `SPEC.md`.

The page also works in a strictly sandboxed iframe (`sandbox="allow-scripts"`).
For that, the API answers cross-origin requests whose `Origin` is `null`. Any
site can send such a request from a sandboxed iframe of its own, so if you do
not need this, remove the `/api` headers rule in `next.config.ts`.

## In the room

| Do | How |
|---|---|
| Look around | drag |
| Walk | `W` `A` `S` `D` or arrow keys, or click the floor (`Shift` to run) |
| Use something | click it, or face it and press `E` |
| Book a night | `B`, the Reserve button, or the ledger or telephone |
| Lights / sound / hints | `L` / `M` / `H` |

Worth finding: the light switch by the door, the balcony, the red button, the
grandfather clock (it winds the story to midnight), the gramophone, the
champagne and the telescope.

## Layout

- `app/api`, `lib/booking` — booking API and database
- `components/booking` — the reservation ledger
- `world` — the 3D room, city, sound and story
- `blender` — the script that models the suite and bakes its light
- `tests` — API tests: `npm run build && node --test tests/`

Every model, texture and sound is made by the code in this folder; nothing is
downloaded. The built model and lightmaps are included under `public/`, so
Blender is only needed to change them:

```sh
python blender/build.py   # needs Blender's "bpy" module, 12–22 minutes
```
