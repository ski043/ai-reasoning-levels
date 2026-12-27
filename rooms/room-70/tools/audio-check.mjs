// Renders the sounds of the room in headless Chrome, saves them as WAV files and checks them:
// no clipping, no DC, no clicks at the ends, sensible loudness.
//
//   node tools/audio-check.mjs --out <folder> [--scenes meow,paw,...|all] [--takes meow,...|all] [--timings]
//
// "scenes" go through the real mixer (what the guest hears), "takes" are the bare recipes.
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: { out: { type: "string" }, scenes: { type: "string" }, takes: { type: "string" }, timings: { type: "boolean" } },
});
if (!options.out) throw new Error("Please give a folder: --out <folder>");
const folder = path.resolve(options.out);
fs.mkdirSync(folder, { recursive: true });

const results = [];
const receiver = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const name = path.basename(url.pathname);
    const rate = Number(url.searchParams.get("rate"));
    const channels = Number(url.searchParams.get("channels"));
    const bytes = Buffer.concat(chunks);
    const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    fs.writeFileSync(path.join(folder, `${name}.wav`), wav(samples, rate, channels));
    results.push({ name, ...measure(name, samples, rate, channels) });
    response.writeHead(200, { "access-control-allow-origin": "*" }).end();
  });
});
await new Promise((ready) => receiver.listen(0, "127.0.0.1", ready));
const server = `http://127.0.0.1:${receiver.address().port}`;

const list = (value, all) => (value === "all" ? all : JSON.stringify(value.split(",")));
const steps = [{ eval: "audioTest.masterGain()", log: true, wait: 0 }];
if (options.timings) steps.push({ eval: "audioTest.timings()", log: true, wait: 0 });
if (options.takes) steps.push({ eval: `audioTest.exportTakes("${server}", ${list(options.takes, "audioTest.sounds")})`, wait: 0 });
if (options.scenes) steps.push({ eval: `audioTest.exportScenes("${server}", ${list(options.scenes, "audioTest.scenes")})`, wait: 0 });

const harness = path.join(import.meta.dirname, "harness.mjs");
const output = await new Promise((done) => {
  execFile("node", [harness, "--entry", "tools/harness/audio.ts", "--size", "320x200", "--shots", JSON.stringify(steps)], { maxBuffer: 1e8 }, (error, stdout, stderr) => done(stdout + stderr));
});
receiver.close();

for (const line of output.split("\n").filter(Boolean)) {
  if (line.startsWith("=> [")) printTimings(JSON.parse(line.slice(3)));
  else if (line.startsWith("=>")) console.log(`The mixer changes a quiet tone by ${Number(line.slice(3)).toFixed(2)} dB (should be 0)`);
  else if (!/404/.test(line)) console.log(line); // the worker file does not exist in the harness; the fallback is used
}
results.sort((a, b) => a.name.localeCompare(b.name));
console.table(Object.fromEntries(results.map(({ name, ...row }) => [name, row])));
const bad = results.filter((row) => row.problems);
console.log(bad.length ? `${bad.length} of ${results.length} have problems` : `${results.length} sounds are fine`);
process.exit(bad.length ? 1 : 0);

function printTimings(rows) {
  console.table(Object.fromEntries(rows.map(({ name, ...row }) => [name, row])));
  const total = (key) => rows.reduce((sum, row) => sum + row[key] * row.takes, 0);
  console.log(`All takes together: ${total("ms")} ms of rendering, ${total("seconds").toFixed(0)} s of sound, ${total("megabytes").toFixed(1)} MB`);
}

