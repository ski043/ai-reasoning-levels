const express = require("express"),
  fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process"),
  { randomUUID: id } = require("node:crypto"),
  { pipeline } = require("node:stream/promises");
const app = express(),
  root = path.resolve(process.env.DATA_DIR || "data"),
  file = (k) => path.join(root, k);
fs.mkdirSync(root, { recursive: true });
const db = new (require("node:sqlite").DatabaseSync)(file("studio.db"));
db.exec(
  "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY,kind TEXT,body TEXT)",
);
const get = (k, i) =>
  JSON.parse(
    db.prepare("SELECT body FROM records WHERE kind=? AND id=?").get(k, i)
      ?.body || "null",
  );
const all = (k) =>
  db
    .prepare("SELECT body FROM records WHERE kind=? ORDER BY rowid")
    .all(k)
    .map((r) => JSON.parse(r.body));
function save(k, o) {
  db.prepare(
    "INSERT INTO records VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
  ).run(o.id, k, JSON.stringify(o));
  return o;
}
function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
function need(k, i) {
  return get(k, i) || fail(404, "Item not found.");
}
function check(v, msg = "Invalid project settings or timing.") {
  if (!v) fail(400, msg);
}
const children = new Set();
function run(bin, args, ondata, onstart) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    child.once("close", () => children.delete(child));
    onstart?.(child);
    let chunks = [],
      err = "";
    child.stdout.on("data", (b) => (ondata ? ondata(b) : chunks.push(b)));
    child.stderr.on("data", (b) => (err = (err + b).slice(-1600)));
    child.on("error", reject);
    child.on("close", (code) =>
      code !== 0
        ? reject(Error(err || "Processing stopped"))
        : resolve(Buffer.concat(chunks)),
    );
  });
}
const ff = (args, ...rest) =>
  run(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      ...args.flatMap((a) =>
        a === "-i"
          ? ["-protocol_whitelist", "file,pipe", "-threads", "2", a]
          : [a],
      ),
    ],
    ...rest,
  );
