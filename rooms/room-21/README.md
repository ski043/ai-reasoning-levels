# Aurelia Suite · Room 21

A walkable suite on the ocean floor with a panoramic view of Aurelia Bank. The room costs **$480 USD per night**. Its calendar, holds, confirmed stays, refunds and waiting list all use the same SQLite database.

## Start the room

Use a current Node.js release with built-in SQLite, such as Node 24 or 26.

```sh
npm install && npm run build && npm start
```

Open `http://localhost:3000/` in a desktop browser with WebGL 2. The room can also run in a hotel iframe. After installation the app uses local files and needs no API key or separate service.

| Setting | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listener |
| `DATA_DIR` | `./data` | Directory for the booking database and its SQLite journal files |
| `HOLD_SECONDS` | `600` | Length of a new hold in seconds |

Keep the same data directory across restarts. A hold retains its original deadline even when the configured duration changes.

## Explore

Drag to look, scroll to zoom and use **W A S D** to walk. Hold **Shift** to move faster. The arrow keys turn and tilt the view. The guide in the lower corner lists the controls.

| Key | Action |
| --- | --- |
| **1** or **2** | Rest on the bed or sit in the armchair |
| **Esc** or a movement key | Stand up |
| **V** | Visit the window or return |
| **H** | Reset the view |
| **L** | Switch the lights |
| **R** | Press the red button |
| **M** | Enable or mute the original soundscape |
| **B** | Open reservations |

You can also click the furniture, lamps, window, table controls, brass bell and guest ledger. Sound starts muted. The room respects the browser’s reduced-motion preference for guided moves.

## Reserve a stay

Choose a check-in and check-out in **Book a stay**. Taken nights remain selectable for the waiting list. When all requested nights open up, the first waiting guest who fits is confirmed automatically. Check-out is exclusive and the calendar uses UTC.

**My stays** remembers booking IDs in the current browser. Save the ID to find a stay in another browser or an iframe that restricts storage. As required by the hotel API, endpoints need no login and the full booking list is accessible to clients.

The server sets prices and refunds in integer US cents. A unique database row reserves each occupied night. An immediate transaction processes expired holds in deadline order and assigns freed nights to the queue before another guest can claim them. The first request after downtime replays expiry events from the saved deadlines.

## Verification and sources

Run `npm test` after the production build. Tests launch isolated servers under `.work` and leave the hotel database untouched. They cover API validation, date and refund boundaries, concurrent allocation, restarts, waiting-list order, expiry and navigation around the room.

The original geometry, materials, print artwork and offline light baker are in `art`. Precomputed meshes and maps ship in `public/art`. Rebuilding them is optional. Use `npm run art` with a C++17-capable `clang++` if you change the models. The water, schools, whale shark, jellyfish, cabin shaders, navigation and Web Audio synthesis live in `app/suite`.
