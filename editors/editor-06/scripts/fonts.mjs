// Copies the font files named in src/shared/render/fonts.ts from Fontsource packages into assets/fonts.
// Only needed when that list changes:
//   mkdir -p .tmp/fonts && cd .tmp/fonts && npm init -y
//   npm i @fontsource-variable/inter @fontsource/anton ..   (one package per font, see `variable` in the list)
//   cd ../.. && node scripts/fonts.mjs .tmp/fonts/node_modules
import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = process.argv[2];
if (!from || !existsSync(from)) { console.error('Usage: node scripts/fonts.mjs <node_modules with the Fontsource packages>'); process.exit(1); }

const { outputFiles } = await build({ entryPoints: [`${root}src/shared/render/fonts.ts`], bundle: true, format: 'esm', write: false });
const { FONTS, SYMBOLS, fontFiles } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

const packageOf = (id) => [`${from}/@fontsource-variable/${id}`, `${from}/@fontsource/${id}`].find((p) => existsSync(p));
const out = `${root}assets/fonts/`;
mkdirSync(out, { recursive: true });
// The symbols are made by scripts/symbol-font.mjs.
for (const f of readdirSync(out)) if (f.endsWith('.woff2') && f !== SYMBOLS.file) rmSync(out + f);

const licences = [];
const note = (id, name) => {
  const meta = JSON.parse(readFileSync(`${packageOf(id)}/metadata.json`, 'utf8'));
  // Packages repeat the same line for every file of a family; the first is enough.
  const copyright = meta.license.attribution.split(/ [^\s]+\.ttf: /)[0].replaceAll('|', '/');
  licences.push(`| ${name} | ${meta.license.type} | ${copyright} |`);
};
for (const font of FONTS) {
  const dir = [`${from}/@fontsource-variable/${font.id}`, `${from}/@fontsource/${font.id}`].find((p) => existsSync(`${p}/files/${fontFiles(font.id)[0].file}`));
  if (!dir) throw new Error(`No package for ${font.id}`);
  for (const { file } of fontFiles(font.id)) if (file !== SYMBOLS.file) copyFileSync(`${dir}/files/${file}`, out + file);
  note(font.id, font.name);
}
for (const id of ['instrument-sans', 'geist-mono']) {
  for (const subset of ['latin', 'latin-ext']) copyFileSync(`${packageOf(id)}/files/${id}-${subset}-wght-normal.woff2`, `${out}ui-${id}-${subset}.woff2`);
  note(id, `${id === 'geist-mono' ? 'Geist Mono' : 'Instrument Sans'} (interface)`);
}
licences.push(`| Symbols (${SYMBOLS.file}) | OFL-1.1 | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter); Copyright 2022 The Noto Project Authors (https://github.com/notofonts/math, https://github.com/notofonts/symbols) |`);
const licence = (id, start) => { const text = readFileSync(`${packageOf(id)}/LICENSE`, 'utf8'); return text.slice(Math.max(0, text.indexOf(start))).trim(); };
writeFileSync(`${out}LICENSES.md`, `# Font licences

All fonts in this folder are free to use, also in commercial videos. The files are unchanged copies from
[Fontsource](https://fontsource.org), which takes them from Google Fonts. Only the symbols are our own selection: arrows,
check marks, maths and shapes from Inter and Noto Sans Symbols, put into one file by scripts/symbol-font.mjs. Both
licences are printed below.

| Font | Licence | Copyright |
|---|---|---|
${licences.join('\n')}

## SIL Open Font License 1.1

\`\`\`
${licence('inter', '-----------------------------------------------------------')}
\`\`\`

## Apache License 2.0

\`\`\`
${licence('roboto-slab', 'Apache License')}
\`\`\`
`);
console.log(`${readdirSync(out).length - 1} files in assets/fonts`);
