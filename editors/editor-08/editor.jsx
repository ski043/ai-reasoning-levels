import { Source } from "./Extras";
import React, { useEffect, useReducer, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import {
  ArrowUpFromLine,
  ChevronDown,
  CloudCheck,
  Cloud,
  Undo2,
  Redo2,
  Keyboard,
  FolderOpen,
  FilePlus2,
  Copy,
  X,
  Check,
  Plus,
  Trash2,
  Download,
  Settings2,
  LoaderCircle,
  Film,
  ChevronRight,
  Pencil,
  History,
  Folder,
  Menu,
} from "lucide-react";
import {
  S,
  set,
  subscribe,
  api,
  start,
  save,
  create,
  open,
  project,
  edit,
  undo,
  find,
  del,
  split,
  duplicate,
  addTitle,
  seek,
  play,
  stamp,
  upload,
  toast,
  frame,
} from "./state";
import { duration, items } from "./shared.mjs";
import { Library, Inspector, Format } from "./Panels";
import { Player } from "./Player";
import { Timeline, zoom, mark } from "./Timeline";
window.addEventListener("unhandledrejection", (e) => toast(e.reason.message));
async function projects() {
  set({ projects: (await api("projects")).projects, modal: "projects" });
}
async function exportVideo() {
  await save();
  const job = await api("projects/" + S.p.id + "/exports", "POST");
  set({ jobs: [job, ...S.jobs] });
}
const active = (j) => ["queued", "running"].includes(j.status);
setInterval(async () => {
  if (!S.jobs.some(active)) return;
  const jobs = await Promise.all(
    S.jobs.filter(active).map((j) => api("exports/" + j.id)),
  );
  set({ jobs: S.jobs.map((j) => jobs.find((x) => j.id === x.id) || j) });
}, 750);
function shortcuts(e) {
  if (!S.p) return;
  const k = e.key.toLowerCase(),
    mod = e.metaKey || e.ctrlKey;
  if (k === "escape") {
    set({ modal: null, sel: null, playing: false });
    document.activeElement.blur();
    return;
  }
  if (
    e.target.isContentEditable ||
    (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) &&
      e.target.type !== "range") ||
    S.modal
  )
    return;
  const step = (e.shiftKey ? 10 : 1) / S.p.fps;
  const map = mod
    ? {
        z: () => undo(e.shiftKey),
        y: () => undo(true),
        s: save,
        d: () => duplicate(),
        e: () => set({ modal: "export" }),
        b: split,
      }
    : {
        " ": play,
        k: () => set({ playing: false }),
        s: split,
        b: split,
        t: () => addTitle(),
        m: mark,
        n: () => set({ snap: !S.snap }),
        delete: () => del(e.shiftKey),
        backspace: () => del(e.shiftKey),
        home: () => seek(0),
        end: () => seek(duration(S.p)),
        arrowleft: () => seek(frame(S.time - step)),
        arrowright: () => seek(frame(S.time + step)),
        f: () =>
          zoom(
            (document.querySelector(".scroll").clientWidth - 65) /
              (duration(S.p) || 16),
            true,
          ),
        "+": () => zoom(S.zoom * 1.4),
        "=": () => zoom(S.zoom * 1.4),
        "-": () => zoom(S.zoom / 1.4),
        "?": () => set({ modal: "keys" }),
        v: () => set({ sel: null }),
      };
  if (Object.hasOwn(map, k)) {
    e.preventDefault();
    map[k]();
  }
}
window.addEventListener("keydown", shortcuts);
function Dialog() {
  const p = S.p,
    modal = S.modal,
    close = () => set({ modal: null });
  if (!modal) return null;
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="dialog">
        <div className="row">
          <h2>
            {
              {
                source: "Source viewer",
                keys: "Keyboard shortcuts",
                projects: "Projects",
                export: "Export video",
                format: "Project settings",
              }[modal]
            }
          </h2>
          <span className="grow" />
          <button onClick={close}>
            <X />
          </button>
        </div>
        {modal === "source" && <Source m={S.source} />}
        {modal === "keys" &&
          [
            ["Play / pause", "Space"],
            ["Step one frame", "←  →"],
            ["Step ten frames", "Shift + ←  →"],
            ["Start / end", "Home / End"],
            ["Split", "S"],
            ["Duplicate", "⌘ / Ctrl + D"],
            ["Delete / ripple delete", "⌫ / Shift + ⌫"],
            ["Add title", "T"],
            ["Toggle marker", "M"],
            ["Toggle snapping", "N"],
            ["Fit timeline", "F"],
            ["Zoom", "− / +"],
            ["Undo / redo", "⌘ / Ctrl + Z / Shift + Z"],
            ["Export", "⌘ / Ctrl + E"],
          ].map(([name, key]) => (
            <div className="row key" key={name}>
              {name}
              <span className="grow" />
              <kbd>{key}</kbd>
            </div>
          ))}
        {modal === "projects" && (
          <>
            <div className="row">
              <button className="primary" onClick={() => create()}>
                <Plus />
                New project
              </button>
              <button
                className="subtle"
                onClick={() => create({ ...p, name: p.name + " copy" })}
              >
                <Copy />
                Save a copy
              </button>
            </div>
            <h4>All projects</h4>
            {[...S.projects].reverse().map((v) => (
              <div key={v.id} className="row project">
                <button onClick={() => (v.id === p.id ? close() : open(v.id))}>
                  <Film />
                  <span>{v.name}</span>
                  {v.id === p.id && <Check />}
                </button>
                <span className="grow" />
                <small>{stamp(duration(v), false)}</small>
                <button
                  title="Delete project"
                  onClick={async () => {
                    if (confirm("Delete " + v.name + "?")) {
                      await save();
                      await api("projects/" + v.id, "DELETE");
                      if (p.id === v.id) location.href = "/";
                      else projects();
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </>
        )}
        {modal === "format" && (
          <>
            <Format />
            <button className="primary wide" onClick={close}>
              Done
            </button>
          </>
        )}
        {modal === "export" && (
          <>
            <div className="exportInfo">
              <b>{p.name}</b>
              <p>
                {p.width} × {p.height} · {p.fps} fps · {stamp(duration(p))}
              </p>
              <span>
                MP4 &nbsp; / &nbsp; H.264 video &nbsp; / &nbsp; AAC stereo
              </span>
            </div>
            <button
              className="primary wide"
              disabled={!duration(p)}
              onClick={exportVideo}
            >
              <ArrowUpFromLine />
              Export MP4
            </button>
            {!duration(p) && <p>Add a clip or text to start exporting.</p>}
            {S.jobs.length > 0 && <h4>Exports</h4>}
            {S.jobs.map((j, i) => (
              <div className="job" key={j.id}>
                <div className="row">
                  Export {S.jobs.length - i}
                  <span className="grow" />
                  {j.status === "done" ? (
                    <a
                      className="import"
                      href={"/api/exports/" + j.id + "/file"}
                      download
                    >
                      <Download />
                      Download MP4
                    </a>
                  ) : active(j) ? (
                    <>
                      {Math.round(100 * j.progress)}% · {j.status}
                      <button
                        onClick={async () => {
                          await api("exports/" + j.id, "DELETE");
                        }}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    j.status
                  )}
                </div>
                {active(j) && <progress value={j.progress} max="1" />}
                {j.error && <p>{j.error}</p>}
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
function App() {
  const [, rerender] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    subscribe(rerender);
    start().catch((e) => set({ error: e.message }));
  }, []);
  const p = S.p;
  if (!p)
    return <div className="starting">{S.error || "Opening Reelroom…"}</div>;
  const running = S.jobs.find(active);
  return (
    <main
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files") && !S.over)
          set({ over: true });
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) set({ over: false });
      }}
      onDrop={(e) => {
        e.preventDefault();
        set({ over: false });
        if (e.dataTransfer.files.length) upload([...e.dataTransfer.files]);
      }}
    >
      <input
        type="file"
        hidden
        multiple
        accept="audio/*,video/*,image/*"
        id="files"
        onChange={(e) => {
          upload([...e.target.files]);
          e.target.value = "";
        }}
      />
      <header className="row">
        <button className="brand" onClick={projects}>
          <img src="/mark.svg" />
          Reelroom
        </button>
        <span className="divider" />
        <button title="Projects" onClick={projects}>
          <FolderOpen />
          <ChevronDown size={13} />
        </button>
        <input
          className="name"
          aria-label="Project name"
          title="Rename project"
          style={{ width: Math.min(260, Math.max(65, p.name.length * 8 + 20)) }}
          value={p.name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const name = e.target.value;
            edit((p) => (p.name = name), "name");
          }}
          onBlur={() => {
            if (!p.name.trim()) edit((p) => (p.name = "Untitled project"));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.target.blur();
          }}
        />
        <button
          className={"saved " + (S.conflict ? "lit" : "")}
          onClick={() =>
            S.conflict ? create({ ...p, name: p.name + " copy" }) : save()
          }
        >
          {S.saved === "Saved" ? <CloudCheck /> : <Cloud />}
          {S.saved}
        </button>
        <span className="grow" />
        <button
          title="Undo (⌘Z)"
          disabled={!S.past.length}
          onClick={() => undo()}
        >
          <Undo2 />
        </button>
        <button
          title="Redo (⌘⇧Z)"
          disabled={!S.future.length}
          onClick={() => undo(true)}
        >
          <Redo2 />
        </button>
        <span className="divider" />
        <button
          title="Keyboard shortcuts (?)"
          onClick={() => set({ modal: "keys" })}
        >
          <Keyboard size={19} />
        </button>
        <button className="primary" onClick={() => set({ modal: "export" })}>
          <ArrowUpFromLine />
          {running ? Math.round(running.progress * 100) + "%" : "Export"}
        </button>
      </header>
      <div className="workspace">
        <Library />
        <Player />
        <Inspector />
      </div>
      <div
        className="resizer"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            document
              .querySelector("main")
              .style.setProperty(
                "--timeline",
                Math.min(
                  innerHeight - 390,
                  Math.max(185, innerHeight - e.clientY),
                ) + "px",
              );
        }}
      />
      <Timeline />
      <Dialog />
      {S.over && <div className="drop">Drop to import media</div>}
      {S.message && <div className="toast">{S.message}</div>}
    </main>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
