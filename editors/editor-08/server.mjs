import express from "express";
import { DatabaseSync } from "node:sqlite";
import { randomUUID as uuid } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createCanvas } from "@napi-rs/canvas";
import { title, items, lengthOf, endOf, duration } from "./shared.mjs";
const dir = path.resolve(process.env.DATA_DIR || "data");
fs.mkdirSync(dir, { recursive: true });
const file = (id) => path.join(dir, id);
const db = new DatabaseSync(file("studio.db"));
db.exec(
  "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS records(id TEXT UNIQUE,kind TEXT,json TEXT)",
);
const put = (kind, o) =>
  db
    .prepare(
      "INSERT INTO records VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json",
    )
    .run(o.id, kind, JSON.stringify(o));
const list = (k) =>
  db
    .prepare("SELECT json FROM records WHERE kind=? ORDER BY rowid")
    .all(k)
    .map((r) => JSON.parse(r.json));
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const get = (kind, id) =>
  JSON.parse(
    db.prepare("SELECT json FROM records WHERE id=? AND kind=?").get(id, kind)
      ?.json || "null",
  ) || fail("Item not found", 404);
const remove = (id) => db.prepare("DELETE FROM records WHERE id=?").run(id);
const children = new Set();
function run(cmd, args, onData, signal) {
  return new Promise((resolve, reject) => {
    let output = "",
      error = "";
    const child = spawn(cmd, args, {
      signal,
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.add(child);
    child.stdout.on("data", (b) => (onData ? onData(b) : (output += b)));
    child.stderr.on("data", (b) => (error = (error + b).slice(-1500)));
    child.on("error", reject);
    child.on("close", (code) => {
      children.delete(child);
      code ? reject(Error(error || "Process stopped")) : resolve(output);
    });
  });
}
// Bound background thumbnail, waveform and proxy decoders independently of exports.
const decoders = [];
let decoding = 0;
async function ff(args, onData, signal) {
  if (!signal) {
    if (decoding >= 4) await new Promise((resolve) => decoders.push(resolve));
    else decoding++;
  }
  try {
    return await run(
      "ffmpeg",
      ["-v", "error", "-y", "-threads", "3", ...args],
      onData,
      signal,
    );
  } finally {
    if (!signal) {
      if (decoders.length) decoders.shift()();
      else decoding--;
    }
  }
}
for (const s of ["SIGTERM", "SIGINT"])
  process.on(s, () => {
    for (const c of children) c.kill("SIGKILL");
    process.exit();
  });
const app = express();
app.use(express.static("public"));
const visible = ({ mime, deleted, ...m }) => m;
app.get("/api/media", (q, r) =>
  r.json({
    media: list("media")
      .filter((m) => !m.deleted)
      .map(visible),
  }),
);
app.post("/api/media", async (q, r) => {
  const id = uuid(),
    name = q.query.name;
  if (typeof name !== "string" || !name.trim()) fail("Provide a file name");
  let size = 0;
  try {
    await pipeline(
      q,
      async function* (src) {
        for await (const b of src) {
          size += b.length;
          if (size > 2147483648) fail("Files must be 2 GB or smaller");
          yield b;
        }
      },
      fs.createWriteStream(file(id), { flush: true }),
    );
    const meta = JSON.parse(
      await run("ffprobe", [
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        file(id),
      ]),
    );
    const v = meta.streams.find(
        (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
      ),
      a = meta.streams.find((s) => s.codec_type === "audio");
    const fmt = meta.format.format_name;
    if ((!v && !a) || /hls|concat|dash|sdp|playlist/.test(fmt)) throw Error();
    const image =
      v &&
      !a &&
      (/pipe|image2|ico/.test(fmt) ||
        (/gif|webp|png|bmp|mjpeg|av1/.test(v.codec_name) &&
          (!meta.format.duration || v.nb_frames === "1")));
    const type = image ? "image" : v ? "video" : "audio",
      d = image
        ? null
        : Number(v?.duration || meta.format.duration || a?.duration);
    if (!image && !(d > 0 && Number.isFinite(d))) throw Error();
    let width = v?.width || null,
      height = v?.height || null;
    if (
      Math.abs(
        v?.side_data_list?.find((x) => x.rotation)?.rotation ||
          v?.tags?.rotate ||
          0,
      ) %
        180 ===
      90
    )
      [width, height] = [height, width];
    const mime = image
      ? "image/" +
        ({ mjpeg: "jpeg", av1: "avif" }[v.codec_name] || v.codec_name)
      : fmt.includes("mov")
        ? type + "/mp4"
        : fmt.includes("webm")
          ? type + "/webm"
          : fmt === "mp3"
            ? "audio/mpeg"
            : type + "/" + fmt.split(",")[0];
    if (v)
      await ff([
        "-i",
        file(id),
        "-map",
        "0:" + v.index,
        "-frames:v",
        "1",
        "-vf",
        "scale=400:240:force_original_aspect_ratio=decrease",
        file(id + ".jpg"),
      ]);
    else
      await ff(["-i", file(id), "-t", "0.2", "-f", "wav", file(id + ".wav")]);
    const check = file(id + (v ? ".jpg" : ".wav"));
    if (fs.statSync(check).size < 90) throw Error();
    if (!v) fs.unlinkSync(check);
    const m = {
      id,
      name,
      type,
      width,
      height,
      duration: d,
      hasAudio: !!a,
      mime,
    };
    put("media", m);
    r.status(201).json(visible(m));
  } catch (e) {
    for (const suffix of ["", ".jpg", ".wav"])
      fs.rmSync(file(id + suffix), { force: true });
    fail(e.status ? e.message : "Unable to decode this media file");
  }
});
const media = (id) => {
  const m = get("media", id);
  if (m.deleted) fail("Media not found", 404);
  return m;
};
app.get("/api/media/:id/file", (q, r) => {
  const m = media(q.params.id);
  r.type(m.mime).sendFile(file(m.id), { dotfiles: "allow" });
});
app.get("/api/media/:id/thumb", (q, r) =>
  r.sendFile(file(media(q.params.id).id + ".jpg"), { dotfiles: "allow" }),
);
const pending = new Map();
app.get("/api/media/:id/:kind", async (q, r) => {
  const m = media(q.params.id),
    k = q.params.kind;
  if (!["wave", "proxy", "strip"].includes(k)) fail("Item not found", 404);
  const target = file(
    m.id +
      {
        wave: ".json",
        proxy: m.type === "image" ? ".png" : ".mp4",
        strip: ".strip.jpg",
      }[k],
  );
  if (!fs.existsSync(target)) {
    if (!pending.has(target))
      pending.set(
        target,
        (async () => {
          const tmp = target + ".tmp" + path.extname(target),
            input = ["-i", file(m.id)];
          if (k === "wave") {
            let n = 0;
            const peaks = Array(1600).fill(0);
            await ff(
              [
                ...input,
                "-vn",
                "-ar",
                "4000",
                "-ac",
                "1",
                "-f",
                "s16le",
                "pipe:1",
              ],
              (b) => {
                for (let i = 0; i + 1 < b.length; i += 2) {
                  let j = Math.floor((n++ * 1600) / (4000 * m.duration));
                  if (j < 1600)
                    peaks[j] = Math.max(peaks[j], Math.abs(b.readInt16LE(i)));
                }
              },
            );
            fs.writeFileSync(tmp, JSON.stringify(peaks));
          } else if (k === "strip")
            await ff([
              ...input,
              "-vf",
              "fps=" +
                12 / m.duration +
                ",scale=128:72:force_original_aspect_ratio=decrease,pad=128:72:(ow-iw)/2:(oh-ih)/2,tile=12x1",
              "-frames:v",
              "1",
              tmp,
            ]);
          else
            await ff([
              ...input,
              ...(m.type === "image"
                ? ["-frames:v", "1"]
                : [
                    "-vf",
                    "scale='min(1280,iw)':-2:force_original_aspect_ratio=decrease:force_divisible_by=2",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "ultrafast",
                    "-pix_fmt",
                    "yuv420p",
                    "-g",
                    "24",
                    "-c:a",
                    "aac",
                    "-movflags",
                    "faststart",
                  ]),
              tmp,
            ]);
          fs.renameSync(tmp, target);
        })().finally(() => pending.delete(target)),
      );
    await pending.get(target);
  }
  r.sendFile(target, { dotfiles: "allow" });
});
app.delete("/api/media/:id", (q, r) => {
  const m = media(q.params.id);
  if (list("project").some((p) => items(p).some((c) => c.mediaId === m.id)))
    fail("A project still uses this file", 409);
  put("media", { ...m, deleted: true });
  collect();
  r.sendStatus(204);
});
app.use(express.json({ limit: "32mb" }));
const within = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
function validate(p) {
  const bad = () =>
    fail("Check the project dimensions, media, timing and properties");
  if (
    !p ||
    (p.markers != null &&
      (!Array.isArray(p.markers) ||
        !p.markers.every((x) => within(x, 0, 1e8)))) ||
    typeof p.name !== "string" ||
    !p.name.trim() ||
    ![p.width, p.height].every(
      (x) => Number.isInteger(x) && within(x, 1, 16384),
    ) ||
    !within(p.fps, 1, 240) ||
    ![p.clips, p.audio, p.titles, p.overlays ?? []].every(Array.isArray)
  )
    bad();
  const ids = new Set(),
    lib = new Map(
      list("media")
        .filter((m) => !m.deleted)
        .map((m) => [m.id, m]),
    );
  for (const c of items(p)) {
    if (
      !c ||
      typeof c.id !== "string" ||
      !c.id ||
      ids.has(c.id) ||
      !within(c.start, 0, 1e8)
    )
      bad();
    ids.add(c.id);
    if (p.titles.includes(c)) {
      if (
        typeof c.text !== "string" ||
        !within(c.end, 0, 1e8) ||
        c.end <= c.start ||
        ![c.x, c.y].every((x) => within(x, 0, 1)) ||
        !within(c.size, 0.00001, 1) ||
        !/^#[\da-f]{6}$/i.test(c.color)
      )
        bad();
    } else {
      const m = lib.get(c.mediaId);
      if (
        p.overlays?.includes(c) &&
        (![c.x, c.y, c.opacity].every((x) => within(x, 0, 1)) ||
          !within(c.scale, 0.05, 2))
      )
        bad();
      if (
        !m ||
        (p.audio.includes(c) ? !m.hasAudio : m.type === "audio") ||
        c.end != null ||
        !within(c.in, 0, 1e8) ||
        !within(c.out, 0, 1e8) ||
        c.out <= c.in ||
        (m.type === "image" ? c.in !== 0 : c.out > m.duration + 0.000001) ||
        !within(c.volume, 0, 2) ||
        ![c.fadeIn, c.fadeOut].every((x) => within(x, 0, 1e8)) ||
        !within(c.speed ?? 1, 0.5, 2)
      )
        bad();
      for (const [k, a, b] of [
        ["zoom", 1, 4],
        ["panX", 0, 1],
        ["panY", 0, 1],
        ["brightness", 0, 2],
        ["contrast", 0, 2],
        ["saturation", 0, 2],
      ])
        if (c[k] != null && !within(c[k], a, b)) bad();
    }
  }
  let last = 0;
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    if (c.start < last - 1e-7) fail("Video clips cannot overlap");
    last = endOf(c);
  }
  return p;
}
app.get("/api/projects", (q, r) => r.json({ projects: list("project") }));
app.post("/api/projects", (q, r) => {
  const p = { ...validate(q.body), id: uuid(), version: 1 };
  put("project", p);
  r.status(201).json(p);
});
app.get("/api/projects/:id", (q, r) => r.json(get("project", q.params.id)));
app.put("/api/projects/:id", (q, r) => {
  const { id, version } = get("project", q.params.id);
  if (!Number.isInteger(q.body?.version)) fail("Provide the project version");
  if (q.body?.version !== version)
    fail("This project changed in another window", 409);
  const p = { ...validate(q.body), id, version: version + 1 };
  put("project", p);
  r.json(p);
});
app.delete("/api/projects/:id", (q, r) => {
  remove(get("project", q.params.id).id);
  r.sendStatus(204);
});
// Encode only changes in the title layer. Each frame can serve many seconds of video.
async function titleLayer(p, tmp, signal) {
  const { width: w, height: h, fps: f } = p,
    canvas = createCanvas(w, h),
    ctx = canvas.getContext("2d");
  const boundaries = [
    ...new Set([
      0,
      ...p.titles.flatMap((t) => [
        Math.round(t.start * f),
        Math.round(t.end * f),
      ]),
    ]),
  ].sort((a, b) => a - b);
  const lines = ["ffconcat version 1.0"];
  let blank = false;
  for (const [i, frame] of boundaries.entries()) {
    signal.throwIfAborted();
    const visible = p.titles.filter(
      (t) => Math.round(t.start * f) <= frame && Math.round(t.end * f) > frame,
    );
    const name = visible.length ? i + ".png" : "blank.png";
    if (visible.length || !blank) {
      ctx.clearRect(0, 0, w, h);
      for (const t of visible) title(ctx, t, w, h);
      await fs.promises.writeFile(
        path.join(tmp, name),
        await canvas.encode("png"),
      );
      if (!visible.length) blank = true;
    }
    lines.push("file " + name, "option framerate 1000");
    if (i + 1 < boundaries.length)
      lines.push("duration " + ((boundaries[i + 1] - frame) / f).toFixed(6));
  }
  const manifest = path.join(tmp, "titles.ffconcat");
  fs.writeFileSync(manifest, lines.join("\n") + "\n");
  return manifest;
}
async function render(job, signal, progress) {
  const { snapshot: p, id } = job,
    { width: w, height: h, fps: f } = p,
    d = duration(p);
  if (!d) throw Error("Add something to the timeline before exporting");
  const args = ["-filter_complex_threads", "3"],
    g = [
      `color=black:s=${w}x${h}:r=${f}:d=${d},format=yuv444p[v0]`,
      `anullsrc=r=48000:cl=stereo:d=${d}[a0]`,
    ];
  let n = 0,
    v = 0,
    a = 0;
  for (const c of [...p.clips, ...(p.overlays || []), ...p.audio]) {
    const m = get("media", c.mediaId),
      pic = m?.type === "image",
      len = lengthOf(c),
      speed = c.speed ?? 1;
    const fades = (prefix) =>
      [
        c.fadeIn && `${prefix}fade=t=in:d=${c.fadeIn}`,
        c.fadeOut &&
          `${prefix}fade=t=out:st=${Math.max(0, len - c.fadeOut)}:d=${c.fadeOut}`,
      ].filter(Boolean);
    if (!pic) args.push("-ss", String(c.in), "-t", String(c.out - c.in));
    args.push("-threads", "2", "-i", file(m.id));
    if (p.overlays?.includes(c)) {
      const scale = Math.min(w / m.width, h / m.height) * c.scale;
      const filters = [
        `scale=${Math.max(1, Math.round(m.width * scale))}:${Math.max(1, Math.round(m.height * scale))}`,
        "setsar=1",
        "format=rgba",
        "colorchannelmixer=aa=" + c.opacity,
        `setpts=(PTS-STARTPTS)/${speed}`,
        `tpad=stop_mode=clone:stop_duration=${pic ? len + 1 : 1}`,
        `fps=${f}`,
        ...fades("").map((x) => x + ":alpha=1"),
        "format=yuva444p",
        `setpts=PTS+${Math.round(c.start * f)}`,
      ];
      g.push(
        `[${n}:V:0]${filters.join(",")}[l${n}]`,
        `[v${v}][l${n}]overlay=x=${w * c.x}-w/2:y=${h * c.y}-h/2:format=yuv444:enable='gte(n,${Math.round(c.start * f)})*lt(n,${Math.round(endOf(c) * f)})'[v${++v}]`,
      );
    } else if (p.clips.includes(c)) {
      const filters = [];
      const scale = Math.min(w / m.width, h / m.height) * (c.zoom ?? 1),
        sw = Math.max(1, Math.round(m.width * scale)),
        sh = Math.max(1, Math.round(m.height * scale));
      filters.push(`scale=${sw}:${sh}`, "setsar=1", "format=gbrp");
      if (c.flip) filters.push("hflip");
      if (c.brightness != null || c.contrast != null) {
        const eq = `(val*${c.brightness ?? 1}-127.5)*${c.contrast ?? 1}+127.5`;
        filters.push(`lutrgb=r=${eq}:g=${eq}:b=${eq}`);
      }
      if (c.saturation != null) {
        const s = c.saturation,
          b = [0.213, 0.715, 0.072].map((x) => x * (1 - s));
        filters.push(
          "colorchannelmixer=" +
            b
              .flatMap((_, i) => [...b.map((x, j) => x + (i === j ? s : 0)), 0])
              .join(":"),
        );
      }
      filters.push(
        `crop=${Math.min(w, sw)}:${Math.min(h, sh)}:(iw-ow)*${c.panX ?? 0.5}:(ih-oh)*${c.panY ?? 0.5}`,
        `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`,
        "format=yuv444p",
        `setpts=(PTS-STARTPTS)/${speed}`,
        `tpad=stop_mode=clone:stop_duration=${pic ? len + 1 : 1}`,
        `fps=${f}`,
        ...fades(""),
        `setpts=PTS+${Math.round(c.start * f)}`,
      );

      g.push(
        `[${n}:V:0]${filters.join(",")}[l${n}]`,
        `[v${v}][l${n}]overlay=format=yuv444:enable='gte(n,${Math.round(c.start * f)})*lt(n,${Math.round(endOf(c) * f)})'[v${++v}]`,
      );
    }
    if (m?.hasAudio && c.volume) {
      const filters = [
        "aresample=48000",
        "aformat=channel_layouts=stereo",
        "asetpts=PTS-STARTPTS",
        ...(speed === 1 ? [] : ["atempo=" + speed]),
        "atrim=duration=" + len,
        "volume=" + c.volume,
        ...fades("a"),
        "adelay=" + Math.round(c.start * 48000) + "S:all=1",
      ];
      g.push(`[${n}:a:0]${filters.join(",")}[a${++a}]`);
    }
    n++;
  }
  g.push(
    Array.from({ length: a + 1 }, (_, i) => "[a" + i + "]").join("") +
      "amix=inputs=" +
      (a + 1) +
      ":duration=first:normalize=0[mix]",
  );
  const work = fs.mkdtempSync(file(id + "-work-")),
    tmp = path.join(work, "output.mp4");
  try {
    if (p.titles.length) {
      args.push(
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        await titleLayer(p, work, signal),
      );
      g.push(
        `[${n}:v]format=yuva444p,settb=1/${Math.round(f * 1000)},setpts=round(PTS/1000)*1000[titles]`,
        `[v${v}][titles]overlay=format=yuv444[v${++v}]`,
      );
    }
    await ff(
      [
        ...args,
        "-filter_complex",
        g.join(";"),
        "-map",
        "[v" + v + "]",
        "-map",
        "[mix]",
        "-t",
        String(d),
        "-c:v",
        "libx264",
        "-threads",
        "4",
        "-preset",
        "veryfast",
        "-crf",
        "17",
        "-pix_fmt",
        w % 2 || h % 2 ? "yuv444p" : "yuv420p",
        "-r",
        String(f),
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-progress",
        "pipe:1",
        tmp,
      ],
      (b) => {
        const match = String(b).match(/out_time_us=(\d+)/);
        if (match) progress(Math.min(0.99, +match[1] / 1000000 / d));
      },
      signal,
    );
    fs.renameSync(tmp, file(id + ".mp4"));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
// Retain removed sources only while an unfinished snapshot references them.
function collect() {
  const pinned = new Set(
    list("export").flatMap((j) =>
      j.snapshot ? items(j.snapshot).map((c) => c.mediaId) : [],
    ),
  );
  for (const m of list("media"))
    if (m.deleted && !pinned.has(m.id)) {
      for (const suffix of ["", ".jpg", ".strip.jpg", ".json", ".mp4", ".png"])
        fs.rmSync(file(m.id + suffix), { force: true });
      remove(m.id);
    }
}
const summary = ({ snapshot, ...j }) => j;
const active = new Map();
function pump() {
  for (const j of list("export")) {
    if (active.size >= 2) break;
    if (!["running", "queued"].includes(j.status) || active.has(j.id)) continue;
    const controller = new AbortController();
    active.set(j.id, controller);
    j.status = "running";
    put("export", j);
    render(j, controller.signal, (x) => {
      if (!controller.signal.aborted && x > j.progress) {
        j.progress = x;
        put("export", j);
      }
    })
      .then(() => {
        j.status = "done";
        j.progress = 1;
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        console.error(e.message);
        j.status = "failed";
        j.error = e.message;
      })
      .finally(() => {
        if (!controller.signal.aborted) put("export", summary(j));
        active.delete(j.id);
        collect();
        setImmediate(pump);
      });
  }
}
app.post("/api/projects/:id/exports", (q, r) => {
  const snapshot = get("project", q.params.id),
    j = {
      id: uuid(),
      projectId: snapshot.id,
      status: "queued",
      progress: 0,
      error: null,
      snapshot,
    };
  put("export", j);
  r.status(202).json(summary(j));
  setImmediate(pump);
});
app.get("/api/exports", (q, r) =>
  r.json({ exports: list("export").map(summary) }),
);
app.get("/api/exports/:id", (q, r) =>
  r.json(summary(get("export", q.params.id))),
);
app.get("/api/exports/:id/file", (q, r) => {
  const j = get("export", q.params.id);
  if (j.status !== "done") fail("Export is not finished", 409);
  r.download(file(j.id + ".mp4"), "video.mp4", { dotfiles: "allow" });
});
app.delete("/api/exports/:id", (q, r) => {
  const j = summary(get("export", q.params.id));
  if (!["running", "queued"].includes(j.status))
    fail("Export has already ended", 409);
  active.get(j.id)?.abort();
  j.status = "cancelled";
  put("export", j);
  collect();
  r.json(j);
});
app.use((q, r) => r.status(404).json({ error: "Page not found" }));
app.use((e, q, r, next) => {
  if (r.headersSent) return next(e);
  if (!e.status) console.error(e);
  r.status(e.status || 500).json({
    error:
      e.status === 404
        ? "Item not found"
        : e.status === 400 && e.type
          ? "Invalid JSON"
          : e.message,
  });
});
app.listen(process.env.PORT || 3000, () => {
  console.log("Reelroom ready");
  collect();
  pump();
}).requestTimeout = 0;
