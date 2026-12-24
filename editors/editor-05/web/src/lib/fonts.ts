import { closestWeight, fontFamily, type FontFamily } from '../../../shared/text/fonts.ts';

/** The fonts of titles, also for normal page text: in the font list and while typing. */

const loaded = new Map<string, Promise<void>>();
export const cssFont = (name: string | undefined): string => `"K ${fontFamily(name).name}"`;

export function loadCssFont(name: string | undefined): Promise<void> {
  const family: FontFamily = fontFamily(name);
  let job = loaded.get(family.name);
  if (!job) {
    job = Promise.all(family.files.map(async (f) => {
      const face = new FontFace(`K ${family.name}`, `url("/fonts/${f.file}")`, { weight: typeof f.weight === 'number' ? String(f.weight) : `${f.weight[0]} ${f.weight[1]}`, style: f.italic ? 'italic' : 'normal' });
      document.fonts.add(await face.load());
    })).then(() => undefined, () => undefined);
    loaded.set(family.name, job);
  }
  return job;
}

export const cssWeight = (name: string | undefined, weight: number | undefined): number => closestWeight(fontFamily(name), weight);
