// Quantises and compresses a GLB with meshopt.
//   node tools/pack-models.mjs <in.glb> <out.glb>
// Needs @gltf-transform/{core,extensions,functions} and meshoptimizer; $GLTF_MODULES points to a folder that has them.
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const require = createRequire(path.join(process.env.GLTF_MODULES || process.cwd(), "x.js"));
const load = (n) => import(pathToFileURL(require.resolve(n)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { ALL_EXTENSIONS, EXTMeshoptCompression } = await load("@gltf-transform/extensions");
const { quantize, reorder, weld, prune, dedup } = await load("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = await load("meshoptimizer");
await MeshoptEncoder.ready;
const [, , input, output] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(input);
await doc.transform(
  dedup({ propertyTypes: ["Accessor"] }),
  weld(),
  reorder({ encoder: MeshoptEncoder, target: "size" }),
  quantize({ quantizePosition: 15, quantizeNormal: 10, quantizeTexcoord: 15, quantizationVolume: "mesh" }),
  prune({ keepAttributes: true, keepExtras: true }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(output, doc);
let tris = 0;
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
console.log(`${path.basename(output)}: ${doc.getRoot().listNodes().length} nodes, ${Math.round(tris / 1000)}k triangles, ${(fs.statSync(output).size / 1024).toFixed(0)} KB (was ${(fs.statSync(input).size / 1024).toFixed(0)} KB)`);
