// Developer tool: downloads the bundled open-source (OFL) fonts into assets/fonts.
// The fonts are committed with the project, so setup does not need to run this.
import { writeFile, mkdir } from 'node:fs/promises';
const FONTS = [
  ['Inter', [400, 600, 800]], ['Montserrat', [500, 800]], ['Poppins', [500, 700]],
  ['Bebas Neue', [400]], ['Anton', [400]], ['Oswald', [600]], ['Playfair Display', [600, 800]],
  ['Lora', [500]], ['Caveat', [700]], ['Roboto Mono', [500]], ['Bangers', [400]],
  ['Pacifico', [400]], ['Archivo Black', [400]],
];
await mkdir(new URL('../assets/fonts/', import.meta.url), { recursive: true });
for (const [family, weights] of FONTS) {
  for (const w of weights) {
    const url = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}:wght@${w}`;
    const css = await (await fetch(url, { headers: { 'user-agent': 'node' } })).text();
    const src = css.match(/src:\s*url\((https:[^)]+\.ttf)\)/)?.[1];
    if (!src) { console.error('no ttf for', family, w, css.slice(0, 200)); continue; }
    const buf = Buffer.from(await (await fetch(src)).arrayBuffer());
    const name = `${family.replace(/ /g, '')}-${w}.ttf`;
    await writeFile(new URL(`../assets/fonts/${name}`, import.meta.url), buf);
    console.log(name, buf.length);
  }
}
