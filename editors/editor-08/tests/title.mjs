import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const api = async (path, body) => {
  const r = await fetch(
    "http://localhost:" + (process.env.PORT || 41893) + "/api/" + path,
    {
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    },
  );
  return r.json();
};
for (const fps of [30, 23.976]) {
  const p = await api("projects", {
    name: "Titles",
    clips: [],
    audio: [],
    width: 320,
    height: 180,
    fps,
    titles: [
      {
        id: "t1",
        text: "Test",
        start: 0.5,
        end: 1.5,
        x: 0.5,
        y: 0.5,
        size: 0.3,
        color: "#ffffff",
      },
      {
        id: "t2",
        text: "Next",
        start: 2,
        end: 2.5,
        x: 0.5,
        y: 0.5,
        size: 0.3,
        color: "#ffffff",
      },
    ],
  });
  const j = await api("projects/" + p.id + "/exports", {});
  for (;;) {
    await new Promise((r) => setTimeout(r, 200));
    let job = await api("exports/" + j.id);
    if (job.status === "done") break;
    assert.notEqual(job.status, "failed", job.error);
  }
  const samples = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    "http://localhost:" +
      (process.env.PORT || 41893) +
      "/api/exports/" +
      j.id +
      "/file",
    "-vf",
    "scale=32:18,format=gray",
    "-f",
    "rawvideo",
    "pipe:1",
  ]);
  const changes = Array.from({ length: samples.length / 576 }, (_, i) =>
    Math.max(...samples.slice(i * 576, i * 576 + 576)),
  ).flatMap((x, i, frames) => (x > 10 !== frames[i - 1] > 10 ? [i] : []));
  console.log(fps, changes, samples.length / 576);
  assert.deepEqual(
    changes,
    [0.5, 1.5, 2].map((t) => Math.round(t * fps)),
  );
}
