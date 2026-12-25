import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { textures, christmasPrints, chart } from "./prints.mjs";
import { exportScene } from "./studio.mjs";
import { loungeDetails } from "./lounge.mjs";
import { holiday } from "./holiday.mjs";
import { furniture } from "./furniture.mjs";
import { carriage } from "./carriage.mjs";

mkdirSync("public/carriage", { recursive: true });
mkdirSync(".checks", { recursive: true });
if (!process.argv.includes("--no-prints")) await Promise.all([textures(), christmasPrints(), chart()]);
carriage();
furniture();
holiday();
loungeDetails();
const { width, height } = exportScene();
execFileSync(
  "clang++",
  ["-std=c++17", "-ffast-math", "-O3", "-pthread", "art/bake.cpp", "-o", ".checks/bake"],
  { stdio: "inherit" },
);
execFileSync(
  ".checks/bake",
  [process.argv.includes("--draft") ? "0" : process.argv.includes("--final") ? "2" : "1"],
  { stdio: "inherit" },
);
for (const tone of ["blue", "gold"]) {
  const data = readFileSync(".checks/" + tone + ".raw");
  await sharp(data, { raw: { width, height, channels: 3 } })
    .webp({ lossless: true, effort: 3 })
    .toFile("public/carriage/" + tone + ".webp");
}
