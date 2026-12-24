#!/bin/bash
# Installs and builds everything inside this folder.
set -e
cd "$(dirname "$0")"

command -v node >/dev/null || { echo "Node.js 22.18 or newer is needed." >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' || { echo "Node.js 22.18 or newer is needed. This is $(node -v)." >&2; exit 1; }
command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || { echo "ffmpeg and ffprobe must be on the PATH." >&2; exit 1; }

export npm_config_cache="$PWD/.cache/npm" npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
echo "Installing packages…"
npm ci --no-progress --loglevel=error || npm install --no-progress --loglevel=error

echo "Building…"
mkdir -p build
npm run --silent build

# The model for automatic captions (77 MB). Everything else works without it.
M=models/whisper
if [ ! -f "$M/.complete" ]; then
  echo "Downloading the speech model for automatic captions…"
  mkdir -p "$M/onnx"
  U=https://huggingface.co/onnx-community/whisper-base_timestamped/resolve/main
  ok=1
  for f in config.json generation_config.json preprocessor_config.json tokenizer.json tokenizer_config.json onnx/encoder_model_quantized.onnx onnx/decoder_model_merged_quantized.onnx; do
    curl -fsSL --retry 3 --connect-timeout 20 -o "$M/$f.part" "$U/$f" && mv "$M/$f.part" "$M/$f" || { ok=0; break; }
  done
  if [ $ok = 1 ]; then touch "$M/.complete"; else echo "The speech model could not be downloaded. Automatic captions stay off until you run ./setup.sh again."; rm -rf "$M"; fi
fi
rm -rf .cache
echo "Done. Start Kerf with ./start.sh"
