#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "Installing dependencies..."
npm install --no-audit --no-fund

# Ensure bundled offline fonts exist
mkdir -p assets/fonts
if [ ! -f assets/fonts/Inter.ttf ]; then
  curl -fsSL "https://github.com/google/fonts/raw/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf" -o assets/fonts/Inter.ttf
fi
if [ ! -f assets/fonts/SpaceGrotesk.ttf ]; then
  curl -fsSL "https://github.com/google/fonts/raw/main/ofl/spacegrotesk/SpaceGrotesk%5Bwght%5D.ttf" -o assets/fonts/SpaceGrotesk.ttf
fi
if [ ! -f assets/fonts/Oswald.ttf ]; then
  curl -fsSL "https://github.com/google/fonts/raw/main/ofl/oswald/Oswald%5Bwght%5D.ttf" -o assets/fonts/Oswald.ttf
fi
if [ ! -f assets/fonts/PlayfairDisplay.ttf ]; then
  curl -fsSL "https://github.com/google/fonts/raw/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf" -o assets/fonts/PlayfairDisplay.ttf
fi
if [ ! -f assets/fonts/JetBrainsMono.ttf ]; then
  curl -fsSL "https://github.com/google/fonts/raw/main/ofl/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf" -o assets/fonts/JetBrainsMono.ttf
fi

echo "Building client and server..."
npm run build

echo "Setup complete."
