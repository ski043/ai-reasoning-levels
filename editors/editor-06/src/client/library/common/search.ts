// Finds things by any of their words, in any order, from the first letters on. If nothing fits, small typing mistakes
// are forgiven.

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const wordsOf = (s: string) => fold(s).split(/[^\p{L}\p{N}#%]+/u).filter(Boolean);

/** Whether two words differ by at most `max` letters that are missing, wrong or swapped. */
function isNear(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let before: number[] = [], row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length] <= max;
}

/** How well one typed word fits, 0 for not at all. */
function fit(asked: string, name: string[], more: string[], loose: boolean): number {
  if (name.includes(asked)) return 6;
  if (name.some((w) => w.startsWith(asked))) return 5;
  if (more.includes(asked)) return 3;
  if (more.some((w) => w.startsWith(asked))) return 2;
  if (asked.length > 2 && name.some((w) => w.includes(asked))) return 1;
  if (!loose || asked.length < 4) return 0;
  const max = asked.length > 7 ? 2 : 1;
  return [...name, ...more].some((w) => isNear(asked, w, max) || isNear(asked, w.slice(0, asked.length), max)) ? 0.5 : 0;
}

/** The items that fit all typed words, best first; all of them in their order without a query. */
export function search<T>(items: readonly T[], query: string, textOf: (item: T) => { name: string; words?: string }): T[] {
  const asked = wordsOf(query);
  if (!asked.length) return [...items];
  const texts = items.map((item) => { const t = textOf(item); return { item, name: wordsOf(t.name), more: wordsOf(t.words ?? '') }; });
  const run = (loose: boolean) => texts
    .map(({ item, name, more }) => { const fits = asked.map((a) => fit(a, name, more, loose)); return { item, score: fits.every(Boolean) ? fits.reduce((a, b) => a + b, 0) : 0 }; })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.item);
  const exact = run(false);
  return exact.length ? exact : run(true);
}
