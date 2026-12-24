import React, { useEffect, useRef } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  Maximize,
  Repeat,
  ChevronDown,
  Ratio,
} from "lucide-react";
import { S, set, seek, play, stamp, clamp, media, edit, toast } from "./state";
import { duration, endOf, lengthOf, title } from "./shared.mjs";
const cache = new Map();
let ac;
export function unlock() {
  if (!ac) ac = new AudioContext();
  if (ac.state === "suspended") ac.resume();
}
window.addEventListener("pointerdown", unlock);
window.addEventListener("keydown", unlock);
function source(c, m) {
  let entry = cache.get(c.id);
  if (!entry) {
    const el =
      m.type === "image" ? new Image() : document.createElement(m.type);
    entry = { el };
    cache.set(c.id, entry);
    el.preload = "auto";
    el.playsInline = true;
    el.onerror = () => {
      if (!entry.proxy) {
        entry.proxy = true;
        el.src = "/api/media/" + m.id + "/proxy";
        toast("Preparing browser-compatible media…");
      } else toast("Preview unavailable for " + m.name);
    };
    el.src = "/api/media/" + m.id + "/file";
  }
  if (ac && m.hasAudio && !entry.gain) {
    entry.gain = ac.createGain();
    ac.createMediaElementSource(entry.el)
      .connect(entry.gain)
      .connect(ac.destination);
  }
  return entry;
}
function animate(canvas) {
  let raf,
    prev = 0,
    was = false,
    last = "",
    tick = 0;
  const ctx = canvas.getContext("2d", { alpha: false });
  function next(now) {
    raf = requestAnimationFrame(next);
    const { p, playing } = S;
    if (!p) return;
    let t = S.time;
    if (playing && was) {
      t += Math.max(0, (now - prev) / 1000);
      if (t >= duration(p)) {
        t = S.loop ? 0 : duration(p);
        if (!S.loop) set({ playing: false });
      }
      S.time = t;
      if (now - tick >= 30 || !S.playing) {
        tick = now;
        set({});
      }
    }
    was = S.playing;
    prev = now;
    if (t === duration(p) && t > 0) t = Math.max(0, t - 0.5 / p.fps);
    const active = new Set();
    const layers = [];
    for (const c of [...p.clips, ...(p.overlays || []), ...p.audio]) {
      const m = media(c.mediaId);
      if (!m) continue;
      const on = t >= c.start && t < endOf(c);
      if (!on && (c.start < t || c.start > t + 1.2)) continue;
      const e = source(c, m),
        { el, gain } = e;
      active.add(c.id);
      const local = Math.max(0, t - c.start),
        pos = c.in + local * (c.speed ?? 1);
      const alpha =
        (c.fadeIn ? Math.min(1, local / c.fadeIn) : 1) *
        (c.fadeOut
          ? Math.min(
              1,
              (lengthOf(c) - local) / Math.min(c.fadeOut, lengthOf(c)),
            )
          : 1);
      if (m.type !== "image") {
        if (
          !el.seeking &&
          Math.abs(el.currentTime - pos) > (playing && on ? 0.12 : 0.001)
        )
          el.currentTime = pos;
        if (el.playbackRate !== (c.speed ?? 1)) el.playbackRate = c.speed ?? 1;
        if (gain) gain.gain.value = S.mute || !on ? 0 : c.volume * alpha;
        else el.muted = true;
        if (gain && el.muted) el.muted = false;
        if (playing && on) {
          if (el.paused && el.readyState >= 2) el.play().catch(() => {});
        } else if (!el.paused) el.pause();
      }
      if (on && !p.audio.includes(c))
        layers.push({ el, c, m, alpha, overlay: !!p.overlays?.includes(c) });
    }
    for (const [id, { el, gain }] of cache)
      if (!active.has(id)) {
        el.pause?.();
        if (
          cache.size > 12 ||
          !p.clips.concat(p.audio, p.overlays || []).some((c) => c.id === id)
        ) {
          gain?.disconnect();
          el.onerror = null;
          el.removeAttribute("src");
          el.load?.();
          cache.delete(id);
        }
      }
    const { width: w, height: h } = p;
    const picture = layers[0];
    const ready = layers.every(
      ({ el }) => el.naturalWidth || el.readyState >= 2,
    );
    const seeking = layers.some(({ el }) => el.seeking);
    const ct = layers.map(({ el }) => el.currentTime).join(",");
    if (
      picture &&
      !ready &&
      last.picture === picture.c.id &&
      last.ready &&
      last.p === p &&
      layers.some(({ el }) => el.seeking)
    )
      return;
    if (
      !playing &&
      last.inline === S.inline &&
      last.p === p &&
      last.t === t &&
      last.ready === ready &&
      last.ct === ct &&
      !seeking &&
      !last.seeking
    )
      return;
    last = {
      p,
      t,
      inline: S.inline,
      ready,
      picture: picture?.c.id,
      ct,
      seeking,
    };
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, w, h);
    for (const { el, c, m, alpha, overlay } of layers) {
      if (!el.naturalWidth && !(el.readyState >= 2)) continue;
      const scale =
          Math.min(w / m.width, h / m.height) *
          (overlay ? c.scale : (c.zoom ?? 1)),
        a = m.width * scale,
        b = m.height * scale;
      ctx.save();
      ctx.globalAlpha = alpha * (overlay ? c.opacity : 1);
      if (c.brightness != null || c.contrast != null || c.saturation != null)
        ctx.filter =
          "brightness(" +
          (c.brightness ?? 1) +
          ") contrast(" +
          (c.contrast ?? 1) +
          ") saturate(" +
          (c.saturation ?? 1) +
          ")";
      if (overlay) ctx.translate(w * c.x - a / 2, h * c.y - b / 2);
      else
        ctx.translate(
          (w - a) * (a > w ? (c.panX ?? 0.5) : 0.5),
          (h - b) * (b > h ? (c.panY ?? 0.5) : 0.5),
        );
      if (c.flip) {
        ctx.translate(a, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(el, 0, 0, a, b);
      ctx.restore();
    }
    for (const c of p.titles)
      if (c.id !== S.inline && c.start <= t && t < c.end) title(ctx, c, w, h);
  }
  raf = requestAnimationFrame(next);
  return () => cancelAnimationFrame(raf);
}
export function Player() {
  const ref = useRef(),
    stage = useRef(),
    p = S.p,
    d = duration(p);
  useEffect(() => animate(ref.current), []);
  function move(e, c) {
    e.preventDefault();
    e.stopPropagation();
    set({ sel: c.id, playing: false });
    const r = ref.current.getBoundingClientRect(),
      x = e.clientX,
      y = e.clientY;
    const drag = (ev) =>
      edit(
        (p) =>
          Object.assign(
            [...p.titles, ...(p.overlays || [])].find((t) => t.id === c.id),
            {
              x: clamp(c.x + (ev.clientX - x) / r.width, 0, 1),
              y: clamp(c.y + (ev.clientY - y) / r.height, 0, 1),
            },
          ),
        "position",
      );
    window.addEventListener("pointermove", drag);
    window.addEventListener(
      "pointerup",
      () => window.removeEventListener("pointermove", drag),
      { once: true },
    );
  }
  return (
    <section className="player" ref={stage}>
      <div className="row viewerHead">
        <b>Preview</b>
        <span className="grow" />
        <button onClick={() => set({ sel: null, modal: "format" })}>
          <Ratio />
          {ratio(p)} <ChevronDown size={13} />
        </button>
        <span className="divider" />
        <button
          title="Full screen"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : stage.current.requestFullscreen()
          }
        >
          <Maximize />
        </button>
      </div>
      <div className="stage" onPointerDown={() => set({ sel: null })}>
        <div
          className="screen"
          style={{
            aspectRatio: p.width + "/" + p.height,
            width: "min(100cqw, " + (100 * p.width) / p.height + "cqh)",
          }}
        >
          <canvas ref={ref} onDoubleClick={play} />
          {(p.overlays || [])
            .filter((c) => c.start <= S.time && S.time < endOf(c))
            .map((c) => {
              const m = media(c.mediaId),
                scale =
                  Math.min(p.width / m.width, p.height / m.height) * c.scale;
              return (
                <div
                  key={c.id}
                  className={"titleHit " + (c.id === S.sel ? "chosen" : "")}
                  style={{
                    left: c.x * 100 + "%",
                    top: c.y * 100 + "%",
                    width: (100 * scale * m.width) / p.width + "%",
                    height: (100 * scale * m.height) / p.height + "%",
                  }}
                  onPointerDown={(e) => move(e, c)}
                />
              );
            })}
          {p.titles
            .filter((c) => c.start <= S.time && S.time < c.end)
            .map((c) => (
              <div
                key={c.id}
                className={"titleHit " + (c.id === S.sel ? "chosen" : "")}
                contentEditable={S.inline === c.id ? "plaintext-only" : false}
                suppressContentEditableWarning
                onDoubleClick={(e) => {
                  const el = e.currentTarget;
                  set({ inline: c.id, playing: false, sel: c.id });
                  requestAnimationFrame(() => {
                    el.focus();
                    window.getSelection().selectAllChildren(el);
                  });
                }}
                onBlur={(e) => {
                  if (S.inline === c.id) {
                    const text = e.currentTarget.innerText;
                    S.inline = null;
                    edit(
                      (p) => (p.titles.find((t) => t.id === c.id).text = text),
                    );
                    set({});
                  }
                }}
                onPointerDown={(e) =>
                  S.inline === c.id ? e.stopPropagation() : move(e, c)
                }
                style={{
                  ...(S.inline === c.id
                    ? {
                        color: c.color,
                        background: c.box || "transparent",
                        cursor: "text",
                        userSelect: "text",
                      }
                    : {}),
                  left: c.x * 100 + "%",
                  top: c.y * 100 + "%",
                  fontSize: (c.size * 100 * p.height) / p.width + "cqw",
                  fontFamily: c.font || "Arial",
                  fontWeight: c.bold === false ? 400 : 700,
                }}
              >
                {c.text || "Text"}
              </div>
            ))}
        </div>
      </div>
      <div className="controls row">
        <div className="clock">
          <strong>{stamp(S.time)}</strong>
          <span> / </span>
          {stamp(d)}
        </div>
        <div className="transport row">
          <button title="Go to start (Home)" onClick={() => seek(0)}>
            <SkipBack />
          </button>
          <button
            title="Previous frame (←)"
            onClick={() => seek(S.time - 1 / p.fps)}
          >
            <ChevronLeft />
          </button>
          <button className="play" title="Play / pause (Space)" onClick={play}>
            {S.playing ? <Pause /> : <Play />}
          </button>
          <button
            title="Next frame (→)"
            onClick={() => seek(S.time + 1 / p.fps)}
          >
            <ChevronRight />
          </button>
          <button title="Go to end (End)" onClick={() => seek(d)}>
            <SkipForward />
          </button>
        </div>
        <div className="row right">
          <button
            title="Loop playback"
            className={S.loop ? "lit" : ""}
            onClick={() => set({ loop: !S.loop })}
          >
            <Repeat />
          </button>
          <button title="Mute monitor" onClick={() => set({ mute: !S.mute })}>
            {S.mute ? <VolumeX /> : <Volume2 />}
          </button>
        </div>
      </div>
    </section>
  );
}
export function ratio(p) {
  return (
    { 1: "1:1", 1.78: "16:9", 0.56: "9:16", 0.8: "4:5", 1.33: "4:3" }[
      +(p.width / p.height).toFixed(2)
    ] || p.width + " × " + p.height
  );
}
