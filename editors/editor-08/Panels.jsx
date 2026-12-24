import { Captions } from "./Extras";
import React, { useState } from "react";
import {
  FolderOpen,
  Type,
  Palette,
  Plus,
  Search,
  Upload,
  Music2,
  Film,
  Image,
  Trash2,
  SlidersHorizontal,
  Settings2,
  ChevronDown,
  RotateCcw,
  FlipHorizontal,
  AudioLines,
  Maximize2,
  Monitor,
  Smartphone,
  Square,
  RectangleVertical,
  Clock3,
  FileVideo,
  Layers,
  Check,
  GalleryHorizontalEnd,
  Expand,
  Grid2x2,
  List,
  Volume2,
  VolumeX,
  Move,
} from "lucide-react";
import {
  S,
  set,
  edit,
  patch,
  media,
  track,
  add,
  addTitle,
  find,
  stamp,
  uid,
  clamp,
  api,
  upload,
  toast,
  seek,
  insert,
} from "./state";
import { duration, lengthOf, endOf } from "./shared.mjs";
import { ratio } from "./Player";
const styles = [
  ["Basic title", {}],
  ["Headline", { size: 0.15, text: "HEADLINE" }],
  ["Subtitle", { bold: false, box: "#131316", size: 0.055, y: 0.85 }],
  ["Editorial", { font: "Georgia", bold: false, size: 0.12 }],
  ["Highlight", { color: "#161616", box: "#dafe64", size: 0.075 }],
  ["Outline", { stroke: true, size: 0.13 }],
  ["Lower third", { box: "#6548e4", size: 0.055, x: 0.25, y: 0.8 }],
  [
    "Credits",
    {
      font: "Courier New",
      bold: false,
      size: 0.055,
      text: "Directed by\nYour name",
    },
  ],
];
const palettes = [
  ["Dusk", "#34216d", "#ff8877"],
  ["Glacier", "#0c2870", "#82f6ec"],
  ["Rose", "#652453", "#ffb3d8"],
  ["Citrus", "#ff6b35", "#ffe391"],
  ["Ocean", "#020617", "#1767bb"],
  ["Forest", "#082c30", "#479e7f"],
  ["Midnight", "#141421", "#414666"],
  ["Paper", "#c5c0ba", "#fffaf1"],
];
function background([name, a, b]) {
  const el = document.createElement("canvas");
  el.width = S.p.width;
  el.height = S.p.height;
  const ctx = el.getContext("2d"),
    g = ctx.createLinearGradient(0, 0, el.width, el.height);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, el.width, el.height);
  el.toBlob((blob) =>
    upload(
      [new File([blob], name + ".png", { type: "image/png" })],
      Math.max(0, ...S.p.clips.map(endOf)),
    ),
  );
}
export function Library() {
  const { tab, lib } = S,
    [query, search] = useState(""),
    [list, toggle] = useState(false),
    [color, change] = useState("#7851eb");
  return (
    <section className="library panel">
      <div className="tabs row">
        {[
          ["Media", FolderOpen],
          ["Text", Type],
          ["Backgrounds", Palette],
        ].map(([t, I]) => (
          <button
            key={t}
            className={tab === t ? "current" : ""}
            onClick={() => set({ tab: t })}
          >
            <I />
            {t}
          </button>
        ))}
      </div>
      {tab === "Media" ? (
        <>
          <div className="row libTools">
            <button
              className="import"
              onClick={() => document.querySelector("#files").click()}
            >
              <Plus />
              Import media
            </button>
            <span className="grow" />
            <button
              className={S.search ? "lit" : ""}
              title="Search media"
              onClick={() => {
                search("");
                set({ search: !S.search });
              }}
            >
              <Search />
            </button>
            <button title="Switch layout" onClick={() => toggle(!list)}>
              {list ? <Grid2x2 /> : <List />}
            </button>
          </div>
          {S.search && (
            <input
              autoFocus
              className="search"
              placeholder="Search files"
              onChange={(e) => search(e.target.value)}
            />
          )}
          {S.uploading && <div className="busy">{S.uploading}</div>}
          {!lib.length ? (
            <button
              className="empty"
              onClick={() => document.querySelector("#files").click()}
            >
              <svg
                width="136"
                height="100"
                viewBox="0 0 150 110"
                fill="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="sky" x2="0" y2="1">
                    <stop stopColor="#a998ff" />
                    <stop offset="1" stopColor="#ffcbac" />
                  </linearGradient>
                </defs>
                <g transform="rotate(-14 70 55)">
                  <rect
                    x="18"
                    y="22"
                    width="80"
                    height="61"
                    rx="8"
                    fill="#393250"
                    stroke="#7862b1"
                  />
                  <path
                    d="M27 30h62M27 75h62"
                    stroke="#b095ff"
                    strokeWidth="4"
                    strokeDasharray="5 4"
                  />
                </g>
                <g transform="rotate(10 90 55)">
                  <rect
                    x="50"
                    y="21"
                    width="79"
                    height="61"
                    rx="8"
                    fill="#262337"
                    stroke="#967de3"
                  />
                  <rect
                    x="56"
                    y="27"
                    width="67"
                    height="49"
                    rx="4"
                    fill="url(#sky)"
                  />
                  <circle cx="103" cy="42" r="8" fill="#ffedb0" />
                  <path
                    d="M56 62 76 44 98 63 112 52 123 59V72Q123 76 119 76H60Q56 76 56 72Z"
                    fill="#7059bd"
                  />
                  <path
                    d="M56 69 70 58 81 66 98 52 123 69V72Q123 76 119 76H60Q56 76 56 72Z"
                    fill="#43367f"
                  />
                </g>
                <circle
                  cx="75"
                  cy="82"
                  r="17"
                  fill="#a98aff"
                  stroke="#202026"
                  strokeWidth="4"
                />
                <path
                  d="M69 82H81M75 76V88"
                  stroke="#211935"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <path
                  d="M30 8v10M25 13h10M135 75v8M131 79h8"
                  stroke="#b89afd"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <strong>Drop files here</strong>
              <span>
                or <em>browse</em> to import media
              </span>
              <small>Video, audio and images</small>
            </button>
          ) : (
            <div className={"assets " + (list ? "list" : "")}>
              {lib
                .filter((m) =>
                  m.name.toLowerCase().includes(query.toLowerCase()),
                )
                .map((m) => (
                  <div
                    className="asset"
                    key={m.id}
                    title={m.name + " · Click to preview and trim"}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("media", m.id)}
                    onClick={() =>
                      set({ modal: "source", source: m, playing: false })
                    }
                  >
                    <div className="thumb">
                      {m.type === "audio" ? (
                        <AudioLines size={30} />
                      ) : (
                        <img
                          loading="lazy"
                          draggable={false}
                          src={"/api/media/" + m.id + "/thumb"}
                        />
                      )}
                      <small>
                        {m.duration ? stamp(m.duration, false) : "IMG"}
                      </small>
                      <button
                        className="trash"
                        title="Remove media"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await api("media/" + m.id, "DELETE");
                          set({ lib: S.lib.filter((x) => x.id !== m.id) });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                      <button
                        className="plus"
                        title="Add to timeline"
                        onClick={(e) => {
                          e.stopPropagation();
                          add(m);
                        }}
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                    <span>{m.name}</span>
                  </div>
                ))}
            </div>
          )}
        </>
      ) : (
        <div className="content">
          {tab === "Text" ? (
            <>
              <button className="import wide" onClick={() => addTitle()}>
                <Plus />
                Add text
              </button>
              <Captions />
              <h4>Text presets</h4>
              <div className="presets">
                {styles.map(([name, s]) => (
                  <button
                    key={name}
                    onClick={() => addTitle({ text: name, ...s })}
                  >
                    <span
                      style={{
                        fontFamily: s.font || "Arial",
                        color: s.color,
                        background: s.box,
                        fontWeight: s.bold === false ? 400 : 700,
                        WebkitTextStroke: s.stroke ? "1px #9786d4" : "",
                      }}
                    >
                      {name}
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <h4>Solid color</h4>
              <div className="row">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => change(e.target.value)}
                />
                <button
                  className="import"
                  onClick={() => background(["Solid", color, color])}
                >
                  <Plus />
                  Add color
                </button>
              </div>
              <h4>Gradients</h4>
              <div className="presets">
                {palettes.map((a) => (
                  <button
                    key={a[0]}
                    style={{
                      background:
                        "linear-gradient(135deg," + a[1] + "," + a[2] + ")",
                    }}
                    onClick={() => background(a)}
                  >
                    {a[0]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
function NumberField({
  label,
  value,
  min = 0,
  max = 1e6,
  step = 0.01,
  onChange,
}) {
  return (
    <label className="number">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        key={value}
        defaultValue={+value.toFixed(3)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (e.target.value !== "" && +e.target.value !== +value.toFixed(3))
            onChange(clamp(+e.target.value, min, max));
          e.target.value = +value.toFixed(3);
        }}
      />
    </label>
  );
}
function Slider({
  label,
  k,
  min = 0,
  max = 2,
  def = 1,
  unit = "%",
  factor = 100,
  step = 0.01,
}) {
  const c = find(),
    v = c[k] ?? def;
  return (
    <label className="slider" onDoubleClick={() => patch({ [k]: def })}>
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        style={{ "--fill": ((v - min) / (max - min)) * 100 + "%" }}
        onChange={(e) => patch({ [k]: +e.target.value }, k)}
      />
      <span>
        {+(v * factor).toFixed(2)}
        {unit}
      </span>
    </label>
  );
}
export function Format() {
  const p = S.p,
    r = ratio(p),
    short = Math.min(p.width, p.height);
  return (
    <>
      <h4>Aspect ratio</h4>
      <div className="ratios">
        {[
          ["16:9", 16, 9],
          ["9:16", 9, 16],
          ["1:1", 1, 1],
          ["4:5", 4, 5],
        ].map(([name, a, b]) => (
          <button
            key={name}
            className={name === r ? "chosen" : ""}
            onClick={() =>
              edit((p) => {
                const unit = short / Math.min(a, b);
                p.width = Math.round((unit * a) / 2) * 2;
                p.height = Math.round((unit * b) / 2) * 2;
              })
            }
          >
            <i
              style={{
                width: (23 * a) / Math.max(a, b),
                height: (23 * b) / Math.max(a, b),
              }}
            />
            {name}
          </button>
        ))}
      </div>
      <h4>Resolution</h4>
      <select
        value={short}
        onChange={(e) =>
          edit((p) => {
            p.width = Math.round((p.width * +e.target.value) / short / 2) * 2;
            p.height = Math.round((p.height * +e.target.value) / short / 2) * 2;
          })
        }
      >
        {[
          720,
          1080,
          1440,
          2160,
          ...([720, 1080, 1440, 2160].includes(short) ? [] : [short]),
        ].map((x) => (
          <option key={x} value={x}>
            {Math.round((p.width * x) / short / 2) * 2} ×{" "}
            {Math.round((p.height * x) / short / 2) * 2}{" "}
            {x === 1080 ? "  (Full HD)" : x === 2160 ? " (4K)" : ""}
          </option>
        ))}
      </select>
      <h4>Frame rate</h4>
      <select
        value={p.fps}
        onChange={(e) => edit((p) => (p.fps = +e.target.value))}
      >
        {[...new Set([23.976, 24, 25, 29.97, 30, 50, 59.94, 60, p.fps])].map(
          (x) => (
            <option key={x} value={x}>
              {x} fps
            </option>
          ),
        )}
      </select>
    </>
  );
}
export function Inspector() {
  const c = find(),
    k = c && track(c),
    m = c && media(c.mediaId),
    p = S.p,
    len = c && lengthOf(c);
  const title = k === "titles",
    video = k === "clips",
    overlay = k === "overlays";
  function timing(values) {
    edit((p) => {
      const b = find(p);
      p[k] = p[k].filter((x) => x !== b);
      Object.assign(b, values);
      if (title && !values.end) b.end = b.start + len;
      insert(p, b, k);
    });
    seek(find().start);
  }
  return (
    <section className="panel inspector">
      <div className="panelHead row">
        <Settings2 />
        <b>
          {!c
            ? "Project settings"
            : title
              ? "Text"
              : overlay
                ? "Overlay"
                : video
                  ? m?.type === "image"
                    ? "Image"
                    : "Video"
                  : "Audio"}
        </b>
        <span className="grow" />
        {c && (
          <button title="Project settings" onClick={() => set({ sel: null })}>
            <SlidersHorizontal />
          </button>
        )}
      </div>
      <div className="content" key={c?.id || "project"}>
        {!c ? (
          <>
            <Format />
            <div className="summary">
              <div>
                <Clock3 />
                Duration<span>{stamp(duration(p))}</span>
              </div>
              <div>
                <Layers />
                Timeline items
                <span>
                  {p.clips.length +
                    p.audio.length +
                    p.titles.length +
                    (p.overlays?.length || 0)}
                </span>
              </div>
            </div>
          </>
        ) : (
          <>
            {title ? (
              <>
                <textarea
                  value={c.text}
                  onChange={(e) => patch({ text: e.target.value }, "text")}
                  rows="2"
                />
                <div className="row">
                  <select
                    value={c.font || "Arial"}
                    onChange={(e) => patch({ font: e.target.value })}
                  >
                    {[
                      "Arial",
                      "Georgia",
                      "Courier New",
                      "Verdana",
                      "Impact",
                      "Times New Roman",
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <input
                    type="color"
                    value={c.color}
                    onChange={(e) => patch({ color: e.target.value }, "color")}
                  />
                </div>
                <div className="row options">
                  {[
                    ["Bold", "bold"],
                    ["Outline", "stroke"],
                    ["Box", "box"],
                  ].map(([name, key]) => (
                    <button
                      key={key}
                      className={
                        (key === "bold" ? c.bold !== false : c[key])
                          ? "chosen"
                          : ""
                      }
                      onClick={() =>
                        patch({
                          [key]:
                            key === "bold"
                              ? c.bold === false
                              : key === "box"
                                ? c.box
                                  ? null
                                  : "#17171a"
                                : !c[key],
                        })
                      }
                    >
                      {name}
                    </button>
                  ))}
                  {c.box && (
                    <input
                      type="color"
                      value={c.box}
                      onChange={(e) => patch({ box: e.target.value }, "box")}
                    />
                  )}
                </div>
                <Slider
                  label="Size"
                  k="size"
                  min={0.01}
                  max={0.5}
                  def={0.1}
                  step={0.001}
                />
                <Slider label="X position" k="x" max={1} def={0.5} />
                <Slider label="Y position" k="y" max={1} def={0.5} />
              </>
            ) : (
              <div className="filename">{m?.name}</div>
            )}
            <div className="row fields">
              <NumberField
                label="Start (s)"
                value={c.start}
                onChange={(start) => timing({ start })}
              />
              <NumberField
                label="Duration (s)"
                value={len}
                min={1 / p.fps}
                max={m?.duration ? (m.duration - c.in) / (c.speed ?? 1) : 1e6}
                onChange={(x) =>
                  timing(
                    title
                      ? { end: c.start + x }
                      : { out: c.in + x * (c.speed ?? 1) },
                  )
                }
              />
            </div>
            {overlay && (
              <>
                <h4>Picture in picture</h4>
                <Slider k="scale" label="Scale" min={0.05} max={2} def={0.4} />
                <Slider k="opacity" label="Opacity" max={1} />
                <Slider k="x" label="X position" max={1} def={0.5} />
                <Slider k="y" label="Y position" max={1} def={0.5} />
              </>
            )}
            {m?.duration && (
              <div className="row fields">
                <NumberField
                  label="Source in"
                  value={c.in}
                  max={c.out - 1 / p.fps}
                  onChange={(v) => timing({ in: v })}
                />
                <NumberField
                  label="Source out"
                  value={c.out}
                  min={c.in + 1 / p.fps}
                  max={m.duration}
                  onChange={(out) => timing({ out })}
                />
              </div>
            )}
            {m?.duration && (
              <label className="row speed">
                Speed
                <select
                  value={c.speed ?? 1}
                  onChange={(e) => timing({ speed: +e.target.value })}
                >
                  {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((x) => (
                    <option key={x} value={x}>
                      {x}×
                    </option>
                  ))}
                </select>
              </label>
            )}
            {m?.hasAudio && (
              <>
                <h4 className="row">
                  Audio
                  <span className="grow" />
                  <button
                    title="Toggle mute"
                    onClick={() =>
                      patch({
                        volume: c.volume ? 0 : c.beforeMute || 1,
                        beforeMute: c.volume,
                      })
                    }
                  >
                    {c.volume ? <Volume2 /> : <VolumeX />}
                  </button>
                </h4>
                <Slider k="volume" label="Volume" />
                {video && (
                  <button
                    className="subtle wide"
                    onClick={() =>
                      edit((p) => {
                        p.audio.push({ ...c, id: uid() });
                        find(p).volume = 0;
                      })
                    }
                  >
                    <AudioLines />
                    Detach audio
                  </button>
                )}
              </>
            )}
            {!title && (
              <>
                <h4>Fades</h4>
                {["fadeIn", "fadeOut"].map((key, i) => (
                  <Slider
                    key={key}
                    k={key}
                    label={i ? "Fade out" : "Fade in"}
                    max={Math.min(len, 30)}
                    def={0}
                    factor={1}
                    unit="s"
                  />
                ))}
              </>
            )}
            {video && (
              <>
                <button
                  className="subtle wide"
                  title="Fade this clip out and the next clip in"
                  disabled={
                    !p.clips.some((x) => Math.abs(x.start - endOf(c)) < 0.0001)
                  }
                  onClick={() =>
                    edit((p) => {
                      const next = p.clips.find(
                        (x) => Math.abs(x.start - endOf(c)) < 0.0001,
                      );
                      if (next)
                        find(p).fadeOut = next.fadeIn = Math.min(
                          0.5,
                          len / 2,
                          lengthOf(next) / 2,
                        );
                    })
                  }
                >
                  Dip to black at next cut
                </button>
                <h4 className="row">
                  Transform
                  <span className="grow" />
                  <button
                    title="Mirror"
                    className={c.flip ? "lit" : ""}
                    onClick={() => patch({ flip: !c.flip })}
                  >
                    <FlipHorizontal />
                  </button>
                  <button
                    title="Reset transform"
                    onClick={() =>
                      patch({ zoom: 1, panX: 0.5, panY: 0.5, flip: false })
                    }
                  >
                    <RotateCcw />
                  </button>
                </h4>
                <Slider k="zoom" label="Scale" min={1} max={4} />
                <Slider k="panX" label="Pan X" def={0.5} max={1} />
                <Slider k="panY" label="Pan Y" def={0.5} max={1} />
                <h4 className="row">
                  Color
                  <span className="grow" />
                  <button
                    title="Reset color"
                    onClick={() =>
                      patch({ brightness: 1, contrast: 1, saturation: 1 })
                    }
                  >
                    <RotateCcw />
                  </button>
                </h4>
                <div className="options row">
                  {[
                    ["Mono", 1, 1, 0],
                    ["Vivid", 1.02, 1.15, 1.4],
                    ["Soft", 1.1, 0.85, 0.8],
                  ].map(([name, brightness, contrast, saturation]) => (
                    <button
                      key={name}
                      onClick={() =>
                        patch({ brightness, contrast, saturation })
                      }
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <Slider k="brightness" label="Brightness" />
                <Slider k="contrast" label="Contrast" />
                <Slider k="saturation" label="Saturation" />
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
