# How the assets were made

Not needed to run the app. Blender's Python module (`pip install bpy numpy pillow scipy`) draws and bakes everything.

```bash
python tools/textures/make.py                                   # public/assets/tex
BAKE_DIR=/tmp/room python tools/blender/room.py prepare         # the suite and its lightmap layout
BAKE_DIR=/tmp/room python tools/blender/room.py bake space A    # then lamps, night, fire; for A and B
BAKE_DIR=/tmp/room python tools/blender/room.py finish          # public/assets/room_lm_*.webp
BAKE_DIR=/tmp/room python tools/blender/room.py export          # then: node tools/pack-models.mjs /tmp/room/room.raw.glb public/assets/room.glb
```

Baking needs the graphics processor for itself. `CYCLES_DEVICE=CPU` is slower, but nothing can interfere; a bake can also be
split (`bake fire B 28 2048 1`, `... 2`, and so on, then `merge B fire`).

`tools/blender/village.py`, `tools/blender/world.py` and `tools/cat/build.py` do the same for the village, the living room and
the cat; each explains its commands at the top.

`node tools/harness.mjs --entry tools/harness/room.ts --shots '[...]'` renders one module or the whole room in a headless
browser and saves pictures. `node tools/audio-check.mjs --out <folder>` renders the sounds to WAV and measures them.
