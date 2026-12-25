// Loads the bundled and the uploaded fonts under the family names of shared/fonts.ts, so
// text on the preview canvas is set in exactly the faces the export uses.
import { api } from '../api.ts';
import { addCustomFont, customFontDef, FONTS, knownFont, removeCustomFont } from '../../../shared/fonts.ts';
import type { FontDef } from '../../../shared/fonts.ts';
import type { UserFont } from '../../../server/types.ts';

/** rises with every font that arrives or goes; text drawn before that has to be drawn again */
export const fontState = { generation: 0 };

/** the server refuses more (server/fonts/store.ts) */
const MAX_FONT_BYTES = 30 * 1024 * 1024;

const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;
/** the uploaded fonts this page has loaded, by key */
const uploaded = new Map<string, FontFace>();
let refreshing: Promise<void> | null = null;
/** unknown font keys of a project that the list has already been asked for */
const asked = new Set<string>();

const possible = () => typeof document !== 'undefined' && typeof FontFace !== 'undefined';

export function onFontLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed(): void {
  fontState.generation++;
  for (const fn of listeners) fn();
}

async function load(font: FontDef, url: string): Promise<FontFace | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      // every weight is claimed, so that the browser never fattens a face on its own
      const face = new FontFace(font.family, `url("${url}")`, { weight: '1 1000' });
      await face.load();
      document.fonts.add(face);
      return face;
    } catch (e) {
      if (attempt === 3) console.warn(`font ${font.label} did not load`, e);
      else await new Promise((r) => setTimeout(r, 500 * 4 ** attempt));
    }
  }
  return null;
}

async function add(font: UserFont): Promise<boolean> {
  const def = customFontDef(font.key, font.name, font.cap);
  const face = await load(def, api.fontFileUrl(font.key));
  if (!face) return false;
  const before = uploaded.get(font.key);
  if (before) document.fonts.delete(before);
  uploaded.set(font.key, face);
  // only now: until the face is there, its text keeps the fallback font
  addCustomFont(def);
  changed();
  return true;
}

function drop(key: string): void {
  const face = uploaded.get(key);
  if (!face) return;
  document.fonts.delete(face);
  uploaded.delete(key);
  asked.delete(key);
  removeCustomFont(key);
  changed();
}

/** brings the uploaded fonts in line with the server: others may add and remove some */
export function refreshFonts(): Promise<void> {
  if (!possible()) return Promise.resolve();
  refreshing ??= (async () => {
    // only what was here before the question was asked can be missing from the answer
    const had = [...uploaded.keys()];
    const list = await api.listFonts();
    const keys = new Set(list.map((f) => f.key));
    for (const key of had) if (!keys.has(key)) drop(key);
    await Promise.all(list.filter((f) => !uploaded.has(f.key)).map(add));
  })()
    .catch((e) => console.warn('the list of fonts could not be loaded', e))
    .finally(() => (refreshing = null));
  return refreshing;
}

/** for a project that names a font this page does not know (added elsewhere, for example) */
export function wantFont(key: string | undefined): void {
  if (!key?.startsWith('custom-') || knownFont(key) || asked.has(key)) return;
  asked.add(key);
  void loadFonts().then(() => (knownFont(key) ? undefined : refreshFonts()));
}

/** upload a font file and make it usable; resolves with its key */
export async function addFontFile(file: File): Promise<string> {
  if (file.size > MAX_FONT_BYTES) throw new Error('This font file is larger than 30 MB.');
  try {
    // what the browser cannot read could not be shown in the preview
    await new FontFace('RS check', await file.arrayBuffer()).load();
  } catch {
    throw new Error('This file could not be read as a font. Choose a TTF or OTF file.');
  }
  const font = await api.uploadFont(file, file.name);
  if (!uploaded.has(font.key) && !(await add(font))) throw new Error('The font was added but could not be loaded. Reload the page.');
  return font.key;
}

/** removes a font for everyone; the server refuses while a project uses it */
export async function deleteFont(key: string): Promise<void> {
  await api.deleteFont(key);
  drop(key);
}

/** resolves when every font has been loaded or given up on */
export function loadFonts(): Promise<void> {
  if (!possible()) return Promise.resolve();
  loading ??= Promise.all([
    ...FONTS.map(async (font) => {
      if (await load(font, api.fontUrl(font.file))) changed();
    }),
    refreshFonts(),
  ]).then(() => {});
  return loading;
}