async function peaks(input, tmp) {
  const chunks = [];
  let max = 0,
    count = 0;
  await ff(
    ["-i", input, "-vn", "-ac", "1", "-ar", "24000", "-f", "s16le", "-"],
    (buf) => {
      const out = Buffer.alloc(Math.ceil(buf.length / 160) * 2);
      let pos = 0;
      for (let j = 0; j + 1 < buf.length; j += 2) {
        max = Math.max(max, Math.abs(buf.readInt16LE(j)));
        if (++count === 80) {
          out.writeInt16LE(Math.min(32767, max), pos);
          pos += 2;
          count = 0;
          max = 0;
        }
      }
      chunks.push(out.subarray(0, pos));
    },
  );
  fs.writeFileSync(tmp, Buffer.concat(chunks));
}
app.use(express.static("public"));
// Abort decoding requests that cannot identify usable media.
app.use((q, r, next) => {
  if (
    q.method === "POST" &&
    q.path === "/api/media" &&
    Number(q.headers["content-length"]) > 2147483648
  )
    return r.status(400).json({ error: "Files must be 2 GB or smaller." });
  next();
});
app.get("/api/media", (q, r) => r.json({ media: all("media") }));
app.post("/api/media", async (q, r) => {
  const i = id(),
    p = file(i);
  try {
    let n = 0;
    await pipeline(
      q,
      async function* (source) {
        for await (const b of source) {
          if ((n += b.length) > 2147483648) throw Error();
          yield b;
        }
      },
      fs.createWriteStream(p),
    );
    const { streams, format } = JSON.parse(
      await run("ffprobe", [
        "-protocol_whitelist",
        "file,pipe",
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        p,
      ]),
    );
    check(!/hls|concat|dash|playlist|sdp/.test(format.format_name));
    const v = streams.find(
        (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
      ),
      a = streams.find((s) => s.codec_type === "audio");
    const still =
      v &&
      (/_pipe$|image2|ico/.test(format.format_name) ||
        (["gif", "apng"].includes(format.format_name) && +v.nb_frames === 1));
    const type = still ? "image" : v ? "video" : "audio",
      duration = still
        ? null
        : Number(format.duration || v?.duration || a?.duration);
    check(still || (Number.isFinite(duration) && duration > 0));
    const rot =
      Math.abs(
        v?.side_data_list?.find((s) => s.rotation)?.rotation ||
          v?.tags?.rotate ||
          0,
      ) %
        180 ===
      90;
    const width = v ? (rot ? v.height : v.width) : null,
      height = v ? (rot ? v.width : v.height) : null;
    if (v)
      await ff([
        "-i",
        p,
        "-map",
        "0:" + v.index,
        "-frames:v",
        "1",
        "-vf",
        "scale=400:-2",
        p + ".jpg",
      ]).then(() => fs.statSync(p + ".jpg"));
    if (a)
      check(
        (
          await ff([
            "-i",
            p,
            "-map",
            "0:a:0",
            "-t",
            "1",
            "-ac",
            "1",
            "-ar",
            "8000",
            "-f",
            "s16le",
            "-",
          ])
        ).length,
      );
    check(a || v);
    r.status(201).json(
      save("media", {
        id: i,
        name: String(q.query.name || "Untitled"),
        type,
        width,
        height,
        duration,
        hasAudio: !!a,
      }),
    );
  } catch {
    fs.rmSync(p, { force: true });
    fs.rmSync(p + ".jpg", { force: true });
    fail(
      400,
      "This file could not be decoded. Choose a usable video, image or audio file.",
    );
  }
});
const pending = new Map();
app.get("/api/media/:id/:part", async (q, r) => {
  const m = need("media", q.params.id),
    p = file(m.id),
    part = q.params.part;
  if (part === "file") {
    const ext = path.extname(m.name).slice(1).toLowerCase();
    r.set("X-Content-Type-Options", "nosniff").set(
      "Content-Security-Policy",
      "default-src 'none'; sandbox",
    );
    return r
      .type(
        /^(mp4|mov|webm|mkv|mp3|aac|m4a|wav|ogg|flac|jpeg|jpg|png|gif|webp|avif)$/.test(
          ext,
        )
          ? ext
          : "bin",
      )
      .sendFile(p, { dotfiles: "allow" });
  }
  if (part === "thumb" && m.width)
    return r.sendFile(p + ".jpg", { dotfiles: "allow" });
  const film = part === "strip" && m.type === "video",
    wave = part === "wave" && m.hasAudio;
  if (!wave && !film && part !== "proxy")
    fail(404, "Media resource not found.");
  const out =
    p +
    (film
      ? ".strip.jpg"
      : wave
        ? ".peaks"
        : m.type === "image"
          ? ".png"
          : m.type === "audio"
            ? ".m4a"
            : ".mp4");
  if (!fs.existsSync(out)) {
    if (!pending.has(out)) {
      const tmp = out + "." + process.pid + ".tmp" + path.extname(out);
      const args = film
        ? [
            "-an",
            "-vf",
            "fps=12/" +
              m.duration +
              ":round=up,scale=192:108:force_original_aspect_ratio=decrease,pad=192:108:(ow-iw)/2:(oh-ih)/2,tile=12x1",
            "-frames:v",
            "1",
          ]
        : m.type === "image"
          ? ["-frames:v", "1"]
          : m.width
            ? [
                "-vf",
                "scale='min(1280,iw)':-2:force_divisible_by=2:force_original_aspect_ratio=decrease",
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-g",
                "30",
                "-c:a",
                "aac",
              ]
            : ["-vn", "-c:a", "aac"];
      pending.set(
        out,
        (wave ? peaks(p, tmp) : ff(["-i", p, ...args, tmp]))
          .then(() => fs.renameSync(tmp, out))
          .finally(() => {
            pending.delete(out);
            if (!get("media", m.id)) release(m.id);
          }),
      );
    }
    await pending.get(out);
  }
  if (wave) r.type("application/octet-stream");
  r.sendFile(out, { dotfiles: "allow" });
});
const refs = (p) => [...p.clips, ...p.audio, ...(p.layers || [])];
for (const k of ["media", "projects"])
  app.delete("/api/" + k + "/:id", (q, r) => {
    const i = need(k, q.params.id).id;
    if (
      k === "media" &&
      all("projects").some((p) => refs(p).some((c) => c.mediaId === i))
    )
      fail(409, "Remove this file from your projects first.");
    db.prepare("DELETE FROM records WHERE id=?").run(i);
    if (k === "media") release(i);
    r.sendStatus(204);
  });
app.use(express.json({ limit: "32mb" }));
const between = (x, l = 0, h = Infinity) =>
  Number.isFinite(x) && x >= l && x <= h;
function validate(p) {
  check(
    p &&
      typeof p.name === "string" &&
      p.name.trim() &&
      [p.width, p.height].every(
        (n) => Number.isInteger(n) && between(n, 1, 16384),
      ) &&
      between(p.fps, 1, 240),
  );
  check(
    !("markers" in p) ||
      (Array.isArray(p.markers) && p.markers.every((n) => between(n))),
  );
  const ids = new Set();
  for (const key of ["clips", "audio", "titles", "layers"]) {
    const list = key === "layers" && p[key] === undefined ? [] : p[key];
    check(Array.isArray(list));
    for (const c of list) {
      check(
        c &&
          typeof c.id === "string" &&
          c.id &&
          !ids.has(c.id) &&
          between(c.start),
      );
      ids.add(c.id);
      if (key === "titles") {
        check(
          !c.box ||
            (typeof c.box === "string" && /^#[a-f0-9]{6}$/i.test(c.box)),
        );
        check(
          typeof c.text === "string" &&
            between(c.end) &&
            c.end > c.start &&
            between(c.size, 0, 1) &&
            c.size > 0 &&
            /^#[a-f0-9]{6}$/i.test(c.color) &&
            typeof c.color === "string",
        );
      } else {
        check(typeof c.mediaId === "string");
        const m = get("media", c.mediaId);
        check(
          m && (key === "audio" ? m.hasAudio : m.width),
          "Missing or incompatible media.",
        );
        check(
          between(c.in) &&
            between(c.out) &&
            c.out > c.in &&
            (m.type === "image" ? c.in === 0 : c.out <= m.duration + 1e-6),
          "Trim points must stay inside the file.",
        );
        check(
          ["brightness", "contrast", "saturation"].every((k) =>
            between(c[k] ?? 1, 0, 2),
          ),
        );
        check(
          between(c.volume, 0, 2) &&
            between(c.fadeIn) &&
            between(c.fadeOut) &&
            between(c.speed ?? 1, 0.5, 2) &&
            between(c.opacity ?? 1, 0, 1) &&
            between(c.scale ?? 1, 0.05, 5),
        );
      }
      if (key === "titles" || key === "layers")
        check(between(c.x, 0, 1) && between(c.y, 0, 1));
    }
  }
  let t = 0;
  for (const c of p.clips.toSorted((a, b) => a.start - b.start)) {
    check(c.start >= t - 1e-7, "Main clips cannot overlap.");
    t = end(c);
  }
  return p;
}
function end(c) {
  return c.mediaId ? c.start + (c.out - c.in) / (c.speed || 1) : c.end;
}
app.get("/api/projects", (q, r) => r.json({ projects: all("projects") }));
app.get("/api/projects/:id", (q, r) => r.json(need("projects", q.params.id)));
app.post("/api/projects", (q, r) =>
  r
    .status(201)
    .json(save("projects", { ...validate(q.body), id: id(), version: 1 })),
);
app.put("/api/projects/:id", (q, r) => {
  const p = need("projects", q.params.id);
  check(Number.isInteger(q.body?.version), "Project version is required.");
  if (q.body?.version !== p.version)
    fail(409, "This project changed in another window.");
  r.json(
    save("projects", { ...validate(q.body), id: p.id, version: p.version + 1 }),
  );
});
const active = new Map(),
  finished = (j) => ["done", "cancelled", "failed"].includes(j.status);
// A deleted source stays pinned until every queued or running snapshot
// that needs it has finished, including jobs recovered after a restart.
function release(i) {
  if (get("media", i) || all("snapshot").some((s) => s.media[i])) return;
  for (const suffix of [
    "",
    ".jpg",
    ".strip.jpg",
    ".peaks",
    ".mp4",
    ".png",
    ".m4a",
  ]) {
    fs.rm(file(i + suffix), { force: true }, () => {});
  }
}
function retire(i) {
  const s = get("snapshot", "snap-" + i);
  if (!s) return;
  db.prepare("DELETE FROM records WHERE id=?").run(s.id);
  for (const key of Object.keys(s.media)) release(key);
}
for (const job of all("jobs")) if (finished(job)) retire(job.id);
app.post("/api/projects/:id/exports", (q, r) => {
  const p = need("projects", q.params.id),
    i = id();
  save("snapshot", {
    id: "snap-" + i,
    job: i,
    p,
    media: Object.fromEntries(
      refs(p).map((c) => [c.mediaId, need("media", c.mediaId)]),
    ),
  });
  r.status(202).json(
    save("jobs", {
      id: i,
      projectId: p.id,
      status: "queued",
      progress: 0,
      error: null,
    }),
  );
  setImmediate(pump);
});
app.get("/api/exports", (q, r) => r.json({ exports: all("jobs") }));
app.get("/api/exports/:id", (q, r) => r.json(need("jobs", q.params.id)));
app.get("/api/exports/:id/file", (q, r) => {
  const j = need("jobs", q.params.id);
  if (j.status !== "done") fail(409, "Export is not ready.");
  r.download(file(j.id + ".mp4"), "Forma.mp4", { dotfiles: "allow" });
});
app.delete("/api/exports/:id", (q, r) => {
  const j = need("jobs", q.params.id);
  if (finished(j)) fail(409, "Export has already ended.");
  j.status = "cancelled";
  save("jobs", j);
  active.get(j.id)?.kill("SIGKILL");
  if (!active.has(j.id)) retire(j.id);
  r.json(j);
});
function pump() {
  for (const j of all("jobs")) {
    if (active.size >= 2) return;
    if (finished(j) || active.has(j.id)) continue;
    const i = j.id;
    j.status = "running";
    save("jobs", j);
    active.set(i, null);
    const update = () => {
      if (need("jobs", i).status !== "cancelled") save("jobs", j);
    };
    require("./render")(
      need("snapshot", "snap-" + i),
      file,
      ff,
      end,
      (c) => active.set(i, c),
      (v) => {
        if (v > j.progress) {
          j.progress = v;
          update();
        }
        return need("jobs", i).status !== "cancelled";
      },
    )
      .then(() => {
        j.status = "done";
        j.progress = 1;
      })
      .catch((e) => {
        if (need("jobs", i).status !== "cancelled") console.error(e.message);
        j.status = "failed";
        j.error =
          e.message === "Empty timeline"
            ? e.message
            : "Unable to render the timeline. Check the source files.";
      })
      .finally(() => {
        update();
        active.delete(i);
        retire(i);
        pump();
      });
  }
}
app.use((q, r) => fail(404, "Resource not found."));
app.use((e, q, r, next) => {
  if (!e.status) console.error(e);
  r.status(e.status || 500).json({
    error: e.status ? e.message : "Could not process this request.",
  });
});
app.listen(process.env.PORT || 3000, () => {
  console.log("Forma ready");
  pump();
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    for (const c of children) c.kill("SIGKILL");
    process.exit();
  });
