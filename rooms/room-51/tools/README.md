# How the room is made

The app does not need anything in this folder. It only needs `public/assets`. These are the sources of those files:
every model, texture, picture and light in the room comes from the scripts here. (The sounds are made in the
browser, in `room/audio.ts`.)

You need Blender 5.3, Google Chrome and, in a folder called `.dev`, a few packages:

    mkdir -p .dev && cd .dev && npm init -y && npm install playwright-core sharp meshoptimizer \
      @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions
    export BLENDER=/path/to/blender   # only if it is not in /Applications

Blender units: 1 unit = 5 cm, X = east, Y = north, Z = up. In the browser that becomes (X, Z, -Y).

| Step | Command | Makes |
|---|---|---|
| Printed things | `node tools/textures/label.mjs <name> <width> <height> [scale]` | `textures/out/<name>.png` from `textures/labels/<name>.html` |
| Materials | `make_*.py`, with Blender's own Python | the other pictures in `textures/out` |
| One group of props | `tools/bl tools/blender/assemble.py -- part --only bed` | `.dev/parts/bed.blend`. Do this for every file in `blender/props` |
| The whole room | `tools/bl tools/blender/assemble.py -- build` | `.dev/room.blend` |
| Light | `tools/bl tools/blender/assemble.py -- bake --atlas west --size 2048 --samples 80` | path-traced light in `.dev/bake`. Atlases: `shell` (2560), `west`, `east`, `outside` |
| Clean light | `tools/bl tools/blender/denoise.py --` | the same without noise, and `lightmaps.json` |
| Export | `tools/bl tools/blender/assemble.py -- export`, then `node tools/pack.mjs` | `room.glb`, `light_*.webp` |
| The lobby | `tools/bl tools/blender/lobby.py -- final`, then `-- encode` and `-- proxy` | `lobby*.webp`, `lobby_proxy.glb` |
| The night porter | `tools/bl tools/blender/cat.py`, then `node tools/pack.mjs` | `cat.glb` |

Light is baked in three layers (lamps, fire, window) that the browser mixes, which is how the light switch works.
`blender/lights.py` holds all lamps.

After every `build`, bake all four atlases again: Blender does not lay out the light maps the same way twice.
