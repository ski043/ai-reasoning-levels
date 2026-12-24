#!/bin/sh
# Assemble the room, then export it and bake its three light groups side by side.
#   python -m venv .venv && .venv/bin/pip install bpy==5.3.1 pillow numpy
#   PYTHON=.venv/bin/python blender/bake.sh [samples]
set -e
cd "$(dirname "$0")/.."
PY=${PYTHON:-python3}
"$PY" blender/build.py assemble
"$PY" blender/build.py export &
"$PY" blender/build.py sea &
for group in lamp sea sun; do "$PY" blender/build.py bake $group --samples "${1:-256}" & done
wait
