// Registers the fonts for canvas drawing before the editor shows. Titles must never be
// drawn with a fallback face, or the preview would differ from the export. The engine loads
// them; this is the same load, so no face is fetched twice.
import { loadFonts } from '../engine/fonts.ts';

export function loadCanvasFonts(): Promise<void> {
  return loadFonts();
}
