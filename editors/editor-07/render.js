const fs = require("node:fs"),
  { createCanvas } = require("@napi-rs/canvas"),
  paint = require("./public/title");
module.exports = async (
  { job: id, p, media },
  file,
  ff,
  end,
  started,
  progress,
) => {
  const { width: w, height: h, fps: f, clips, audio, titles, layers = [] } = p;
  const duration = Math.max(
    0,
    ...[...clips, ...audio, ...titles, ...layers].map(end),
  );
  if (!duration) throw Error("Empty timeline");
  const frame = (t) => Math.round(t * f),
    N = Math.ceil(duration * f - 1e-8) || 1,
    D = N / f;
  const odd = w % 2 || h % 2,
    pix = odd ? "yuv444p" : "yuv420p";
  const args = [],
    g = [],
    sounds = [],
    parts = [],
    tmp = [],
    prefix = file(id + "-" + process.pid);
  let index = 0,
    cursor = 0;
  const gap = (n) => {
    if (n > 0) {
      g.push(
        "color=black:s=" +
          w +
          "x" +
          h +
          ":r=" +
          f +
          ",format=" +
          pix +
          ",trim=end_frame=" +
          n +
          "[b" +
          parts.length +
          "]",
      );
      parts.push("[b" + parts.length + "]");
    }
  };
  function source(c, kind) {
    const m = media[c.mediaId],
      i = index++,
      speed = c.speed || 1,
      d = end(c) - c.start,
      first = frame(c.start),
      n = frame(end(c)) - first;
    if (m.type !== "image")
      args.push("-ss", c.in.toFixed(8), "-t", (c.out - c.in).toFixed(8));
    args.push("-i", file(m.id));
    const fade = (a) =>
      [
        c.fadeIn && a + "fade=t=in:d=" + c.fadeIn,
        c.fadeOut &&
          a + "fade=t=out:st=" + Math.max(0, d - c.fadeOut) + ":d=" + c.fadeOut,
      ].filter(Boolean);
    if (m.hasAudio && c.volume) {
      g.push(
        [
          "[" + i + ":a:0]aresample=48000",
          "aformat=channel_layouts=stereo",
          "asetpts=PTS-STARTPTS",
          "atempo=" + speed,
          "volume=" + c.volume,
          ...fade("a"),
          "adelay=" + Math.round(c.start * 48000) + "S:all=1[s" + i + "]",
        ].join(","),
      );
      sounds.push("[s" + i + "]");
    }
    if (kind === "audio" || n <= 0) return;
    const layer = kind === "layer",
      scale = c.scale || 1,
      W = Math.max(2, Math.round((w * scale) / 2) * 2),
      H = Math.max(2, Math.round((h * scale) / 2) * 2);
    const a = [
      "[" + i + ":V:0]setpts=(PTS-STARTPTS)/" + speed,
      "fps=" + f + ":round=near:eof_action=pass",
      "scale=" +
        W +
        ":" +
        H +
        ":force_original_aspect_ratio=decrease:force_divisible_by=2",
      "setsar=1",
      "format=" + (layer ? "yuva420p" : pix),
      "tpad=stop_mode=clone:stop=" + n,
      "trim=end_frame=" + n,
      "setpts=N/(" + f + "*TB)",
    ];
    if (c.gray || c.saturation != null) {
      const s = c.gray ? 0 : c.saturation;
      const values = [0.213, 0.715, 0.072].flatMap((_, i) =>
        [0.213, 0.715, 0.072].map((v, j) => (1 - s) * v + (i === j ? s : 0)),
      );
      a.push(
        "colorchannelmixer=" +
          values.slice(0, 3).join(":") +
          ":0:" +
          values.slice(3, 6).join(":") +
          ":0:" +
          values.slice(6).join(":"),
      );
    }
    if (c.brightness != null || c.contrast != null) {
      const exp =
        "(val*" +
        (c.brightness ?? 1) +
        "-127.5)*" +
        (c.contrast ?? 1) +
        "+127.5";
      a.push("lutrgb=r=" + exp + ":g=" + exp + ":b=" + exp);
    }
    a.push("format=" + (layer ? "yuva420p" : pix));
    if (c.flip) a.push("hflip");
    if (!layer) {
      if (scale > 1 || odd)
        a.push("crop=min(iw\\," + w + "):min(ih\\," + h + ")");
      a.push("pad=" + w + ":" + h + ":(ow-iw)/2:(oh-ih)/2:black", ...fade(""));
      gap(first - cursor);
      cursor = first + n;
      parts.push("[v" + i + "]");
    } else
      a.push(
        ...fade(""),
        "colorchannelmixer=aa=" + (c.opacity ?? 1),
        "setpts=PTS+" + first,
      );
    g.push(a.join(",") + "[v" + i + "]");
    if (layer)
      overlay("[v" + i + "]", c, "W*" + c.x + "-w/2:H*" + c.y + "-h/2");
  }
  let last = "[base]",
    count = 0;
  function overlay(label, c, xy) {
    const out = "[mix" + count++ + "]";
    g.push(
      last +
        label +
        "overlay=" +
        xy +
        (odd ? ":format=yuv444" : "") +
        ":eof_action=repeat:enable='between(n," +
        frame(c.start) +
        "," +
        (frame(end(c)) - 1) +
        ")'" +
        out,
    );
    last = out;
  }
  try {
    for (const c of clips.toSorted((a, b) => a.start - b.start))
      source(c, "main");
    gap(N - cursor);
    g.push(
      parts.join("") +
        "concat=n=" +
        parts.length +
        ":v=1:a=0,fps=" +
        f +
        ",setsar=1[base]",
    );
    for (const c of audio) source(c, "audio");
    for (const c of layers) source(c, "layer");
    // Encode only the frames at which text changes. FFmpeg holds each
    // transparent PNG until the next change, using a single overlay input.
    if (titles.length) {
      const manifest = prefix + ".ffconcat",
        lines = ["ffconcat version 1.0"];
      const changes = [
        ...new Set([
          0,
          ...titles.flatMap((c) => [frame(c.start), frame(c.end)]),
        ]),
      ]
        .filter((t) => t < N)
        .sort((a, b) => a - b);
      const canvas = createCanvas(w, h),
        ctx = canvas.getContext("2d");
      let blank;
      for (const [i, t] of changes.entries()) {
        if (!progress(0)) throw Error("Cancelled");
        const active = titles.filter(
          (c) => frame(c.start) <= t && t < frame(c.end),
        );
        let png = blank;
        if (active.length || !blank) {
          ctx.clearRect(0, 0, w, h);
          for (const c of active) paint(ctx, c, w, h);
          png = prefix + "-" + i + ".png";
          tmp.push(png);
          await fs.promises.writeFile(png, await canvas.encode("png"));
          if (!active.length) blank = png;
        }
        lines.push(
          "file " + require("node:path").basename(png),
          "option framerate " + f,
          "duration " + (((changes[i + 1] ?? N) - t) / f).toFixed(8),
        );
      }
      tmp.push(manifest);
      fs.writeFileSync(manifest, lines.join("\n") + "\n");
      if (!progress(0)) throw Error("Cancelled");
      args.push("-f", "concat", "-safe", "0", "-i", manifest);
      overlay("[" + index++ + ":v]", { start: 0, end: D }, "0:0");
    }
    g.push(
      "anullsrc=r=48000:cl=stereo:d=" + D + "[silence]",
      "[silence]" +
        sounds.join("") +
        "amix=inputs=" +
        (sounds.length + 1) +
        ":duration=first:normalize=0,atrim=duration=" +
        D +
        ",asetpts=N/SR/TB[audio]",
    );
    const script = prefix + ".txt";
    tmp.push(script);
    fs.writeFileSync(script, g.join(";\n"));
    await ff(
      [
        "-filter_complex_threads",
        "3",
        ...args,
        "-/filter_complex",
        script,
        "-map",
        last,
        "-map",
        "[audio]",
        "-t",
        String(D),
        "-r",
        String(f),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-threads",
        "4",
        "-crf",
        "17",
        "-pix_fmt",
        w % 2 || h % 2 ? "yuv444p" : "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-progress",
        "pipe:1",
        prefix + ".partial.mp4",
      ],
      (b) => {
        const m = /out_time_us=(\d+)/.exec(b);
        if (m) progress(Math.min(0.99, +m[1] / 1e6 / D));
      },
      started,
    );
    fs.renameSync(prefix + ".partial.mp4", file(id + ".mp4"));
  } finally {
    fs.rmSync(prefix + ".partial.mp4", { force: true });
    for (const x of tmp) fs.rmSync(x, { force: true });
  }
};
