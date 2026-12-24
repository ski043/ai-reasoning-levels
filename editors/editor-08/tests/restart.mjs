import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import net from "node:net";
const tmp = mkdtempSync("tests/restart-");
const probe = net.createServer().listen(0);
await once(probe, "listening");
const port = probe.address().port;
probe.close();
let child;
async function boot() {
  child = spawn("./start.sh", [], {
    env: { ...process.env, DATA_DIR: tmp, PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(child.stdout, "data");
}
async function stop() {
  child.kill();
  await once(child, "exit");
}
async function req(
  path,
  body,
  method = body ? "POST" : "GET",
  status = method === "POST" ? 201 : 200,
) {
  const raw = Buffer.isBuffer(body);
  const r = await fetch("http://localhost:" + port + "/api/" + path, {
    method,
    body: raw ? body : JSON.stringify(body),
    headers: raw ? {} : { "Content-Type": "application/json" },
  });
  assert.equal(r.status, status, path + " " + r.status);
  if (status !== 204) return r.json();
}
const ff = (...args) => execFileSync("ffmpeg", ["-v", "error", ...args]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await boot();
  ff(
    "-display_rotation",
    "90",
    "-i",
    "tests/sample.mp4",
    "-an",
    "-c:v",
    "copy",
    tmp + "/phone.mp4",
  );
  const v = await req("media?name=phone.mp4", readFileSync(tmp + "/phone.mp4"));
  assert.deepEqual([v.width, v.height, v.hasAudio], [270, 480, false]);
  const url = "http://localhost:" + port + "/api/media/" + v.id + "/file";
  const range = await fetch(url, { headers: { Range: "bytes=100-159" } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 60);
  const clip = {
    id: "c",
    mediaId: v.id,
    start: 0.4,
    in: 0.5,
    out: 3,
    fadeIn: 0,
    fadeOut: 0,
    volume: 1,
  };
  const p = await req("projects", {
    name: "Snapshot",
    width: 720,
    height: 1280,
    fps: 30,
    clips: [clip],
    audio: [],
    titles: [],
  });
  const path = "projects/" + p.id;
  await req(path, { ...p, clips: [clip, { ...clip, id: "b" }] }, "PUT", 400);
  const j = await req(path + "/exports", undefined, "POST", 202);
  const other = await req(path + "/exports", undefined, "POST", 202);
  const cancel = await req("exports/" + other.id, undefined, "DELETE");
  assert.equal(cancel.status, "cancelled");
  await req("exports/" + other.id, undefined, "DELETE", 409);
  await req(path, undefined, "DELETE", 204);
  await req("media/" + v.id, undefined, "DELETE", 204);
  await req("media/" + v.id + "/file", undefined, "GET", 404);
  await stop();
  await boot();
  let prev = 0;
  for (let i = 0; i < 150; i++) {
    const e = await req("exports/" + j.id);
    assert.ok(e.progress >= prev);
    prev = e.progress;
    if (e.status === "done") break;
    assert.notEqual(e.status, "failed", e.error);
    await wait(200);
  }
  assert.equal(prev, 1);
  const output = tmp + "/" + j.id + ".mp4";
  const streams = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-of",
      "json",
      output,
    ]),
  ).streams;
  assert.deepEqual(
    streams.map((s) => s.codec_name),
    ["h264", "aac"],
  );
  assert.deepEqual(
    [streams[0].width, streams[0].height, +streams[0].duration],
    [720, 1280, 2.9],
  );
  const samples = ff(
    "-i",
    output,
    "-vf",
    "scale=1:1,format=gray",
    "-f",
    "rawvideo",
    "pipe:1",
  );
  console.log(
    "first non-black",
    samples.findIndex((x) => x > 20),
    "frames",
    samples.length,
  );
  assert.equal(
    samples.findIndex((x) => x > 20),
    12,
  );
  console.log("Restart, rotation, timing, ranges and cancellation passed");
} finally {
  if (child?.exitCode === null) await stop();
  rmSync(tmp, { recursive: true, force: true });
}
