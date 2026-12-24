import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import { once } from "node:events";
import net from "node:net";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const dir = fs.mkdtempSync("./.integration-"),
  socket = net.createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
socket.close();
let server;
async function start() {
  server = spawn("./start.sh", {
    env: { ...process.env, DATA_DIR: dir, PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(server.stdout, "data");
}
async function stop() {
  server.kill();
  await once(server, "exit");
}
const url = "http://127.0.0.1:" + port + "/api/";
async function req(path, status = 200, body, method = body ? "POST" : "GET") {
  const raw = Buffer.isBuffer(body),
    r = await fetch(url + path, {
      method,
      body: raw ? body : JSON.stringify(body),
      headers: {
        "content-type": raw ? "application/octet-stream" : "application/json",
      },
    });
  const data = status === 204 ? null : await r.json();
  assert.equal(r.status, status, JSON.stringify(data));
  if (status >= 400) assert(data.error);
  return data;
}
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", ...a]);
try {
  await start();
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=red:s=320x180:r=25",
    "-f",
    "lavfi",
    "-i",
    "sine=f=500",
    "-t",
    "3",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    dir + "/red.mp4",
  );
  ff(
    "-display_rotation",
    "90",
    "-i",
    dir + "/red.mp4",
    "-an",
    "-c:v",
    "copy",
    dir + "/rot.mp4",
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=320x180",
    "-frames:v",
    "1",
    dir + "/blue.png",
  );
  const [red, rot, blue] = await Promise.all(
    ["red.mp4", "rot.mp4", "blue.png"].map((n) =>
      req("media?name=" + n, 201, fs.readFileSync(dir + "/" + n)),
    ),
  );
  assert.equal(rot.width, 180);
  assert.equal(rot.height, 320);
  assert.equal(rot.hasAudio, false);
  assert.equal(blue.duration, null);
  await req("media?name=no.mp4", 400, Buffer.from("bad file"));
  const range = await fetch(url + "media/" + red.id + "/file", {
    headers: { Range: "bytes=4-23" },
  });
  assert.equal(range.status, 206);
  assert.deepEqual(
    Buffer.from(await range.arrayBuffer()),
    fs.readFileSync(dir + "/red.mp4").subarray(4, 24),
  );
  const c = {
    id: "c",
    mediaId: red.id,
    in: 0.25,
    out: 1.25,
    start: 0.2,
    volume: 0.5,
    fadeIn: 0,
    fadeOut: 0,
  };
  const p = {
    name: "Frames",
    width: 320,
    height: 180,
    fps: 30,
    clips: [c, { ...c, id: "b", mediaId: blue.id, start: 1.2, in: 0, out: 1 }],
    audio: [{ ...c, id: "a", start: 0.5 }],
    titles: [
      {
        id: "text",
        text: "White",
        size: 0.15,
        x: 0.5,
        y: 0.5,
        color: "#ffffff",
        start: 1.7,
        end: 2.6,
      },
    ],
  };
  await req("projects", 400, { ...p, clips: [c, { ...c, id: "z" }] });
  await req("projects", 400, { ...p, clips: [{ ...c, out: 4 }] });
  const project = await req("projects", 201, p),
    path = "projects/" + project.id;
  await req(path, 200, project, "PUT");
  await req(path, 409, project, "PUT");
  await req("media/" + red.id, 409, undefined, "DELETE");
  const job = await req(path + "/exports", 202, {}),
    jpath = "exports/" + job.id;
  await req(jpath + "/file", 409);
  await req(path, 204, undefined, "DELETE");
  await req("media/" + red.id, 204, undefined, "DELETE");
  await stop();
  await start();
  let progress = 0;
  for (let i = 0; i < 100; i++) {
    const j = await req(jpath);
    assert(j.progress >= progress);
    progress = j.progress;
    if (j.status === "done") break;
    assert.notEqual(j.status, "failed");
    await wait(100);
  }
  assert.equal(progress, 1);
  const r = await fetch(url + jpath + "/file");
  assert.equal(r.status, 200);
  fs.writeFileSync(dir + "/out.mp4", Buffer.from(await r.arrayBuffer()));
  const rgb = ff(
    "-i",
    dir + "/out.mp4",
    "-vf",
    "scale=4:4",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  );
  assert.equal(rgb.length / 48, 78);
  for (let i = 0; i < 78; i++) {
    const [red, , blue] = rgb.subarray(i * 48);
    if (i >= 6 && i < 36) assert(red > 200, "expected red at frame " + i);
    else if (i >= 36 && i < 66)
      assert(blue > 180, "expected blue at frame " + i);
    else assert(red < 40 && blue < 40, "expected black at frame " + i);
  }
  const title = ff(
    "-i",
    dir + "/out.mp4",
    "-vf",
    "crop=120:50:100:65",
    "-pix_fmt",
    "gray",
    "-f",
    "rawvideo",
    "-",
  );
  for (let i = 0; i < 78; i++) {
    const white = title.subarray(i * 6000, (i + 1) * 6000).some((n) => n > 200);
    assert.equal(white, i >= 51, "title frame " + i);
  }
  const samples = ff(
    "-i",
    dir + "/out.mp4",
    "-vn",
    "-ac",
    "1",
    "-ar",
    "8000",
    "-f",
    "s16le",
    "-",
  );
  assert(samples.subarray(0, 2200).every((n) => !n));
  assert(samples.subarray(5000, 21000).some((n) => n));
  await req(jpath, 409, undefined, "DELETE");
  const second = await req("projects", 201, { ...p, clips: [], audio: [] });
  const cancel = await req("projects/" + second.id + "/exports", 202, {});
  assert.equal(
    (await req("exports/" + cancel.id, 200, undefined, "DELETE")).status,
    "cancelled",
  );
  const test = await req("projects", 201, {
    ...p,
    width: 321,
    height: 181,
    clips: [
      {
        ...c,
        mediaId: rot.id,
        flip: true,
        contrast: 1.1,
        brightness: 1.2,
        saturation: 0.8,
        scale: 1.4,
        speed: 1.5,
      },
    ],
    layers: [
      {
        ...c,
        id: "l",
        mediaId: blue.id,
        in: 0,
        out: 0.5,
        x: 0.4,
        y: 0.5,
        scale: 0.5,
        opacity: 0.8,
      },
    ],
    audio: [],
  });
  const e = await req("projects/" + test.id + "/exports", 202, {});
  for (let i = 0; i < 60; i++) {
    const j = await req("exports/" + e.id);
    if (j.status === "done") break;
    assert.equal(j.status, "running");
    await wait(100);
  }
  const result = await fetch(url + "exports/" + e.id + "/file");
  assert.equal(result.status, 200);
  fs.writeFileSync(dir + "/odd.mp4", Buffer.from(await result.arrayBuffer()));
  assert.equal(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      dir + "/odd.mp4",
    ])
      .toString()
      .trim(),
    "321,181",
  );
  await req("projects/nonexistent", 404);
  console.log(
    "Passed media, range, rotation, version, snapshot, restart, cancellation and frame checks.",
  );
} finally {
  if (server?.exitCode === null) await stop();
  fs.rmSync(dir, { recursive: true, force: true });
}
