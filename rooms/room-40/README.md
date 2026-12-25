# The Northstar · Sleeper suite 40

A private observation car on a Christmas Eve journey through the mountains.
Use a desktop browser with WebGL 2 and a recent Node.js release with built-in
SQLite. The app was built and tested with Node 26.

```sh
npm install && npm run build && npm start
```

The app listens on `PORT` (default `3000`). It creates a SQLite database in
`DATA_DIR` (default `./data`) on first use. Keep that folder across restarts.
The room costs $280 per night. Holds last `HOLD_SECONDS` seconds (default 600).
Stay dates and refund cutoffs use UTC.

## Explore

Drag to look around. Walk with WASD, use the arrow keys to turn and move, or
click a clear spot on the floor. The lamps, brass switch, gramophone, red
button, ticket and key all respond to clicks.

| Key | Action |
| --- | --- |
| V or 1–7 | Open Views or move directly to a viewpoint |
| L | Switch the cabin lights |
| M | Toggle music and carriage sounds |
| R | Press the red button |
| B | Open reservations |
| H | Hide or show the controls |
| Esc | Close the open panel, restore controls or return to the suite |

Select an unavailable stay to join the waiting list. Use **My stays** to
manage a reservation by reference, including from another browser. Keep the
reference if browser storage is blocked. After confirmation, **View ticket**
prints the name and dates on the desk ticket for this visit.

## Verification and artwork

Run `npm test` after a production build. The tests start local Next.js
processes with temporary databases. They exercise concurrent requests, first
startup, conflicts, cancellations, UTC boundaries, forced shutdowns and
ordered promotion while the server is offline.

All models, prints, lighting and sounds are authored in this project. The
ready-to-run carriage files are in `public/carriage`. The optional command
`npm run art -- --final` rebuilds them using procedural geometry, canvas
drawings and a C++17 light baker. Only this step needs `clang++`. The scenery,
animations and Web Audio score run locally in the browser.
