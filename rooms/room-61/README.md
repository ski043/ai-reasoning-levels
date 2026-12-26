# Starlight Suite · Room 61

This Next.js app uses Three.js for the suite, Web Audio for music and effects, and Node’s built-in SQLite module for the front desk. The production build runs offline. It was tested on Node 26.15.1 in desktop Chrome with WebGL 2.

```sh
npm install && npm run build && npm start
```

The app uses `PORT` (default 3000), `DATA_DIR` (default `./data`) and `HOLD_SECONDS` (default 600). Keep the entire data directory together, including SQLite’s journal files. The hotel rate is $320 a night.

## Exploring

- Drag to look around. Walk with WASD or click a spot on the floor. The arrow keys move forward, back and turn.
- Walk through the central opening or choose **Balcony**. Press R to return to the starting view.
- Click the wall switch or a lamp to change the lighting. Click the gramophone for music. L and M also operate the lights and sound.
- Press the red button to ring in the new year. The sequence can be replayed.
- Choose **Book a stay**, click the suite door or press B to open reservations. **My stays** remembers bookings on this device. Save your booking ID to look up a stay from another browser.

## Testing

After building, run `npm test` for the API, concurrent requests and restart recovery. Run `TEST_BROWSER=1 npm test` to include the embedded room and booking flows in locally installed Chrome. Tests start their own servers on temporary ports and use isolated databases.
