#!/bin/sh
set -eu
mkdir -p .checks public/art
node_modules/.bin/tsx tools/inn.ts "${1:-46}"
node tools/reduce.mjs
c++ -O3 -ffast-math -std=c++17 -pthread tools/bake.cpp -o .checks/bake
.checks/bake "${2:-34}"
.venv/bin/python - <<'PY'
from PIL import Image, ImageFilter
im=Image.open('.checks/radiance.ppm')
im=im.filter(ImageFilter.GaussianBlur(.65))
im.save('.checks/light.webp',lossless=True,method=3)
PY
cp .checks/suite.bin.gz .checks/suite-small.bin.gz public/art/
cp .checks/light.webp public/art/light.webp
du -h public/art/suite.bin.gz public/art/light.webp
