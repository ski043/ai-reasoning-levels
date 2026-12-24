import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { save } from "./mesh.mjs";

mkdirSync(".work", { recursive: true });
mkdirSync("public/art", { recursive: true });
const [size = 768, samples = 4, passes = 2, workers = 5] = process.argv.slice(2).map(Number);
await import("./interior.mjs");
save(size);
execFileSync("clang++", ["-O3", "-ffast-math", "-std=c++17", "art/bake.cpp", "-o", ".work/bake"]);
execFileSync(".work/bake", [samples, passes, workers].map(String), { stdio: "inherit" });
for (const name of ["lamps", "reef", "glints"]) {
  const data = readFileSync(".work/" + name + ".raw");
  const width = name === "glints" ? 768 : size;
  await sharp(data, { raw: { width, height: width, channels: 3 } })
    .webp({ lossless: true, effort: 4 })
    .toFile(".work/" + name + ".webp");
}

for (const file of ["suite.bin", "reef.webp", "lamps.webp", "glints.webp"])
  renameSync(".work/" + file, "public/art/" + file);
