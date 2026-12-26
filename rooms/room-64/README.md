# Tsukimi · Suite 64

A walkable cedar suite overlooking a lantern-lit mountain lake just before midnight. The room, generated art and reservation service run as one Next.js application.

## Run

Use Node.js 22.13 or later with the built-in SQLite module. The 3D room needs a desktop browser with WebGL 2.

```sh
npm install && npm run build && npm start
```

Open the root page on the configured port. The app works in an iframe and needs no external service, media host or API key at runtime.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Directory for the SQLite database and journal files |
| `HOLD_SECONDS` | `600` | Lifetime of new holds |

## Visit

Drag to look. Use WASD to walk, hold Shift for a faster walk, or click the floor to choose a destination. The arrow keys move and turn. Click an object or face a nearby object and press E.

| Key | Action |
| --- | --- |
| B | Walk to the balcony or return |
| Home | Return to the entrance |
| L | Operate the switch on the left doorpost |
| M | Enable or mute the synthesized soundscape |
| T | Read the innkeeper’s note by the tea |
| R | Press the red button and watch the lake |
| K | Open reservations |
| ? | Open the guide |
| Esc | Close the open panel |

Select **Book a stay** or use the rotary phone at the back of the room. Pick a check-in and check-out. Dots mark occupied nights. If your stay includes one, the desk offers the waiting list. **My stays** shows bookings saved on this device and accepts a booking ID from any device. Keep a copy of the ID, especially when browser storage is restricted.

## Reservations

The API follows [SPEC.md](SPEC.md). The server sets the rate and computes totals and refunds in cents using UTC dates. SQLite uses full synchronization, a write-ahead log and an immediate transaction for each operation on booking data. The transaction applies elapsed hold deadlines in chronological order and promotes eligible guests in creation order before a new guest can claim the nights. An availability response streams from a snapshot so a long date range does not keep the transaction open.

## Verification

Run these after the production build. Each suite creates and removes its own database and starts local app processes on temporary ports.

```sh
npm test
npm run test:browser
```

The API tests cover validation, pricing, cancellation, competing processes, queue order, crash recovery, offline expiry and a seeded comparison with a nightly calendar. Browser tests use Playwright and locally installed Chrome. They check the iframe controls, rendered lighting, sound, the repeatable midnight sequence and the guest booking flow. Set `SOFTWARE_GL=1` for the software-rendering test path.

## Making the room

The generated models and maps in `public/art` are ready to serve. The TypeScript modelling tools build the furnishings, textiles and architecture from geometric surfaces. The C++ baker traces lamp light, moonlight, contact shadows and bounced light into texture charts. Python generates the wood grain, fabrics, painted screens and mountain panorama. The browser draws the village, water, fireworks, blossoms and swimming koi with Three.js and custom shaders. Web Audio synthesizes the strings, bells, wind and other sounds.

To regenerate the art locally, use a C++17 compiler and a Python virtual environment with NumPy, Pillow and SciPy. The following commands overwrite the generated art.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install numpy Pillow scipy
mkdir -p .checks public/art
.venv/bin/python tools/materials.py
.venv/bin/python tools/paintings.py
.venv/bin/python tools/sky.py
sh tools/build-art.sh
```
