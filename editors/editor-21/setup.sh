#!/bin/sh
# Installs and builds everything. Needs the internet (npm packages and the speech model).
set -e
cd "$(dirname "$0")"

node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 23 || (major === 23 && minor < 6)) {
  console.error("Node 23.6 or newer is needed (found " + process.version + ").");
  process.exit(1);
}'
command -v ffmpeg >/dev/null || { echo "ffmpeg is not on the PATH."; exit 1; }
command -v ffprobe >/dev/null || { echo "ffprobe is not on the PATH."; exit 1; }

# Keep every download cache inside this folder: nothing is written elsewhere, and a
# damaged or root-owned cache in the home directory cannot break the setup.
export npm_config_cache="$PWD/.cache/npm"
export ONNXRUNTIME_NODE_INSTALL_CUDA=skip

npm ci --no-audit --no-fund --foreground-scripts

# The export renderer needs its native graphics module.
smoke='const gl=require("gl")(4,4,{}, {contextType:"webgl2"}); if(!gl) process.exit(1)'
if ! node -e "$smoke" >/dev/null 2>&1; then
  echo "Fetching the graphics module again..."
  (cd node_modules/gl && (npx --no-install prebuild-install || npx --yes node-gyp rebuild --devdir=../../.cache/node-gyp))
  node -e "$smoke"
fi

npm run build

# Automatic captions are optional: without the model everything else still works.
node scripts/model.ts || echo "WARNING: the speech model could not be downloaded; automatic captions are disabled."

echo "Setup finished. Start with ./start.sh"
