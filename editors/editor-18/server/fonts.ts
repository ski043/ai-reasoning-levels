import { createRequire } from 'node:module';
import { join } from 'node:path';
import { GlobalFonts } from '@napi-rs/canvas';
import { fontFiles } from '../shared/fonts.ts';
import { ROOT } from './config.ts';

export function registerFonts(): void {
  for (const f of fontFiles()) {
    if (!GlobalFonts.registerFromPath(join(ROOT, 'node_modules/@fontsource', f.file), f.alias)) {
      console.warn('Font could not be loaded:', f.file);
    }
  }
}
export const require = createRequire(import.meta.url);
