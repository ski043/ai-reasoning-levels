# The Mitzihorn Suite: design

## The idea

A small, warm, 1930s Alpine grand-hotel room. New Year's Eve, a few minutes to midnight. Snow outside,
a little village, and a dark twin-peaked mountain: *the Mitzihorn (dormant)*.

Then the guest walks to the window and the mountain **opens its eyes**. It is an enormous black cat, asleep
on the table. The hotel, the village and the snow are inside a **snow globe**, standing on a table in a giant,
dim, firelit living room. The "stars" are the lights of a giant Christmas tree.

Midnight never comes: the clock always sticks just before twelve. Next to the balcony door is a red button:
"MIDNIGHT - in case of delay, press." Pressing it rings a tiny service bell. The cat hears it, its pupils go wide,
and it **bats the globe**. The pads of a giant paw squash against the glass, the world tilts, a blizzard whirls,
loose things float through the room, the lights flicker. It settles. The jolt has unstuck the clock: twelve bongs,
and the village's own tiny fireworks go off *inside the globe*, all around the balcony, mirrored in the glass and in
the cat's eyes, while it follows the rockets like toys. Then the cat blinks slowly at the guest, and the clock
slips back to a few minutes to midnight. The button lights up again.

Tone: dry, affectionate, precise hotel English. Never zany. Visual target: **macro photography of a real,
expensive miniature**, plus a real, tactile hotel room. Not low-poly, not cartoon, not neon.

## Palette (sRGB)

pine green `#12302B`, deep pine `#0B1F1C`, burgundy velvet `#5A1422`, walnut `#4A2C1A`, cream `#EADFC8`,
brass `#C79A4B`, signal red `#D8231F`, night blue `#0B1530`, ember `#FF8A3C`, lamp light ~2700 K.

## World coordinates (three.js: metres, Y up, the guest looks towards -Z to see the view)

All constants live in `lib/room/layout.ts`. Import them, do not copy them.

- Room interior: x -3.6..3.6, z -3.4..3.4, y 0..3.3. Window wall is at z = -3.4, its outside face at z = -3.7.
- French door in the window wall, x -0.85..0.85, up to y 2.75. Side windows x +-(1.55..2.85), y 0.45..2.75.
- Balcony slab: x -2.6..2.6, z -5.6..-3.7, floor y = -0.02, railing 1.05 high. The guest's eye is at y = 1.62.
- The hotel is three storeys high; the suite is on the top one. The snow-covered ground is at y = -9.
- Glass globe: sphere, centre (0, 1, -10), radius 36. It meets the ground in a circle of radius ~34.6.
- The table that the globe stands on: y = -12.
- The cat, asleep: body centre about (4, -4, -92), head centre about (3, 3, -82). Head ~16 wide without ears, loaf ~34 wide,
  ear tips at y ~ +14. That reads as a mountain through the window. When curious its face comes to about (0, 3, -57).
- The giant living room is only ever a blurred panorama at infinity.

Blender is Z-up: three (x, y, z) = blender (x, z, -y). The glTF exporter converts by itself.

## Light and colour convention

- Everything renders in **linear HDR** into a half-float target. The engine does bloom, exposure, AgX tone mapping, grain.
  So custom `ShaderMaterial`s output linear scene colour and end with `#include <tonemapping_fragment>` and
  `#include <colorspace_fragment>` (no-ops in the engine, correct in a plain test page).
- White paper under the room lamps is about 1.0. Outside at night, lit snow is about 0.05-0.25, the cat's fur 0.005-0.08,
  lamps and tree bulbs 4-20 (they must bloom), fireworks 10-60.
- Key light outside: warm fire glow from the right (+X, slightly behind the globe), dim coloured tree light from the
  left (-X), cold blue night from the giant window behind the cat (-Z), which gives the cat its rim light.

## Performance budget

60 fps at 1920x1080 on an integrated laptop GPU, whole scene. Therefore: baked light, few draw calls (merge or instance),
no real-time shadow maps, no per-frame allocations, textures <= 2048 unless stated. Every module takes
`quality: "low" | "medium" | "high"` where it has something to scale.

## House rules for the code

- All visuals and sounds are made in code. Nothing ready-made is downloaded, and the page never talks to another machine.
- Modules in `lib/room` are plain classes without React. Everything a guest reads lives next to the component that shows it.
