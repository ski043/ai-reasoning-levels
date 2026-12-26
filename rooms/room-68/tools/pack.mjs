// Compresses the exported room for the browser.
//   npm install --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer
//   node tools/pack.mjs IN.glb public/room/room.glb
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const [, , source, target] = process.argv;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const document = await io.read(source);
document.setLogger(new Logger(Logger.Verbosity.WARN));
await document.transform(
  // The browser picks its shaders by material name, so names must survive.
  dedup({ keepUniqueNames: true }),
  prune({ keepAttributes: true, keepLeaves: true }),
  meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 16, quantizeTexcoord: 16, quantizeNormal: 10 }),
);
await io.write(target, document);
