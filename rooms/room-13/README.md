# Room 13 · Hill View

A hotel room 3,812 metres down, with one great round window. Outside is a hill that has not
moved in nine hundred years. There is a red button. Please leave it alone.

## Run it

```sh
npm install && npm run build && npm start     # http://localhost:3000
```

Needs Node 22.13 or newer. No services, keys or network are needed at run time.

| Variable       | Default  | Meaning                               |
| -------------- | -------- | ------------------------------------- |
| `PORT`         | `3000`   | Where to listen                       |
| `DATA_DIR`     | `./data` | Where the booking database lives      |
| `HOLD_SECONDS` | `600`    | How long a held room stays held       |

## In the room

Drag to look, **W A S D** or the arrow keys to walk, scroll to zoom. Click the floor to walk
there, and click things to use them or read about them. The bar along the bottom jumps to the
places worth seeing.

- **Light switch**: beside the window. Lamps off shows a different room.
- **Window**: the hill, the neighbours' towers, fish, jellyfish. Sit on the window seat.
- **Red button**: under its glass dome. It does one thing, and can be pressed again afterwards.
- **Reservations**: the button at the top right, the guest ledger on the desk, the desk bell or
  the tide calendar. The tide calendar, the slate and the ledger in the room are painted from
  the live booking data.

## Booking system

The API is exactly the one in [SPEC.md](SPEC.md). Data is kept in SQLite (`node:sqlite`, built
into Node) at `DATA_DIR/hotel.db`, in WAL mode with full syncing.

- Each occupied night is one row whose primary key is the date, so a night cannot be sold twice
  even if the code above it were wrong.
- Every request runs in one `BEGIN IMMEDIATE` transaction, which first expires the holds that
  have run out and serves the waiting list as of each of those moments. This needs no timer and
  gives the same result if the app was switched off when a hold ran out.

```sh
npm run build && npm run test:api     # end-to-end tests against SPEC.md on a scratch DATA_DIR
```

## How it is made

Nothing is downloaded: the models are built by script in Blender, the lighting is baked in
Cycles, the textures and pictures are painted on canvases when the page loads, and every sound,
including the waltz, is synthesised with WebAudio.

| Folder          | Contents                                                       |
| --------------- | -------------------------------------------------------------- |
| `lib/booking`   | Dates, database, booking rules, HTTP helpers, browser client   |
| `app/api`       | The API routes                                                 |
| `lib/room`      | The 3D room: engine, shaders, the sea, the neighbour, sound    |
| `components`    | The page around the room and the reservations panel            |
| `blender`       | Scripts that build and light the models in `public/room`       |

### Rebuilding the models (optional)

The built files in `public/room` are part of the project, so this is only needed after changing
the scripts. It uses Blender as a Python module and takes a while on a GPU.

```sh
python3.13 -m venv .tools/venv
.tools/venv/bin/pip install bpy==5.3.1 numpy pillow
.tools/venv/bin/python blender/build_creature.py
BAKE_SAMPLES=128 .tools/venv/bin/python blender/build_room.py bake
```
