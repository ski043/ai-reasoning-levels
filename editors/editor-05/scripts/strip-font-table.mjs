// Developer tool: removes one table (for example "SVG ") from a TrueType font.
// usage: node scripts/strip-font-table.mjs in.ttf out.ttf "SVG "
import { readFileSync, writeFileSync } from 'node:fs';
const [input, output, drop] = process.argv.slice(2);
const src = readFileSync(input);
const count = src.readUInt16BE(4);
const tables = [];
for (let i = 0; i < count; i++) {
  const o = 12 + i * 16;
  const tag = src.toString('latin1', o, o + 4);
  if (tag === drop) continue;
  tables.push({ tag, checksum: src.readUInt32BE(o + 4), data: src.subarray(src.readUInt32BE(o + 8), src.readUInt32BE(o + 8) + src.readUInt32BE(o + 12)) });
}
const n = tables.length;
const power = Math.floor(Math.log2(n));
const header = Buffer.alloc(12 + n * 16);
src.copy(header, 0, 0, 4);
header.writeUInt16BE(n, 4);
header.writeUInt16BE(2 ** power * 16, 6);
header.writeUInt16BE(power, 8);
header.writeUInt16BE(n * 16 - 2 ** power * 16, 10);
let offset = header.length;
const chunks = [header];
tables.forEach((table, i) => {
  const o = 12 + i * 16;
  header.write(table.tag, o, 'latin1');
  header.writeUInt32BE(table.checksum, o + 4);
  header.writeUInt32BE(offset, o + 8);
  header.writeUInt32BE(table.data.length, o + 12);
  const padding = (4 - (table.data.length % 4)) % 4;
  chunks.push(table.data, Buffer.alloc(padding));
  offset += table.data.length + padding;
});
writeFileSync(output, Buffer.concat(chunks));