function measure(name, samples, rate, channels) {
  const frames = samples.length / channels;
  let peak = 0;
  let sum = 0;
  for (const value of samples) {
    peak = Math.max(peak, Math.abs(value));
    sum += value;
  }
  const repeats = /Loop|ambience|walkOut|roomTone|lampHum|stillness|giant|recordNoise|waltz|surprise/.test(name);
  let last = frames - 1;
  while (last > 0 && Math.abs(samples[last * channels]) < peak * 0.001) last--;
  const edge = Math.max(Math.abs(samples[0]), Math.abs(samples[samples.length - channels])) / peak;
  const problems = [];
  if (!samples.every(Number.isFinite)) problems.push("not a number");
  if (peak > 0.97) problems.push("clips");
  if (peak < 1e-4) problems.push("silent");
  if (Math.abs(sum / samples.length) > 0.002 * peak) problems.push("DC");
  if (!repeats && edge > 0.02) problems.push("ends abruptly");
  const { integrated, loudest } = loudness(samples, rate, channels);
  return {
    peakDb: decibels(peak),
    lufs: +integrated.toFixed(1),
    loudestLufs: +loudest.toFixed(1),
    seconds: +(frames / rate).toFixed(2),
    until60dB: +(last / rate).toFixed(2),
    centroidHz: Math.round(centroid(samples, rate, channels)),
    problems: problems.join(", "),
  };
}

function decibels(value) {
  return +(20 * Math.log10(value || 1e-9)).toFixed(1);
}

/** Loudness after ITU-R BS.1770: K-weighting, 400 ms blocks, gating. `loudest` is the loudest block. */
function loudness(samples, rate, channels) {
  const frames = samples.length / channels;
  const hop = Math.round(rate * 0.1);
  const energy = new Float64Array(Math.ceil(frames / hop));
  for (let c = 0; c < channels; c++) {
    const shelf = biquad(rate, "shelf");
    const highpass = biquad(rate, "highpass");
    for (let i = 0; i < frames; i++) {
      const y = highpass(shelf(samples[i * channels + c]));
      energy[Math.floor(i / hop)] += (y * y) / hop;
    }
  }
  const blocks = [];
  for (let i = 0; i < Math.max(1, energy.length - 3); i++) blocks.push(energy.slice(i, i + 4).reduce((a, b) => a + b, 0) / 4);
  const lufs = (power) => -0.691 + 10 * Math.log10(power || 1e-12);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
  const audible = blocks.filter((power) => lufs(power) > -70);
  const gate = lufs(mean(audible)) - 10;
  return { integrated: lufs(mean(audible.filter((power) => lufs(power) > gate))), loudest: lufs(Math.max(...blocks)) };
}

function biquad(rate, type) {
  const [f, q, gain] = type === "shelf" ? [1681.97, 0.7072, 4] : [38.13, 0.5003, 0];
  const k = Math.tan((Math.PI * f) / rate);
  const a0 = 1 + k / q + k * k;
  const vh = 10 ** (gain / 20);
  const vb = vh ** 0.4997;
  const b = type === "shelf" ? [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0] : [1, -2, 1];
  const a = [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/** Centre of gravity of the spectrum, averaged over short windows weighted by their energy. */
function centroid(samples, rate, channels) {
  const size = 2048;
  const frames = samples.length / channels;
  let weighted = 0;
  let total = 0;
  for (let start = 0; start + size <= frames; start += Math.max(size, Math.floor(frames / 200))) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = samples[(start + i) * channels] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    fft(re, im);
    for (let k = 1; k < size / 2; k++) {
      const power = re[k] ** 2 + im[k] ** 2;
      weighted += (power * k * rate) / size;
      total += power;
    }
  }
  return weighted / (total || 1);
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j], re[i], im[j], im[i]];
  }
  for (let size = 2; size <= n; size *= 2) {
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const angle = (-2 * Math.PI * k) / size;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const p = start + k;
        const q = p + size / 2;
        const tr = re[q] * c - im[q] * s;
        const ti = re[q] * s + im[q] * c;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
      }
    }
  }
}

function wav(samples, rate, channels) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.length * 4, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(3, 20); // 32-bit float
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * 4, 28);
  header.writeUInt16LE(channels * 4, 32);
  header.writeUInt16LE(32, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length * 4, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer, samples.byteOffset, samples.length * 4)]);
}
