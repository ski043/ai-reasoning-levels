import React, { useEffect, useRef, useState, memo } from "react";
import {
  Scissors,
  CopyPlus,
  Trash2,
  Magnet,
  ZoomIn,
  ZoomOut,
  Scan,
  Film,
  Music2,
  Type,
  Plus,
  AudioLines,
  Flag,
  ChevronDown,
  BetweenHorizontalEnd,
  MousePointer2,
  UnfoldHorizontal,
  Lock,
  LockOpen,
} from "lucide-react";
import {
  S,
  set,
  frame,
  seek,
  stamp,
  find,
  media,
  clamp,
  edit,
  insert,
  split,
  duplicate,
  del,
  add,
  upload,
  addTitle,
  uid,
  toast,
} from "./state";
import { items, endOf, lengthOf, duration } from "./shared.mjs";
const waves = new Map();
function Wave({ c, m }) {
  const ref = useRef();
  useEffect(() => {
    let live = true;
    if (!waves.has(m.id))
      waves.set(
        m.id,
        fetch("/api/media/" + m.id + "/wave").then((r) => r.json()),
      );
    waves
      .get(m.id)
      .then((data) => {
        if (!live || !Array.isArray(data)) return;
        const el = ref.current,
          ctx = el.getContext("2d"),
          w = (el.width = Math.min(8000, Math.ceil(el.clientWidth))),
          h = (el.height = 64);
        ctx.fillStyle = "#86ead5";
        const scale = 30 / Math.max(200, ...data);
        for (let i = 0; i < w; i += 2) {
          const j = Math.floor(
              ((c.in + ((c.out - c.in) * i) / w) * data.length) / m.duration,
            ),
            v =
              Math.max(
                ...data.slice(
                  j,
                  j +
                    Math.ceil(
                      (2 * data.length * (c.out - c.in)) / w / m.duration,
                    ),
                ),
                0,
              ) *
              scale *
              c.volume;
          ctx.fillRect(i, 32 - v, 1.5, 2 * v + 1);
        }
      })
      .catch(() => {});
    return () => (live = false);
  }, [c, m, S.zoom]);
  return <canvas className="wave" ref={ref} />;
}
function dragClip(e, c, k, side) {
  e.stopPropagation();
  e.preventDefault();
  const sc = document.querySelector(".scroll"),
    origin = e.clientX - sc.scrollLeft,
    z = S.zoom,
    base = S.p;
  const start = c.start,
    end = endOf(c),
    m = media(c.mediaId),
    speed = c.speed ?? 1;
  const rest = base.clips.filter((x) => x.id !== c.id);
  const min =
    k === "clips"
      ? Math.max(0, ...rest.filter((x) => x.start < start).map(endOf))
      : 0;
  const max =
    k === "clips"
      ? Math.min(
          Infinity,
          ...rest.filter((x) => x.start > start).map((x) => x.start),
        )
      : Infinity;
  const anchors = [
    0,
    S.time,
    ...items(base)
      .filter((x) => x.id !== c.id)
      .flatMap((x) => [x.start, endOf(x)]),
    ...(base.markers || []),
  ];
  set({ sel: c.id, playing: false });
  let moved = false;
  function move(ev) {
    let dx = ev.clientX - sc.scrollLeft - origin;
    if (!moved && Math.abs(dx) < 3) return;
    moved = true;
    let dt = dx / z;
    let snap = Infinity;
    if (S.snap && !ev.altKey)
      for (const x of anchors)
        for (const a of side === "left"
          ? [start]
          : side === "right"
            ? [end]
            : [start, end])
          if (Math.abs(x - a - dt) < Math.abs(snap)) snap = x - a - dt;
    const delta =
      Math.abs(snap) < 7 / z
        ? dt + snap
        : frame((side === "right" ? end : start) + dt) -
          (side === "right" ? end : start);
    const p = structuredClone(base),
      b = find(p, c.id);
    if (!side) {
      p[k] = p[k].filter((x) => x !== b);
      b.start = Math.max(0, start + delta);
      if (k === "titles") b.end = b.start + lengthOf(c);
      const target =
        k === "clips" &&
        p.clips.find((x) => b.start >= x.start && b.start < endOf(x));
      if (target && target.start >= end - 0.000001) {
        const boundary = endOf(target);
        for (const x of p.clips)
          if (x.start >= end - 0.000001 && x.start < boundary)
            x.start -= lengthOf(c);
        b.start = boundary - lengthOf(c);
      } else if (target && target.start < start) {
        b.start = target.start;
        for (const x of p.clips)
          if (x.start >= b.start && x.start < start) x.start += lengthOf(c);
      }
      insert(p, b, k);
    } else if (side === "left") {
      b.start = clamp(
        start + delta,
        Math.max(min, m?.duration ? start - c.in / speed : 0),
        end - 1 / base.fps,
      );
      if (m?.duration) b.in = Math.max(0, c.in + (b.start - start) * speed);
      else if (m) b.out = (end - b.start) * speed;
    } else {
      const stop = clamp(
        end + delta,
        start + 1 / base.fps,
        Math.min(
          max,
          m?.duration ? start + (m.duration - c.in) / speed : Infinity,
        ),
      );
      if (m)
        b.out = Math.min(m.duration ?? Infinity, c.in + (stop - start) * speed);
      else b.end = stop;
    }
    set({ p });
  }
  function finish() {
    window.removeEventListener("pointermove", move);
    if (moved) {
      const result = S.p;
      S.p = base;
      edit((p) => Object.assign(p, result));
    } else if (k === "titles" || S.time < c.start || S.time >= end)
      seek(c.start);
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish, { once: true });
}
const Clip = memo(function Clip({ c, k, z, selected }) {
  const m = media(c.mediaId),
    width = lengthOf(c) * z,
    count = Math.min(120, Math.ceil(width / 80));
  return (
    <div
      title={(m?.name || c.text) + " · " + lengthOf(c).toFixed(2) + "s"}
      className={"clip " + k + (selected ? " selected" : "")}
      style={{ left: c.start * z, width: Math.max(3, width) }}
      onPointerDown={(e) => dragClip(e, c, k)}
    >
      {(k === "clips" || k === "overlays") && m && (
        <div className="frames">
          {Array.from({ length: count }, (_, i) => (
            <span
              key={i}
              style={{
                backgroundImage:
                  "url(/api/media/" +
                  m.id +
                  (m.type === "image" ? "/thumb)" : "/strip)"),
                backgroundSize: m.type === "image" ? "cover" : "1200% 100%",
                backgroundPosition:
                  m.type === "image"
                    ? "center"
                    : (Math.min(
                        11,
                        Math.floor(
                          (12 * (c.in + ((c.out - c.in) * i) / count)) /
                            m.duration,
                        ),
                      ) *
                        100) /
                        11 +
                      "% center",
              }}
            />
          ))}
        </div>
      )}
      {m?.hasAudio && <Wave c={c} m={m} />}
      <div className="clipName">
        {m?.name || c.text}
        {c.speed && c.speed !== 1 ? " · " + c.speed + "×" : ""}
      </div>
      {["left", "right"].map((side, i) => (
        <React.Fragment key={side}>
          <div
            className={"handle " + side}
            onPointerDown={(e) => dragClip(e, c, k, side)}
          />
          <div
            className={"fade " + side}
            style={{ width: (i ? c.fadeOut : c.fadeIn) * z || 0 }}
          />
        </React.Fragment>
      ))}
    </div>
  );
});
function rows(p) {
  return [
    "titles",
    ...(p.overlays?.length ? ["overlays"] : []),
    "clips",
    "audio",
  ].flatMap((k) => {
    const lanes = [[]];
    for (const c of [...p[k]].sort((a, b) => a.start - b.start)) {
      let lane = lanes.find(
        (l) => !l.length || endOf(l.at(-1)) <= c.start + 0.00001,
      );
      if (!lane) {
        lane = [];
        lanes.push(lane);
      }
      lane.push(c);
    }
    return lanes.map((clips, i) => ({ k, i, clips }));
  });
}
export function zoom(z, fit = false) {
  const el = document.querySelector(".scroll"),
    x = S.time * S.zoom - el.scrollLeft;
  set({ zoom: clamp(z, 0.05, 500) });
  requestAnimationFrame(
    () =>
      (el.scrollLeft = fit
        ? 0
        : S.time * S.zoom - clamp(x, 0, el.clientWidth * 0.8)),
  );
}
export function mark() {
  edit((p) => {
    p.markers = p.markers || [];
    const i = p.markers.findIndex((t) => Math.abs(t - S.time) < 0.01);
    if (i >= 0) p.markers.splice(i, 1);
    else p.markers.push(S.time);
  });
}
const Tracks = memo(function Tracks({ p, z, sel, w }) {
  const lanes = rows(p);
  const interval =
    [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600].find(
      (x) => x * z >= 64,
    ) || 7200;
  function time(e) {
    return Math.max(
      0,
      frame(
        (e.clientX -
          document.querySelector(".rail").getBoundingClientRect().left) /
          z,
      ),
    );
  }
  function scrub(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    if (!e.target.closest(".ruler")) S.sel = null;
    const move = (e) => seek(time(e));
    move(e);
    window.addEventListener("pointermove", move);
    window.addEventListener(
      "pointerup",
      () => window.removeEventListener("pointermove", move),
      { once: true },
    );
  }
  return (
    <>
      <div
        className="ruler"
        onPointerDown={scrub}
        style={{ backgroundSize: (interval * z) / 10 + "px 5px" }}
      >
        {Array.from(
          { length: Math.min(2500, Math.ceil(w / (interval * z))) },
          (_, i) => (
            <span key={i} style={{ left: i * interval * z }}>
              {interval < 1
                ? (i * interval).toFixed(1) + "s"
                : stamp(i * interval, false)}
            </span>
          ),
        )}
        {p.markers?.map((t) => (
          <button
            className="marker"
            key={t}
            style={{ left: t * z }}
            onPointerDown={(e) => {
              e.stopPropagation();
              seek(t);
            }}
            onDoubleClick={mark}
            title="Double-click to remove marker"
          >
            <Flag size={14} />
          </button>
        ))}
      </div>
      {lanes.map(({ k, i, clips }) => (
        <div
          key={k + i}
          className={"lane " + k}
          onPointerDown={scrub}
          onDragOver={(e) => {
            e.preventDefault();
            e.currentTarget.classList.add("over");
          }}
          onDragLeave={(e) => e.currentTarget.classList.remove("over")}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            set({ over: false });
            e.currentTarget.classList.remove("over");
            const m = media(e.dataTransfer.getData("media")),
              at = time(e);
            if (m)
              add(m, at, k === "audio" && m.hasAudio, {}, k === "overlays");
            else if (e.dataTransfer.files.length)
              upload([...e.dataTransfer.files], at);
          }}
        >
          {clips.map((c) => (
            <Clip key={c.id} c={c} k={k} z={z} selected={sel === c.id} />
          ))}
          {!clips.length && k === "clips" && (
            <div className="hint">
              <Film />
              Drop video or images here
            </div>
          )}
        </div>
      ))}
    </>
  );
});
export function Timeline() {
  const { p, zoom: z, sel, time } = S,
    d = duration(p),
    lanes = rows(p),
    ref = useRef(),
    heads = useRef();
  const [width, resize] = useState(1200);
  useEffect(() => {
    const el = ref.current;
    if (
      sel &&
      find() &&
      (time * z < el.scrollLeft || time * z > el.scrollLeft + width - 24)
    )
      el.scrollLeft = Math.max(0, time * z - width * 0.25);
  }, [sel]);
  useEffect(() => {
    const obs = new ResizeObserver(() => resize(ref.current.clientWidth));
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (
      S.playing &&
      (time * z > el.scrollLeft + width - 30 || time * z < el.scrollLeft)
    )
      el.scrollLeft = Math.max(0, time * z - 60);
  }, [time]);
  const w = Math.max(
    width - 20,
    d * z + width / 3,
    ...(p.markers || []).map((t) => t * z + 100),
  );
  return (
    <section className="timeline">
      <div className="toolbar row">
        <button
          title="Select (V)"
          className={!S.blade ? "active" : ""}
          onClick={() => set({ blade: false, sel: null })}
        >
          <MousePointer2 />
        </button>
        <button title="Split at playhead (S)" onClick={split}>
          <Scissors />
        </button>
        <button
          title="Duplicate (⌘D)"
          disabled={!find()}
          onClick={() => duplicate()}
        >
          <CopyPlus />
        </button>
        <button
          title="Delete (Backspace)"
          disabled={!find()}
          onClick={() => del()}
        >
          <Trash2 />
        </button>
        <button
          title="Ripple delete (Shift + Delete)"
          disabled={!find()}
          onClick={() => del(true)}
        >
          <BetweenHorizontalEnd />
        </button>
        <span className="divider" />
        <button title="Add title (T)" onClick={() => addTitle()}>
          <Type />
        </button>
        <button title="Toggle marker (M)" onClick={mark}>
          <Flag />
        </button>
        <button
          title="Snap (N)"
          className={S.snap ? "lit" : ""}
          onClick={() => set({ snap: !S.snap })}
        >
          <Magnet />
        </button>
        <span className="grow" />
        <button
          title="Fit timeline (F)"
          onClick={() => zoom((width - 65) / (d || 16), true)}
        >
          <Scan />
        </button>
        <span className="divider" />
        <button title="Zoom out (-)" onClick={() => zoom(z / 1.4)}>
          <ZoomOut />
        </button>
        <input
          aria-label="Timeline zoom"
          type="range"
          min="-3"
          max="6.22"
          step=".01"
          style={{ "--fill": ((Math.log(z) + 3) / 9.22) * 100 + "%" }}
          value={Math.log(z)}
          onChange={(e) => zoom(Math.exp(+e.target.value))}
        />
        <button title="Zoom in (+)" onClick={() => zoom(z * 1.4)}>
          <ZoomIn />
        </button>
      </div>
      <div className="tracks">
        <div className="heads" ref={heads}>
          <div className="ruler clock">{stamp(time)}</div>
          {lanes.map(({ k, i }) => (
            <div className={"lane row " + k} key={k + i}>
              {k === "titles" ? (
                <Type />
              ) : k === "audio" ? (
                <Music2 />
              ) : (
                <Film />
              )}
              {k === "titles"
                ? "Text"
                : k === "audio"
                  ? "Audio"
                  : k === "overlays"
                    ? "Overlay"
                    : "Video"}{" "}
              {i + 1}
              <span className="grow" />
              <button
                title={k === "titles" ? "New title" : "Import media"}
                onClick={() =>
                  k === "titles"
                    ? addTitle()
                    : document.querySelector("#files").click()
                }
              >
                <Plus size={14} />
              </button>
            </div>
          ))}
        </div>
        <div
          className="scroll"
          ref={ref}
          onScroll={(e) => (heads.current.scrollTop = e.target.scrollTop)}
        >
          <div className="rail" style={{ width: w }}>
            <Tracks p={p} z={z} sel={sel} w={w} />
            <div className="needle" style={{ left: time * z }} />
          </div>
        </div>
      </div>
    </section>
  );
}
