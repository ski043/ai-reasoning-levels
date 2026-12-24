# Room 9 — The Lantern Deep

A hotel room 3,800 m down. `npm install && npm run build && npm start` (Node 22.13 or newer).

**Controls:** drag to look, W A S D to walk, arrows / Q E to turn, click things. `L` lamps, `B` booking ledger.

- `lib/booking.ts` — booking rules and SQLite storage (`node:sqlite`, in `DATA_DIR`)
- `app/api/` — the API from SPEC.md
- `app/room/` — the 3D room, the ocean, the Night Porter and the synthesised sound
- `app/Ledger.tsx` — the booking panel

Every visual and sound is generated in code; there are no asset files.
