// The colours of tokens.css for drawing on a canvas.
const NAMES = { ink: '--ink', bench: '--bench', signal: '--signal', shade: '--on-picture', scrim: '--scrim' } as const;
type Colors = Record<keyof typeof NAMES, string> & { font: string; number: string };

let read: Colors | null = null;
export function colors(): Colors {
  if (read) return read;
  const style = getComputedStyle(document.documentElement), value = (name: string) => style.getPropertyValue(name).trim();
  const all = Object.fromEntries(Object.entries(NAMES).map(([k, name]) => [k, value(name)])) as Record<keyof typeof NAMES, string>;
  read = { ...all, font: value('--type-label-strong'), number: value('--type-number') };
  return read;
}
