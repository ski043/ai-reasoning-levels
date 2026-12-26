// A lower triangle count version for computers running WebGL entirely on the CPU.
// Attribute weights protect the lighting seams and the curve of the fabrics.
import { MeshoptSimplifier as simplify } from "meshoptimizer/simplifier";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

await simplify.ready;
const data = gunzipSync(readFileSync(".checks/suite.bin.gz"));
const n = data.readUInt32LE();
const header = JSON.parse(data.subarray(4, n + 4).toString());
let offset = Math.ceil((n + 4) / 4) * 4;
const blocks = [],
  summary = [];
for (const [key, vertices, count] of header) {
  const raw = new Int16Array(data.buffer, data.byteOffset + offset, vertices * 16);
  offset += raw.byteLength;
  const indices = new Uint32Array(data.buffer, data.byteOffset + offset, count);
  offset += indices.byteLength;
  const positions = new Float32Array(vertices * 3),
    attributes = new Float32Array(vertices * 5);
  for (let i = 0; i < vertices; ++i) {
    for (let j = 0; j < 3; ++j) {
      positions[3 * i + j] = raw[16 * i + j] / 4096;
      attributes[5 * i + j] = raw[16 * i + 3 + j] / 32767;
    }
    attributes[5 * i + 3] = raw[16 * i + 6] / 1024;
    attributes[5 * i + 4] = raw[16 * i + 7] / 1024;
  }
  const [reduced] = simplify.simplifyWithAttributes(
    indices,
    positions,
    3,
    attributes,
    5,
    [0.008, 0.008, 0.008, 0.014, 0.014],
    null,
    Math.floor(count / 24) * 3,
    0.0035,
    ["ErrorAbsolute"]
  );
  const [remap, size] = simplify.compactMesh(reduced);
  const packed = new Int16Array(size * 16);
  for (let i = 0; i < vertices; ++i)
    if (remap[i] < size) {
      packed.set(raw.subarray(i * 16, i * 16 + 16), remap[i] * 16);
    }
  summary.push([key, size, reduced.length]);
  blocks.push(Buffer.from(packed.buffer), Buffer.from(reduced.buffer, reduced.byteOffset, reduced.byteLength));
}
const info = Buffer.from(JSON.stringify(summary));
const metadata = Buffer.alloc(Math.ceil((info.length + 4) / 4) * 4);
metadata.writeUInt32LE(info.length);
info.copy(metadata, 4);
writeFileSync(".checks/suite-small.bin.gz", gzipSync(Buffer.concat([metadata, ...blocks]), { level: 8 }));
console.log(
  "Compact suite",
  summary.reduce((sum, entry) => sum + entry[2] / 3, 0),
  "triangles"
);
