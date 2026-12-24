// Contact sheets for looking at: node scripts/run-ts.mjs test/render/sheets.ts <folder> [group ...] [--width=480] [--columns=5]
import { mkdirSync, writeFileSync } from 'node:fs';
import { drawInNode, sheet } from './node';
import { SCENES } from './scenes';

const [folder, ...rest] = process.argv.slice(2), option = (k: string, d: number) => Number(rest.find((r) => r.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const groups = rest.filter((r) => !r.startsWith('--')), width = option('width', 480), columns = option('columns', 5), height = Math.round((width * 9) / 16);
mkdirSync(folder, { recursive: true });
for (const group of groups.length ? groups : [...new Set(SCENES.map((s) => s.group))]) {
  const cells = SCENES.filter((s) => s.group === group).map((s) => ({ name: s.name.slice(group.length + 1), image: drawInNode(s, width, height) }));
  writeFileSync(`${folder}/${group.replace(' ', '-')}.png`, sheet(cells, columns, width, height));
  console.log(`${group}: ${cells.length}`);
}
