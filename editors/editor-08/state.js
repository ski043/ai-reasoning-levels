import { duration, items, endOf, lengthOf } from "./shared.mjs";
export const uid = () =>
  crypto.randomUUID?.() || Math.random().toString(36).slice(2);
export const S = {
  lib: [],
  past: [],
  future: [],
  time: 0,
  playing: false,
  zoom: 60,
  tab: "Media",
  saved: "Saved",
  jobs: [],
  mute: false,
  snap: true,
  loop: false,
};
let refresh = () => {},
  timer,
  toastTimer,
  saving,
  dirty = false,
  lastKey,
  lastAt = 0;
export function subscribe(fn) {
  refresh = fn;
}
export function set(changes) {
  Object.assign(S, changes);
  refresh();
}
export function toast(message) {
  set({ message });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => set({ message: "" }), 4000);
}
export async function api(url, method = "GET", body) {
  const raw = body instanceof Blob;
  const res = await fetch("/api/" + url, {
    method,
    headers: raw ? {} : { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });
  if (res.status === 204) return;
  const data = await res.json();
  if (!res.ok) throw Object.assign(Error(data.error), { status: res.status });
  return data;
}
export const project = () => ({
  name: "Untitled project",
  width: 1920,
  height: 1080,
  fps: 30,
  clips: [],
  audio: [],
  titles: [],
});
export async function start() {
  const id = new URLSearchParams(location.search).get("project");
  const [{ media }, { projects }, { exports }] = await Promise.all([
    api("media"),
    api("projects"),
    api("exports"),
  ]);
  let p =
    projects.find((p) => p.id === (id || localStorage.lastProject)) ||
    projects.at(-1) ||
    (await api("projects", "POST", project()));
  if (id && id !== p.id) toast("Project not found. Opened the latest project.");
  localStorage.lastProject = p.id;
  history.replaceState(null, "", "/?project=" + p.id);
  const draft = JSON.parse(localStorage.getItem("draft:" + p.id) || "null");
  S.version = p.version;
  set({
    p,
    lib: media,
    jobs: exports.filter((j) => j.projectId === p.id).reverse(),
  });
  if (draft && draft.version === p.version) {
    S.p = draft;
    queue();
  } else if (
    draft &&
    JSON.stringify({ ...draft, version: p.version }) !== JSON.stringify(p)
  ) {
    set({
      p: { ...draft, name: draft.name + " (recovered)" },
      conflict: true,
      saved: "Recovered draft",
    });
  }
}
function queue() {
  dirty = true;
  S.saved = "Saving…";
  localStorage.setItem(
    "draft:" + S.p.id,
    JSON.stringify({ ...S.p, version: S.version }),
  );
  clearTimeout(timer);
  timer = setTimeout(() => save().catch((e) => toast(e.message)), 380);
  refresh();
}
export async function save() {
  clearTimeout(timer);
  if (S.conflict) throw Error("Save a copy to keep your edits");
  if (saving) {
    await saving;
    return save();
  }
  if (!dirty) return;
  if (!S.p.name.trim() && document.activeElement?.classList.contains("name"))
    return;
  if (!S.p.name.trim()) S.p = { ...S.p, name: "Untitled project" };
  const p = S.p;
  dirty = false;
  saving = api("projects/" + p.id, "PUT", { ...p, version: S.version })
    .then((v) => {
      S.version = v.version;
      if (!dirty) {
        localStorage.removeItem("draft:" + p.id);
        set({ saved: "Saved" });
      } else
        localStorage.setItem(
          "draft:" + p.id,
          JSON.stringify({ ...S.p, version: v.version }),
        );
    })
    .catch((e) => {
      dirty = true;
      set({
        saved: e.status === 409 ? "Save a copy" : "Retry save",
        conflict: e.status === 409,
      });
      throw e;
    })
    .finally(() => (saving = null));
  await saving;
  if (dirty) return save();
}
export async function open(id) {
  await save();
  location.href = "/?project=" + id;
}
export async function create(p = project()) {
  if (!S.conflict) await save();
  const v = await api("projects", "POST", p);
  if (S.conflict) localStorage.removeItem("draft:" + S.p.id);
  location.href = "/?project=" + v.id;
}
export function edit(fn, key) {
  const p = structuredClone(S.p);
  fn(p);
  if (JSON.stringify(p) === JSON.stringify(S.p)) return;
  if (!key || lastKey !== key || Date.now() - lastAt > 600) {
    S.past.push(S.p);
    if (S.past.length > 150) S.past.shift();
  }
  lastKey = key;
  lastAt = Date.now();
  S.future = [];
  S.p = p;
  queue();
}
export function undo(redo = false) {
  const [from, to] = redo ? [S.future, S.past] : [S.past, S.future];
  if (!from.length) return;
  to.push(S.p);
  S.p = from.pop();
  lastKey = null;
  S.playing = false;
  queue();
}
export const find = (p = S.p, id = S.sel) => items(p).find((c) => c.id === id);
export const media = (id) => S.lib.find((m) => m.id === id);
export const track = (c, p = S.p) =>
  p.titles.includes(c)
    ? "titles"
    : p.audio.includes(c)
      ? "audio"
      : p.overlays?.includes(c)
        ? "overlays"
        : "clips";
export const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
export const frame = (x) => Math.round(x * S.p.fps) / S.p.fps;
export function seek(x) {
  set({ time: Math.max(0, x), playing: false });
}
export function play() {
  if (!S.playing && S.time >= duration(S.p)) S.time = 0;
  set({ playing: !S.playing && duration(S.p) > 0 });
}
export function stamp(t, full = true) {
  const f = S.p.fps,
    n = Math.floor(t + 1e-7),
    pad = (x) => String(x).padStart(2, "0");
  return [
    ...(full || n >= 3600 ? [Math.floor(n / 3600)] : []),
    Math.floor(n / 60) % 60,
    n % 60,
    ...(full ? [Math.floor((t - n) * f + 0.00001)] : []),
  ]
    .map(pad)
    .join(":");
}
export function insert(p, c, k) {
  if (k === "clips") {
    const arr = p.clips.sort((a, b) => a.start - b.start);
    const under = arr.find((x) => x.start < c.start && endOf(x) > c.start);
    if (under)
      c.start =
        c.start - under.start > lengthOf(under) / 2
          ? endOf(under)
          : under.start;
    let cursor = endOf(c);
    for (const x of arr)
      if (x.start >= c.start) {
        if (x.start >= cursor) break;
        x.start = cursor;
        cursor = endOf(x);
      }
  }
  p[k] ??= [];
  p[k].push(c);
  p[k].sort((a, b) => a.start - b.start);
}
export function add(m, at, audio = false, trim = {}, overlay = false) {
  const k =
    audio || m.type === "audio" ? "audio" : overlay ? "overlays" : "clips";
  const c = {
    id: uid(),
    mediaId: m.id,
    start:
      at ?? (k === "clips" ? Math.max(0, ...S.p.clips.map(endOf)) : S.time),
    in: 0,
    out: m.duration ?? 5,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    ...(overlay ? { x: 0.75, y: 0.75, scale: 0.4, opacity: 1 } : {}),
    ...trim,
  };
  S.sel = c.id;
  edit((p) => insert(p, c, k));
  seek(c.start);
}
export function addTitle(style = {}) {
  const c = {
    id: uid(),
    text: "Your title",
    start: S.time,
    end: S.time + 3,
    x: 0.5,
    y: 0.5,
    size: 0.105,
    color: "#ffffff",
    ...style,
  };
  S.sel = c.id;
  S.playing = false;
  edit((p) => p.titles.push(c));
  requestAnimationFrame(() => document.querySelector("textarea")?.select());
}
export function patch(values, key) {
  const c = find();
  if (!c) return;
  edit((p) => Object.assign(find(p), values), key && c.id + key);
}
export function del(ripple = false) {
  const c = find();
  if (!c) return;
  const k = track(c);
  edit((p) => {
    p[k] = p[k].filter((x) => x.id !== c.id);
    if (ripple)
      for (const x of items(p)) if (x.start >= endOf(c)) x.start -= lengthOf(c);
  });
  S.sel = null;
  set({ playing: false });
}
export function split() {
  const c =
    find() || S.p.clips.find((c) => c.start < S.time && endOf(c) > S.time);
  if (!c || S.time <= c.start + 0.00001 || S.time >= endOf(c) - 0.00001)
    return toast("Position the playhead inside a clip");
  const k = track(c),
    b = { ...c, id: uid(), start: S.time };
  edit((p) => {
    const a = find(p, c.id);
    if (k === "titles") a.end = S.time;
    else {
      const cut = a.in + (S.time - a.start) * (a.speed ?? 1);
      a.out = cut;
      if (media(c.mediaId).type === "image") b.out -= cut;
      else b.in = cut;
      a.fadeOut = b.fadeIn = 0;
    }
    p[k].push(b);
    p[k].sort((a, b) => a.start - b.start);
  });
  set({ sel: b.id, playing: false });
}
export function duplicate(c = find(), at) {
  if (!c) return;
  const k = track(c),
    start = at ?? endOf(c),
    b = { ...c, id: uid(), start };
  if (c.end != null) b.end = start + lengthOf(c);
  S.sel = b.id;
  edit((p) => insert(p, b, k));
  seek(b.start);
}
export async function upload(files, at) {
  let n = 0;
  for (const f of files) {
    set({ uploading: "Importing " + ++n + " of " + files.length });
    try {
      const m = await api(
        "media?name=" + encodeURIComponent(f.name),
        "POST",
        f,
      );
      set({ lib: [...S.lib, m], tab: "Media" });
      if (at != null) {
        add(m, at);
        at = endOf(find());
      }
    } catch (e) {
      toast(f.name + " · " + e.message);
    }
  }
  set({ uploading: null });
}
