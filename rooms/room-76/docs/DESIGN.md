# Suite 365 — The Year-Keeper's Suite

How the room is put together: story, floor plan, where the code lives and the
rendering rules that keep it fast. The booking API contract is `SPEC.md`; the
contracts between the 3D modules are in `world/types.ts`.

## The goal

"Make it the most unforgettable hotel room you can." It is New Year's Eve,
shortly before midnight. A desktop-browser visitor walks around a 3D room. It
must be beautiful at first glance, full of small delights, and run smoothly
(60 fps on an Apple M2 Max at 1600x900, devicePixelRatio capped at 1.5).

## The story

Suite 365 sits at the very top of the hotel tower. It is 23:57 on 31 December.
Outside: a snowbound city, early fireworks, a big illuminated clock tower.
Inside: firelight, champagne, a gramophone, gold "2027" foil balloons.
A guest card on the desk says the old year has to be carried out at midnight,
that the one who carries it is very large and very gentle, and that if you
cannot wait, there is a button.

**The red button**: the room unwraps like a present. Ceiling lifts away, walls
drift apart, gravity lets go, objects float, and THE YEAR WHALE — a colossal,
luminous sky whale — rises past the balcony, swims right over the open room
trailing stardust, spouts fireworks from its blowhole, sings, and dives away.
Then the room wraps itself up again. Pressable again and again.

**Midnight** (story clock 00:00, three minutes after entering): ten-second
countdown, twelve bell strokes, grand fireworks finale that writes "2027" in the
sky, confetti cannons in the room, Auld Lang Syne, a distant cameo of the whale.
The grandfather clock can be wound to relive it.

Art direction: 1920s Art Deco penthouse, warm against cold. Deep emerald and
midnight blue, brass/gold, ivory, oxblood velvet, herringbone parquet, black and
gold marble. Outside is cold moonlit blue; inside is amber. Elegant, not kitsch.

## Coordinates and layout (metres, three.js axes: X east, Y up, -Z north)

- Room interior: x in [-5, 5], z in [-4, 4], ceiling y = 3.8. Walls 0.2 thick,
  extending outward from the interior faces.
- Balcony: x in [-5, 5], z in [-6.8, -4.2], floor at y = 0, balustrade ~1.05 high
  along north, east and west edges.
- The hotel tower continues below (y < 0). City ground is at y = -180.
- Player eye height 1.65. Spawn (0, 1.65, 3.0) looking north (-Z).

North wall (z = -4): French double doors in the middle, opening x in [-1.2, 1.2]
with an arched top (about 3.3 high). Each leaf slides sideways into the wall, so
nothing sweeps through the room or the balcony; two tall arched windows, x in [-4.2, -2.2]
and [2.2, 4.2], sill 0.5, top about 3.2. This is the main view.
East wall (x = +5): king bed, headboard against the wall, about x in [2.7, 5],
z in [-1.7, 0.5]; nightstands with lamps at z ~ -2.2 and ~ 1.0; large art-deco
painting of a whale carrying a clock above the headboard.
West wall (x = -5): marble fireplace centred z = -0.5 with mantel clock, candles
and a sunburst mirror above; two velvet armchairs facing it around
(-3.1, z=-1.7) and (-3.1, z=0.8); low round table with champagne bucket and two
glasses around (-3.3, -0.45).
South wall (z = +4): entrance door at x = 0 with brass "365"; brass light switch
at about (0.85, 1.2, 3.98); writing desk (x in [-3.6, -2.0], z near 3.5) with
reservation ledger, vintage telephone, banker's lamp, guest card, chair;
grandfather clock in the south-west corner (-4.5, 3.6); gramophone on a cabinet
near (2.6, 3.55); a bookshelf in the south-east corner.
Middle: large art-deco rug; chandelier at (0, ~2.95, 0) hanging from the ceiling.
RED BUTTON: brass/marble pedestal at (1.55, 0, -2.6) with a glass cloche; clearly
visible from the spawn point.
Gold "2027" foil balloons with strings floating around (3.4, 2.7, 2.2); a few
extra balloons elsewhere.
Balcony: brass telescope at (3.0, 0, -6.1), bistro table and two chairs around
(-2.8, -5.5) with a lantern, two small snowy fir trees in planters near the back
corners, fairy lights along the balustrade and over the doors, snow on ledges
with a swept path.

Keep walkways at least 0.8 m wide. Colliders are axis aligned floor rectangles.

## Where the code lives

| Part | Files |
|---|---|
| page, HUD, input, renderer, story timeline | `app/page.tsx`, `components/Experience.tsx`, `components/hud`, `world/*.ts` |
| booking API and database | `app/api`, `lib/booking`, `tests`, `proxy.ts` |
| reservation ledger UI | `components/booking` |
| suite geometry and baked light | `blender`, `public/models`, `public/lightmaps`, `world/room` |
| city, sky, clock tower, fireworks | `world/exterior` |
| the whale, confetti, sparkles | `world/wonder` |
| synthesised sound and music | `world/audio` |

Everything visual and audible is made by this code; nothing is downloaded, and
the page makes no requests except to itself.

## Rendering conventions

- The scene renders into a half-float HDR buffer, then bloom and ACES tone
  mapping in post. Materials and shaders output linear HDR colour; colour canvas
  textures use `THREE.SRGBColorSpace`.
- Bloom starts at about 1.0: things that glow need values of 2 to 8.
- No real-time shadow maps and no added THREE lights. Light comes from the baked
  lightmaps, emissive materials, environment maps and shader uniforms.
- No `scene.fog`; haze lives in the shaders that need it.
- Frame budget: under 10 ms of GPU on an Apple M2 Max, under about 350 draw
  calls, particles animated in vertex shaders, no per-frame allocations.
