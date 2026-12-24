import React, { useState, useRef } from "react";
import { Plus, Music2, Upload, Download, Scissors, Play } from "lucide-react";
import { S, set, edit, toast, uid, add, seek, stamp, clamp } from "./state";
import { endOf } from "./shared.mjs";
function parseTime(s) {
  const [h, m, t] = s.replace(",", ".").split(":").map(Number);
  return h * 3600 + m * 60 + t;
}
function timecode(x) {
  const t = Math.round(x * 1000),
    pad = (x) => String(Math.floor(x)).padStart(2, "0");
  return (
    pad(t / 3600000) +
    ":" +
    pad((t / 60000) % 60) +
    ":" +
    pad((t / 1000) % 60) +
    "," +
    String(t % 1000).padStart(3, "0")
  );
}
export function Captions() {
  const input = useRef();
  async function read(file) {
    if (!file) return;
    const lines = (await file.text())
        .replace(/\r/g, "")
        .trim()
        .split(/\n\s*\n/),
      titles = [];
    for (const line of lines) {
      const match = line.match(
        /(\d+:\d+:\d+[.,]\d+)\s+-->\s+(\d+:\d+:\d+[.,]\d+)[^\n]*\n([\s\S]+)/,
      );
      if (!match) continue;
      const start = parseTime(match[1]),
        end = parseTime(match[2]),
        text = match[3].replace(/<[^>]*>/g, "").trim();
      if (end > start && text)
        titles.push({
          id: uid(),
          start,
          end,
          text,
          x: 0.5,
          y: 0.865,
          color: "#ffffff",
          size: 0.05,
          box: "#111111",
          bold: false,
          caption: true,
        });
    }
    if (!titles.length) return toast("No timed subtitles found in this file");
    edit((p) => p.titles.push(...titles));
    set({ sel: titles[0].id });
    seek(titles[0].start);
  }
  function download() {
    const lines = [...S.p.titles]
      .sort((a, b) => a.start - b.start)
      .map((t, i) =>
        [i + 1, timecode(t.start) + " --> " + timecode(t.end), t.text].join(
          "\n",
        ),
      );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([lines.join("\n\n") + "\n"], { type: "text/plain" }),
    );
    a.download = S.p.name + ".srt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <h4>Subtitles</h4>
      <input
        ref={input}
        type="file"
        hidden
        accept=".srt,.vtt"
        onChange={(e) => {
          read(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <div className="row">
        <button className="subtle grow" onClick={() => input.current.click()}>
          <Upload />
          Import SRT / VTT
        </button>
        <button
          title="Download all titles as SRT"
          disabled={!S.p.titles.length}
          onClick={download}
        >
          <Download />
          SRT
        </button>
      </div>
    </>
  );
}
export function Source({ m }) {
  const ref = useRef(),
    [a, inPoint] = useState(0),
    [b, outPoint] = useState(m.duration),
    [t, time] = useState(0);
  const url = "/api/media/" + m.id + "/",
    Tag = m.type === "audio" ? "audio" : m.type === "image" ? "img" : "video";
  function place(audio, overlay = false) {
    add(m, undefined, audio, m.duration ? { in: a, out: b } : {}, overlay);
    set({ modal: null });
  }
  return (
    <div className="source">
      <p>{m.name}</p>
      <Tag
        ref={ref}
        controls={!!m.duration}
        src={url + "file"}
        onError={(e) => {
          if (!e.target.src.endsWith("proxy")) e.target.src = url + "proxy";
        }}
        onTimeUpdate={(e) => time(e.target.currentTime)}
      />
      {m.duration && (
        <>
          <div className="row">
            <button
              className="subtle"
              onClick={() => inPoint(clamp(t, 0, b - 1 / S.p.fps))}
            >
              Set in
            </button>
            <span className="grow" />
            <span className="clock">
              {stamp(a)} – {stamp(b)}
            </span>
            <span className="grow" />
            <button
              className="subtle"
              onClick={() => outPoint(clamp(t, a + 1 / S.p.fps, m.duration))}
            >
              Set out
            </button>
          </div>
          <div className="row">
            <button
              onClick={() => {
                inPoint(0);
                outPoint(m.duration);
              }}
            >
              Reset
            </button>
            <span className="grow" />
            {(b - a).toFixed(2)} s
          </div>
        </>
      )}
      {m.type !== "audio" && (
        <button className="subtle wide" onClick={() => place(false, true)}>
          <Plus />
          Overlay at playhead
        </button>
      )}
      <div className="row">
        {m.type === "video" && m.hasAudio && (
          <button onClick={() => place(true)}>
            <Music2 />
            Audio only
          </button>
        )}
        <button className="primary grow" onClick={() => place(false)}>
          <Plus />
          Add to timeline
        </button>
      </div>
    </div>
  );
}
