import fs from 'node:fs';
import path from 'node:path';
import { GlobalFonts } from '@napi-rs/canvas';
import { FONTS_DIR } from './config.ts';

const BUNDLED_FONTS: Array<[string, string]> = [
  ['Inter.ttf', 'Inter'],
  ['Montserrat.ttf', 'Montserrat'],
  ['PlayfairDisplay.ttf', 'Playfair Display'],
  ['JetBrainsMono.ttf', 'JetBrains Mono'],
  ['Oswald.ttf', 'Oswald'],
];

let registered = false;

export function registerServerFonts(): void {
  if (registered) return;
  registered = true;
  for (const [filename, family] of BUNDLED_FONTS) {
    const fullPath = path.join(FONTS_DIR, filename);
    if (fs.existsSync(fullPath)) {
      GlobalFonts.registerFromPath(fullPath, family);
    }
  }
}
