import fs from "node:fs";
import assert from "node:assert/strict";
const base = "http://localhost:" + (process.env.PORT || 41893) + "/api/";
async function req(url, method = "GET", body, status = 200) {
  const raw = Buffer.isBuffer(body),
    r = await fetch(base + url, {
      method,
      headers: raw ? {} : { "Content-Type": "application/json" },
      body: raw ? body : JSON.stringify(body),
    });
  if (r.status !== status) throw Error(r.status + " " + (await r.text()));
  return status === 204 ? null : r.json();
}
const [v, i, a] = await Promise.all(
  ["sample.mp4", "still.png", "music.wav"].map((x) =>
    req("media?name=" + x, "POST", fs.readFileSync("tests/" + x), 201),
  ),
);
assert.deepEqual([v.type, i.type, a.type], ["video", "image", "audio"]);
await req("media?name=bad", "POST", Buffer.from("bad"), 400);
const clip = {
  id: "x",
  mediaId: v.id,
  start: 0,
  in: 1,
  out: 3,
  volume: 0.5,
  fadeIn: 0.2,
  fadeOut: 0.5,
  saturation: 0.5,
  brightness: 1.2,
};
const p = await req(
  "projects",
  "POST",
  {
    name: "Edit test",
    width: 640,
    height: 360,
    fps: 30,
    clips: [
      clip,
      { ...clip, id: "img", start: 2.2, mediaId: i.id, in: 0, out: 2 },
    ],
    audio: [{ ...clip, id: "a", mediaId: a.id, start: 1 }],
    titles: [
      {
        id: "t",
        text: "Test Title",
        x: 0.5,
        y: 0.5,
        size: 0.15,
        color: "#ffffff",
        start: 1,
        end: 3,
      },
    ],
  },
  201,
);
await req("projects/" + p.id, "PUT", p);
await req("projects/" + p.id, "PUT", p, 409);
await req("media/" + v.id, "DELETE", undefined, 409);
const j = await req("projects/" + p.id + "/exports", "POST", undefined, 202);
console.log(p.id, j.id);
for (;;) {
  await new Promise((r) => setTimeout(r, 300));
  const e = await req("exports/" + j.id);
  if (["done", "failed"].includes(e.status)) {
    console.log(e);
    assert.equal(e.status, "done");
    break;
  }
}

const { execFileSync } = await import("node:child_process");
const streams = JSON.parse(
  execFileSync("ffprobe", [
    "-v",
    "error",
    "-show_streams",
    "-of",
    "json",
    base + "exports/" + j.id + "/file",
  ]),
).streams;
assert.deepEqual(
  streams.map((s) => +s.duration),
  [4.2, 4.2],
);
const pcm = execFileSync("ffmpeg", [
  "-v",
  "error",
  "-i",
  base + "exports/" + j.id + "/file",
  "-vn",
  "-ar",
  "8000",
  "-ac",
  "1",
  "-f",
  "s16le",
  "pipe:1",
]);
const peak = (start, end) => {
  let n = 0;
  for (let i = start * 8000; i < end * 8000; i++)
    n = Math.max(n, Math.abs(pcm.readInt16LE(i * 2)));
  return n;
};
assert.ok(peak(0.5, 0.8) > 500 && peak(3.5, 4) < 10);
const overlay = {
  ...clip,
  id: "pip",
  mediaId: i.id,
  start: 0,
  in: 0,
  out: 1,
  fadeIn: 0,
  fadeOut: 0,
  scale: 0.4,
  x: 0.75,
  y: 0.75,
  opacity: 0.5,
};
const pip = await req(
  "projects",
  "POST",
  { ...p, clips: [], audio: [], titles: [], overlays: [overlay] },
  201,
);
const task = await req(
  "projects/" + pip.id + "/exports",
  "POST",
  undefined,
  202,
);
for (let i = 0; i < 100; i++) {
  const state = await req("exports/" + task.id);
  if (state.status === "done") break;
  assert.notEqual(state.status, "failed", state.error);
  await new Promise((r) => setTimeout(r, 100));
}
const frame = execFileSync("ffmpeg", [
  "-v",
  "error",
  "-i",
  base + "exports/" + task.id + "/file",
  "-frames:v",
  "1",
  "-pix_fmt",
  "gray",
  "-f",
  "rawvideo",
  "pipe:1",
]);
let inside = 0,
  outside = 0;
for (let y = 0; y < 360; y++)
  for (let x = 0; x < 640; x++) {
    const sample = frame[y * 640 + x];
    if (x >= 352 && x < 608 && y >= 198 && y < 342)
      inside = Math.max(inside, sample);
    else outside = Math.max(outside, sample);
  }
console.log("Overlay peak", inside, "outside", outside);
assert.ok(inside > 95 && inside < 145 && outside < 12);
