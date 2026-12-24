// Compresses the exported room and its lightmaps into public/assets: node tools/pack.mjs [glb] [lightmaps]
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const root = path.join(import.meta.dirname, "..");
const require = createRequire(path.join(root, ".dev/"));
const what = process.argv.slice(2);
const sharp = require("sharp");
const assets = path.join(root, "public/assets");

if (!what.length || what.includes("lightmaps")) {
  const dir = path.join(root, ".dev/bake");
  await Promise.all(
    fs.readdirSync(dir).filter((f) => f.endsWith(".png")).map((f) => sharp(path.join(dir, f)).webp({ quality: 88, effort: 5, smartSubsample: true }).toFile(path.join(assets, "light_" + f.replace(".png", ".webp")))),
  );
}
if (!what.length || what.includes("glb")) {
  const { NodeIO, Logger } = require("@gltf-transform/core");
  const { ALL_EXTENSIONS, EXTMeshoptCompression } = require("@gltf-transform/extensions");
  const { dedup, prune, weld, textureCompress, quantize, reorder } = require("@gltf-transform/functions");
  const { MeshoptEncoder, MeshoptDecoder } = require("meshoptimizer");
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(path.join(root, ".dev/room_raw.glb"));
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  await doc.transform(
    dedup(),
    prune({ keepAttributes: true, keepLeaves: true, keepExtras: true }),
    weld(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [2048, 2048], quality: 86 }),
    reorder({ encoder: MeshoptEncoder, target: "size" }),
    // Positions stay as they are: quantizing them would move the pivots of the parts that swing and turn.
    quantize({ pattern: /^(NORMAL|TEXCOORD_\d|COLOR_\d)$/, quantizeNormal: 10, quantizeTexcoord: 14, quantizeColor: 8 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path.join(assets, "room.glb"), doc);
}
for (const f of fs.readdirSync(assets)) console.log(f.padEnd(32), (fs.statSync(path.join(assets, f)).size / 1024).toFixed(0) + " KB");
