import {
  FolderOpen,
  Keyboard,
  History,
  Upload,
  Monitor,
  ChevronDown,
  Maximize,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Repeat,
  Volume2,
  VolumeX,
  Film,
  Type,
  Music,
  Layers,
  Plus,
  Search,
  Image,
  AudioLines,
  Video,
  Trash2,
  Undo2,
  Redo2,
  Scissors,
  Copy,
  Magnet,
  ZoomIn,
  ZoomOut,
  Scan,
  CloudCheck,
  X,
  SlidersHorizontal,
  Clock,
  Move,
  FlipHorizontal,
  Contrast,
  Download,
  Settings2,
  SquareStack,
  MousePointer2,
  RefreshCw,
  Check,
  Bookmark,
  FolderPlus,
  ArrowLeftRight,
  Paintbrush,
  PanelTop,
  Fullscreen,
  ArrowUpFromLine,
} from "lucide";
const icons = {
  FolderOpen,
  Keyboard,
  History,
  Upload,
  Monitor,
  ChevronDown,
  Maximize,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Repeat,
  Volume2,
  VolumeX,
  Film,
  Type,
  Music,
  Layers,
  Plus,
  Search,
  Image,
  AudioLines,
  Video,
  Trash2,
  Undo2,
  Redo2,
  Scissors,
  Copy,
  Magnet,
  ZoomIn,
  ZoomOut,
  Scan,
  CloudCheck,
  X,
  SlidersHorizontal,
  Clock,
  Move,
  FlipHorizontal,
  Contrast,
  Download,
  Settings2,
  SquareStack,
  MousePointer2,
  RefreshCw,
  Check,
  Bookmark,
  FolderPlus,
  ArrowLeftRight,
  Paintbrush,
  PanelTop,
  Fullscreen,
  ArrowUpFromLine,
};
const $ = (s) => document.getElementById(s),
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  icon = (k) =>
    '<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    icons[k]
      .map(
        ([tag, o]) =>
          "<" +
          tag +
          " " +
          Object.entries(o)
            .map(([k, v]) => k + '="' + v + '"')
            .join(" ") +
          "/>",
      )
      .join("") +
    "</svg>";
document.body.innerHTML = document.body.innerHTML.replace(/@(\w+)/g, (_, k) =>
  icon(k),
);
const btn = (id, k, title = "", label = "", cls = "") =>
  '<button id="' +
  id +
  '" class="' +
  cls +
  '" title="' +
  title +
  '">' +
  (k ? icon(k) : "") +
  label +
  "</button>";
const uid = () =>
    crypto.randomUUID?.() ||
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join(""),
  copy = structuredClone,
  round = (x) => Math.round(x * 1e6) / 1e6,
  clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  pad = (x) => String(x).padStart(2, "0"),
  clock = (t) => pad(Math.floor(t / 60)) + ":" + pad(Math.floor(t % 60)),
  tc = (t) => clock(t) + ":" + pad(Math.floor((t % 1) * p.fps + 0.00001));
let p,
  media = [],
  tab = "Media",
  sel = "",
  time = 0,
  scale = 45,
  snap = true,
  loop = false,
  muted = false,
  playing = false,
  origin,
  undo = [],
  redo = [],
  saving,
  dirty = false,
  timer,
  context,
  dragging = false,
  jobTimer;
const modal = $("modal"),
  screen = $("screen"),
  ctx = screen.getContext("2d"),
  scroll = $("scroll"),
  tracks = $("tracks");
const keys = ["clips", "layers", "audio", "titles"],
  items = () => keys.flatMap((k) => p[k] || []),
  end = (c) => (c.mediaId ? c.start + (c.out - c.in) / (c.speed || 1) : c.end),
  len = (c) => end(c) - c.start,
  total = () => Math.max(0, ...items().map(end)),
  selected = () => items().find((c) => c.id === sel),
  kind = (c) => keys.find((k) => p[k]?.includes(c)),
  asset = (c) => media.find((m) => m.id === c?.mediaId),
  frame = (t) => Math.round(t * p.fps) / p.fps;
const base = (name) => ({
  name,
  width: 1920,
  height: 1080,
  fps: 30,
  clips: [],
  audio: [],
  titles: [],
  layers: [],
});
function toast(msg, ms = 3600) {
  clearTimeout(timer);
  $("toast").hidden = false;
  $("toast").textContent = msg;
  timer = setTimeout(() => ($("toast").hidden = true), ms);
}
async function api(url, body, method = body ? "POST" : "GET") {
  const raw = body instanceof Blob,
    r = await fetch("/api/" + url, {
      method,
      body: raw ? body : JSON.stringify(body),
      headers: raw ? {} : { "Content-Type": "application/json" },
    });
  if (r.status === 204) return;
  const j = await r.json();
  if (!r.ok) throw Object.assign(Error(j.error), { status: r.status });
  return j;
}
window.addEventListener("unhandledrejection", (e) => {
  console.error(e.reason);
  if (modal.open) modal.close();
  toast(e.reason.message);
});
const clip = (m, start = 0) => ({
  id: uid(),
  mediaId: m.id,
  start,
  in: 0,
  out: m.duration ?? 6,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
});
const title = (text, start) => ({
  id: uid(),
  text,
  start,
  end: start + 4,
  x: 0.5,
  y: 0.5,
  size: 0.09,
  color: "#ffffff",
  shadow: true,
});
async function demo() {
  const names = [
    "Pine Lake.jpg",
    "Blue Ridge.jpg",
    "Ember Peak.jpg",
    "Afterglow.jpg",
    "Still Waters.wav",
  ];
  const assets = await Promise.all(
    names.map(async (n, i) => {
      const b = await (
        await fetch("/sample/" + i + (i === 4 ? ".wav" : ".jpg"))
      ).blob();
      return api("media?name=" + encodeURIComponent(n), b);
    }),
  );
  media.push(...assets);
  const a = base("Beyond the Pines");
  a.clips = assets.slice(0, 4).map((m, i) => clip(m, i * 6));
  a.clips[3].fadeOut = 1;
  a.audio = [{ ...clip(assets[4]), volume: 0.65, fadeOut: 1 }];
  a.titles = [
    { ...title("BEYOND THE PINES", 0), size: 0.096, y: 0.52, end: 5 },
    { ...title("F I N", 20), end: 23 },
  ];
  return a;
}
async function open() {
  $("saved").textContent = "Loading…";
  const id = new URLSearchParams(location.search).get("project");
  media = (await api("media")).media;
  if (id) p = await api("projects/" + encodeURIComponent(id));
  else {
    const list = (await api("projects")).projects;
    p =
      list.find((x) => x.id === localStorage.last) ||
      list.at(-1) ||
      (await api(
        "projects",
        media.length ? base("Untitled project") : await demo(),
      ));
  }
  route();
  const cache = localStorage.getItem("draft-" + p.id);
  if (cache) {
    const draft = JSON.parse(cache);
    if (draft.version === p.version) {
      p = draft;
      dirty = true;
    } else if (
      JSON.stringify({ ...draft, version: p.version }) !== JSON.stringify(p)
    ) {
      p = await api("projects", {
        ...draft,
        name: draft.name + " (recovered)",
      });
      route();
    }
    localStorage.removeItem("draft-" + draft.id);
  }
  status();
  fit();
  render();
  if (dirty) flush();
}
function route() {
  history.replaceState({}, "", "/?project=" + encodeURIComponent(p.id));
  localStorage.last = p.id;
}
function status() {
  $("saved").innerHTML = dirty ? "Saving…" : icon("CloudCheck") + " Saved";
}
function changed() {
  dirty = true;
  localStorage.setItem("draft-" + p.id, JSON.stringify(p));
  status();
  flush();
}
async function flush() {
  if (saving) return saving;
  saving = (async () => {
    while (dirty) {
      dirty = false;
      const current = copy(p);
      try {
        const result = await api("projects/" + p.id, current, "PUT");
        p.version = result.version;
      } catch (e) {
        if (e.status === 409) {
          const old = p.id;
          const fork = await api("projects", {
            ...p,
            name: p.name + " (conflict copy)",
          });
          p = { ...p, id: fork.id, version: fork.version, name: fork.name };
          localStorage.removeItem("draft-" + old);
          route();
          toast(
            "Another window changed this project. Your edits are in a separate copy.",
          );
          render();
        } else {
          dirty = true;
          $("saved").textContent = "Save failed · retrying";
          toast(e.message);
          setTimeout(() => flush(), 4000);
          break;
        }
      }
      if (dirty) localStorage.setItem("draft-" + p.id, JSON.stringify(p));
      else localStorage.removeItem("draft-" + p.id);
      status();
    }
  })().finally(() => (saving = null));
  return saving;
}
function commit(before, refresh = true) {
  if (JSON.stringify(before) === JSON.stringify(p)) return;
  undo.push(before);
  if (undo.length > 100) undo.shift();
  redo = [];
  changed();
  if (refresh) render();
  else {
    timeline();
    draw();
    toolbar();
  }
}
function edit(fn) {
  const before = copy(p);
  fn();
  commit(before);
}
function travel(from, to) {
  if (!from.length) return;
  pause();
  to.push(p);
  p = { ...from.pop(), version: p.version, id: p.id };
  changed();
  render();
}
const elements = new Map(),
  waves = new Map(),
  strips = new Map(),
  urls = (m) => "/api/media/" + m.id + "/";
function prepare(c) {
  const m = asset(c);
  if (!m) return;
  if (elements.has(c.id) && elements.get(c.id).mid === m.id)
    return elements.get(c.id);
  const img = m.type === "image",
    el = document.createElement(img ? "img" : m.type);
  el.mid = m.id;
  el.preload = "auto";
  el.playsInline = true;
  el.onerror = () => {
    if (!el.src.endsWith("proxy")) el.src = urls(m) + "proxy";
    else toast("Could not preview " + m.name);
  };
  el.onloadedmetadata = () => sync(c, el, true);
  el.onseeked =
    el.onload =
    el.onloadeddata =
      () => {
        if (!playing) draw();
      };
  el.src = urls(m) + "file";
  elements.set(c.id, el);
  return el;
}
function sync(c, e, force = false) {
  if (!e?.play || !e.readyState) return;
  const t = c.in + clamp(time - c.start, 0, len(c)) * (c.speed || 1);
  if (force || Math.abs(e.currentTime - t) > (playing ? 0.14 : 0.012))
    try {
      e.currentTime = t;
    } catch {}
  e.playbackRate = c.speed || 1;
}
function gain(e, v) {
  if (context && e.mid && !e.node) {
    const src = context.createMediaElementSource(e);
    e.node = context.createGain();
    src.connect(e.node).connect(context.destination);
  }
  if (e.node) e.node.gain.value = v;
  else e.volume = Math.min(1, v);
}
const fade = (c, t) =>
  Math.min(1, c.fadeIn ? t / c.fadeIn : 1) *
  Math.min(1, c.fadeOut ? (len(c) - t) / c.fadeOut : 1);
let hits = [],
  raf,
  inline = null;
function draw() {
  if (!p) return;
  const w = p.width,
    h = p.height,
    t = time >= total() ? Math.max(0, total() - 0.5 / p.fps) : time;
  if (screen.width !== w || screen.height !== h) {
    screen.width = w;
    screen.height = h;
    size();
  }
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  hits = [];
  for (const c of items()) {
    const active = c.start <= t && end(c) > t;
    if (!c.mediaId) {
      if (active) {
        if (inline === c) continue;
        const [a, b] = paint(ctx, c, w, h);
        hits.push({ c, x: c.x * w - a / 2, y: c.y * h - b / 2, a, b });
      }
      continue;
    }
    let e = elements.get(c.id);
    if (!active) {
      if (e?.pause && !e.paused) e.pause();
      if (e && elements.size > 16 && (t > end(c) + 5 || c.start > t + 5)) {
        dispose(e);
        elements.delete(c.id);
      }
      if (!e && c.start > t && c.start - t < 2) prepare(c);
      continue;
    }
    e = prepare(c);
    if (!e) continue;
    const f = fade(c, t - c.start);
    if (e.play) {
      sync(c, e);
      gain(e, muted ? 0 : c.volume * f);
      if (playing && e.paused && e.readyState >= 2) e.play().catch(() => {});
    }
    if (kind(c) === "audio" || (e.play ? e.readyState < 2 : !e.naturalWidth))
      continue;
    const m = asset(c),
      s = Math.min(w / m.width, h / m.height) * (c.scale || 1),
      a = m.width * s,
      b = m.height * s,
      isLayer = kind(c) === "layers",
      x = isLayer ? c.x * w : w / 2,
      y = isLayer ? c.y * h : h / 2;
    ctx.save();
    ctx.translate(x, y);
    if (c.flip) ctx.scale(-1, 1);
    ctx.globalAlpha = isLayer ? (c.opacity ?? 1) : 1;
    if (
      c.gray ||
      f < 1 ||
      c.saturation != null ||
      c.contrast != null ||
      c.brightness != null
    )
      ctx.filter =
        "saturate(" +
        (c.gray ? 0 : (c.saturation ?? 1)) +
        ") brightness(" +
        (c.brightness ?? 1) +
        ") contrast(" +
        (c.contrast ?? 1) +
        ") brightness(" +
        f +
        ")";
    ctx.drawImage(e, -a / 2, -b / 2, a, b);
    ctx.restore();
    if (isLayer) hits.push({ c, x: x - a / 2, y: y - b / 2, a, b });
  }
  $("time").textContent = tc(time);
  $("duration").textContent = tc(total());
  if ($("needle")) $("needle").style.left = 112 + time * scale + "px";
}
function size() {
  if (!p) return;
  const stage = $("stage"),
    s = Math.min(stage.clientWidth / p.width, stage.clientHeight / p.height);
  screen.style.width = p.width * s + "px";
  screen.style.height = p.height * s + "px";
}
new ResizeObserver(size).observe($("stage"));
function pause() {
  cancelAnimationFrame(raf);
  playing = false;
  for (const e of elements.values()) e.pause?.();
  $("play").innerHTML = icon("Play");
}
function seek(t) {
  time = clamp(t, 0, total());
  origin = performance.now() - time * 1000;
  draw();
}
function tick() {
  if (!playing) return;
  time = (performance.now() - origin) / 1000;
  if (time >= total()) {
    if (loop) seek(0);
    else {
      time = total();
      pause();
    }
  }
  draw();
  if (
    time * scale > scroll.scrollLeft + scroll.clientWidth - 132 ||
    time * scale < scroll.scrollLeft
  )
    scroll.scrollLeft = Math.max(0, time * scale - 40);
  if (playing) raf = requestAnimationFrame(tick);
}
function toggle() {
  if (playing) return pause();
  if (!total()) return;
  context ??= new AudioContext();
  context.resume();
  if (time >= total()) seek(0);
  playing = true;
  origin = performance.now() - time * 1000;
  $("play").innerHTML = icon("Pause");
  tick();
}
$("play").onclick = toggle;
const cuts = () =>
  [0, ...items().flatMap((c) => [c.start, end(c)])].sort((a, b) => a - b);
$("back").onclick = () => seek(cuts().findLast((t) => t < time - 0.01) || 0);
$("next").onclick = () => seek(cuts().find((t) => t > time + 0.01) ?? total());
$("full").onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : $("monitor").requestFullscreen();
$("loop").onclick = () => {
  $("loop").classList.toggle("on", (loop = !loop));
};
$("mute").onclick = () => {
  $("mute").innerHTML = icon((muted = !muted) ? "VolumeX" : "Volume2");
  draw();
};
function resizeName() {
  $("name").style.width =
    Math.max(60, $("name").value.length * 8.1 + 12) + "px";
}
$("name").oninput = () => {
  resizeName();
  const n = $("name").value.trim();
  if (n)
    localStorage.setItem("draft-" + p.id, JSON.stringify({ ...p, name: n }));
};
$("name").onchange = () =>
  edit(() => {
    p.name = $("name").value.trim() || p.name;
    $("name").value = p.name;
  });
function dispose(e) {
  if (!e) return;
  e.onloadedmetadata =
    e.onerror =
    e.onloadeddata =
    e.onload =
    e.onseeked =
      null;
  e.pause?.();
  e.node?.disconnect();
  e.removeAttribute("src");
  e.load?.();
}
function render() {
  time = Math.min(time, total());
  $("name").value = p.name;
  resizeName();
  $("ratio").textContent = ratio();
  for (const [i, e] of elements)
    if (!items().some((c) => c.id === i && c.mediaId === e.mid)) {
      dispose(e);
      elements.delete(i);
    }
  library();
  inspect();
  toolbar();
  timeline();
  draw();
  size();
}
function fit() {
  scale = clamp(
    (scroll.clientWidth - 144) / Math.max(5, total() || 24),
    0.005,
    400,
  );
}
function show(name, html) {
  clearInterval(jobTimer);
  modal.innerHTML =
    '<div class="bar"><h2>' +
    esc(name) +
    "</h2>" +
    btn("close", "X", "Close") +
    "</div>" +
    html;
  $("close").onclick = () => modal.close();
  modal.showModal();
}
modal.onclose = () => clearInterval(jobTimer);
modal.onclick = (e) => {
  if (e.target === modal && e.clientX < modal.getBoundingClientRect().left)
    modal.close();
};
function add(
  m,
  k = tab === "Layers"
    ? "layers"
    : tab === "Audio" || m.type === "audio"
      ? "audio"
      : "clips",
  at,
) {
  if (!m) return;
  if (k === "audio" && !m.hasAudio) return toast("Choose a file with sound.");
  if (k !== "audio" && !m.width) k = "audio";
  pause();
  edit(() => {
    const c = clip(
      m,
      at ?? (k === "clips" ? Math.max(0, ...p.clips.map(end)) : time),
    );
    if (k === "layers")
      Object.assign(c, { x: 0.5, y: 0.5, scale: 0.45, opacity: 1 });
    if (k === "clips") place(c, c.start);
    (p[k] ??= []).push(c);
    sel = c.id;
    time = c.start;
    if (total() * scale > scroll.clientWidth - 110) fit();
  });
}
function place(c, t) {
  const rest = p.clips.filter((x) => x !== c).sort((a, b) => a.start - b.start);
  let prev = 0;
  for (const x of rest) {
    if (t >= x.start + len(x) / 2) prev = end(x);
    else if (t >= x.start) {
      t = x.start;
      break;
    }
  }
  c.start = Math.max(prev, t);
  let right = end(c);
  for (const x of rest) {
    if (end(x) <= prev + 1e-7) continue;
    x.start = Math.max(right, x.start);
    right = end(x);
  }
}
function addTitle(style = {}) {
  pause();
  edit(() => {
    const c = { ...title("Your title", time), ...style };
    p.titles.push(c);
    sel = c.id;
  });
  $("text")?.select();
}
function library() {
  const tabs = {
    Media: "Film",
    Audio: "Music",
    Text: "Type",
    Layers: "Layers",
    Project: "Settings2",
  };
  $("rail").innerHTML = Object.entries(tabs)
    .map(([t, k]) => btn("tab" + t, k, t, t, t === tab ? "on" : ""))
    .join("");
  for (const t in tabs)
    $("tab" + t).onclick = () => {
      tab = t;
      library();
      timeline();
      inspect();
    };
  const lib = $("library");
  if (tab === "Text") {
    const presets = [
      {},
      { text: "HEADLINE", size: 0.13, shadow: false },
      { text: "Lower third", box: "#11131b", y: 0.8, size: 0.06 },
      { text: "Subtitle", size: 0.05, y: 0.9, box: "#000000" },
      { text: "Highlight", color: "#ffde67", size: 0.1 },
      { text: "Chapter 01", color: "#151419", box: "#ffffff", size: 0.075 },
    ];
    lib.innerHTML =
      '<div class="bar"><h2>Text</h2>' +
      btn("addtitle", "Plus", "", "Add text", "primary") +
      "</div>" +
      presets
        .map(
          (o, i) =>
            '<button class="preset" style="color:' +
            (o.color || "white") +
            '"><span style="background:' +
            (o.box || "transparent") +
            ';padding:5px 9px">' +
            (o.text || "Title") +
            "</span></button>",
        )
        .join("");
    lib.insertAdjacentHTML(
      "beforeend",
      '<div class="group">' +
        btn(
          "subs",
          "Upload",
          "Import SubRip or WebVTT",
          "Captions",
          "secondary",
        ) +
        btn(
          "srt",
          "Download",
          "Download all titles as SubRip",
          "SRT",
          "secondary",
        ) +
        '</div><input hidden type="file" id="subfile" accept=".srt,.vtt">',
    );
    $("subs").onclick = () => $("subfile").click();
    $("subfile").onchange = async (e) =>
      importSubs(await e.target.files[0].text());
    $("srt").onclick = exportSubs;
    $("addtitle").onclick = () => addTitle();
    lib
      .querySelectorAll(".preset")
      .forEach((b, i) => (b.onclick = () => addTitle(presets[i])));
    return;
  }
  if (tab === "Project") {
    lib.innerHTML = '<div class="bar"><h2>Project</h2></div>' + settings();
    bindSettings();
    return;
  }
  lib.innerHTML =
    '<div class="bar"><h2>' +
    { Media: "Media", Audio: "Audio", Layers: "Overlays" }[tab] +
    "</h2>" +
    btn("import", "Plus", "Import files", "Import", "primary") +
    '</div><div class="row search">' +
    icon("Search") +
    '<input id="search" placeholder="Search media" aria-label="Search media"></div><div class="grid" id="assets"></div>' +
    btn("drop", "Upload", "Import files", "Drop files or browse", "dashed") +
    (tab === "Media"
      ? ""
      : '<p class="note">' +
        (tab === "Layers"
          ? "Add a picture over the main video, then drag it on the preview."
          : "Add music or extract the sound from a video at the playhead.") +
        "</p>");
  $("import").onclick = $("drop").onclick = () => $("files").click();
  $("search").oninput = assets;
  assets();
}
function assets() {
  const list = media.filter(
    (m) =>
      (tab === "Audio" ? m.hasAudio : tab === "Layers" ? m.width : true) &&
      m.name.toLowerCase().includes($("search").value.toLowerCase()),
  );
  $("assets").innerHTML = list
    .map(
      (m) =>
        '<div class="asset" draggable="true" title="' +
        esc(m.name) +
        ' · Click to add, right-click for options"><div class="thumb ' +
        (m.width ? "" : "sound") +
        '" style="' +
        (m.width ? "background-image:url(" + urls(m) + "thumb)" : "") +
        '">' +
        (m.width ? "" : '<canvas class="wave"></canvas>') +
        icon(m.width ? (m.duration ? "Video" : "Image") : "Music") +
        (m.duration ? "<small>" + clock(m.duration) + "</small>" : "") +
        "</div><p>" +
        esc(m.name) +
        "</p>" +
        btn("plus" + m.id, "Plus", "Add to timeline") +
        "</div>",
    )
    .join("");
  if (!list.length)
    $("assets").innerHTML =
      '<p class="note" style="grid-column:1/-1">' +
      ($("search").value
        ? "No matching files."
        : "Import files to get started.") +
      "</p>";
  $("assets")
    .querySelectorAll(".asset")
    .forEach((el, i) => {
      const m = list[i];
      el.onclick = () => add(m);
      el.ondragstart = (e) => e.dataTransfer.setData("media", m.id);
      el.oncontextmenu = (e) => {
        e.preventDefault();
        mediaMenu(m);
      };
      if (!m.width) wave(el.querySelector("canvas"), m, clip(m));
    });
}
function mediaMenu(m) {
  show(
    m.name,
    '<div class="block"><p>' +
      (m.width ? m.width + " × " + m.height : "Audio") +
      " · " +
      (m.duration ? clock(m.duration) : "Image") +
      "</p>" +
      (m.width
        ? btn("mainclip", "Film", "", "Add to main video") +
          btn("overlay", "Layers", "", "Add as overlay")
        : "") +
      (m.hasAudio ? btn("sound", "Music", "", "Add audio only") : "") +
      '<a href="' +
      urls(m) +
      'file" download="' +
      esc(m.name) +
      '">Download original</a>' +
      btn("remove", "Trash2", "", "Delete from library") +
      "</div>",
  );
  for (const [id, k] of Object.entries({
    mainclip: "clips",
    overlay: "layers",
    sound: "audio",
  }))
    if ($(id))
      $(id).onclick = () => {
        modal.close();
        add(m, k);
      };
  $("remove").onclick = async () => {
    await flush();
    await api("media/" + m.id, undefined, "DELETE");
    media = media.filter((x) => x !== m);
    const retained = (state) =>
      ![...state.clips, ...(state.layers || []), ...state.audio].some(
        (c) => c.mediaId === m.id,
      );
    undo = undo.filter(retained);
    redo = redo.filter(retained);
    toolbar();
    modal.close();
    library();
  };
}
async function upload(files) {
  const imported = [];
  for (const f of files) {
    toast("Importing " + f.name + "…", 120000);
    try {
      const m = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/media?name=" + encodeURIComponent(f.name));
        xhr.responseType = "json";
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable)
            toast(
              (e.loaded === e.total
                ? "Processing "
                : Math.floor((e.loaded / e.total) * 100) + "% · ") + f.name,
              120000,
            );
        };
        xhr.onload = () =>
          xhr.status === 201
            ? resolve(xhr.response)
            : reject(Error(xhr.response?.error || "Upload failed"));
        xhr.onerror = () =>
          reject(Error("Upload interrupted. Try importing again."));
        xhr.send(f);
      });
      media.unshift(m);
      imported.push(m);
      tab = "Media";
      library();
    } catch (e) {
      toast(e.message);
      continue;
    }
    toast(f.name + " added to Media");
  }
  return imported;
}
$("files").onchange = (e) => {
  upload([...e.target.files]);
  e.target.value = "";
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = async (e) => {
  e.preventDefault();
  const lane = e.target.closest(".lane"),
    at = lane
      ? Math.max(
          0,
          frame((e.clientX - lane.getBoundingClientRect().left) / scale),
        )
      : undefined;
  const list = e.dataTransfer.files.length
    ? await upload([...e.dataTransfer.files])
    : [media.find((x) => x.id === e.dataTransfer.getData("media"))];
  if (lane || e.target === screen) {
    let t = at ?? time;
    for (const m of list) {
      if (!m) continue;
      add(
        m,
        lane?.dataset.kind === "audio"
          ? "audio"
          : lane?.dataset.kind === "layers" || tab === "Layers"
            ? "layers"
            : "clips",
        t,
      );
      if (selected()) t = end(selected());
    }
  }
};
function wave(canvas, m, c) {
  if (!waves.has(m.id))
    waves.set(
      m.id,
      fetch(urls(m) + "wave")
        .then((r) => (r.ok ? r.arrayBuffer() : new ArrayBuffer(0)))
        .then((b) => new Int16Array(b)),
    );
  waves.get(m.id).then((data) => {
    if (!canvas.isConnected) return;
    const w = (canvas.width = Math.min(
        6000,
        Math.ceil(canvas.clientWidth * 2),
      )),
      h = (canvas.height = 96),
      x = canvas.getContext("2d");
    x.fillStyle = "#74ddbd";
    const step = ((c.out - c.in) * 300) / w;
    for (let i = 0; i < w; i += 4) {
      let a = 0;
      const start = Math.floor(c.in * 300 + i * step);
      for (let j = start; j < Math.min(data.length, start + step * 4 + 1); j++)
        a = Math.max(a, Math.abs(data[j]));
      const height = Math.max(2, Math.min(h, Math.pow(a / 17500, 0.86) * h));
      x.fillRect(i, (h - height) / 2, 2.7, height);
    }
  });
}
function toolbar() {
  $("tools").innerHTML =
    btn("undo", "Undo2", "Undo (⌘Z)") +
    btn("redo", "Redo2", "Redo (⇧⌘Z)") +
    '<b class="sep"></b>' +
    btn("split", "Scissors", "Split at playhead (S)") +
    btn("dup", "Copy", "Duplicate (⌘D)") +
    btn("del", "Trash2", "Delete (Backspace)") +
    '<b class="sep"></b>' +
    btn("snap", "Magnet", "Snapping (N)", "", snap ? "on" : "") +
    btn("marker", "Bookmark", "Add or remove marker (M)") +
    '<div class="grow"></div>' +
    btn("less", "ZoomOut", "Zoom out") +
    '<input id="zoom" aria-label="Timeline zoom" type="range" min="0" max="100" value="' +
    (Math.log(scale / 0.005) / Math.log(80000)) * 100 +
    '">' +
    btn("more", "ZoomIn", "Zoom in") +
    '<b class="sep"></b>' +
    btn("fit", "Scan", "Fit timeline (F)");
  $("undo").disabled = !undo.length;
  $("redo").disabled = !redo.length;
  $("dup").disabled = $("del").disabled = !selected();
  $("undo").onclick = () => travel(undo, redo);
  $("redo").onclick = () => travel(redo, undo);
  $("split").onclick = split;
  $("dup").onclick = duplicate;
  $("del").onclick = () => remove();
  $("snap").onclick = () => {
    snap = !snap;
    toolbar();
  };
  $("marker").onclick = () =>
    edit(() => {
      const t = frame(time);
      p.markers ??= [];
      const i = p.markers.findIndex((v) => Math.abs(v - t) < 0.03);
      if (i < 0) p.markers.push(t);
      else p.markers.splice(i, 1);
    });
  $("zoom").oninput = (e) => zoom(0.005 * 80000 ** (e.target.value / 100));
  $("less").onclick = () => zoom(scale / 1.4);
  $("more").onclick = () => zoom(scale * 1.4);
  $("fit").onclick = () => {
    fit();
    scroll.scrollLeft = 0;
    timeline();
    toolbar();
  };
}
function zoom(v) {
  const x = time * scale - scroll.scrollLeft;
  scale = clamp(v, 0.005, 400);
  timeline();
  scroll.scrollLeft = time * scale - x;
  $("zoom").value = (Math.log(scale / 0.005) / Math.log(80000)) * 100;
}
let renderedAt = 0;
scroll.addEventListener("scroll", () => {
  if (!p || dragging || Math.abs(scroll.scrollLeft - renderedAt) < 1200) return;
  timeline();
});
function timeline() {
  renderedAt = scroll.scrollLeft;
  if (!p) return;
  const width = Math.max(
    scroll.clientWidth - 113,
    Math.ceil(total() * scale) + 30,
  );
  tracks.style.width = width + 112 + "px";
  const step =
    [
      0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800,
      3600, 7200, 14400,
    ].find((n) => n * scale >= 60) || 14400;
  let ticks = "";
  const offset = Math.max(0, scroll.scrollLeft - 1800);
  for (
    let t = Math.floor(offset / (step * scale)) * step;
    t * scale < Math.min(width, scroll.scrollLeft + scroll.clientWidth + 1800);
    t += step
  ) {
    ticks +=
      '<span style="left:' +
      t * scale +
      'px">' +
      (step < 1 ? tc(t) : clock(t)) +
      "</span>";
    for (let j = 0; j < 5; j++)
      ticks +=
        '<i class="tick" style="left:' +
        (t + (step * j) / 5) * scale +
        "px;height:" +
        (j ? 4 : 8) +
        'px"></i>';
  }
  for (const t of p.markers || [])
    ticks +=
      '<i style="position:absolute;color:#ffc668;left:' +
      (t * scale - 7) +
      'px;bottom:-2px">' +
      icon("Bookmark") +
      "</i>";
  const row = (name, k, ic, html) =>
    '<div class="trackrow"><div class="head">' +
    icon(ic) +
    name +
    '</div><div class="lane ' +
    k +
    '" data-kind="' +
    k +
    '">' +
    html +
    "</div></div>";
  let html = row(p.fps + " fps", "ruler", "Clock", ticks);
  const renderList = [];
  for (const [k, label, ic] of [
    ["titles", "Text", "Type"],
    ["layers", "Overlay", "Layers"],
    ["clips", "Video", "Film"],
    ["audio", "Audio", "Music"],
  ]) {
    const rows = [[]];
    if (k === "layers" && !p.layers?.length && tab !== "Layers") continue;
    for (const c of (p[k] || []).toSorted((a, b) => a.start - b.start)) {
      let r = rows.find(
        (row) => !row.length || end(row.at(-1)) <= c.start + 1e-6,
      );
      if (!r) rows.push((r = []));
      r.push(c);
    }
    rows.forEach((list, i) => {
      html += row(
        label + (i ? " " + (i + 1) : ""),
        k,
        ic,
        list
          .map((c) => {
            const m = asset(c),
              index = renderList.push(c) - 1;
            return (
              '<div class="clip ' +
              (c.id === sel ? "selected" : "") +
              '" data-index="' +
              index +
              '" style="left:' +
              c.start * scale +
              "px;width:" +
              Math.max(2, len(c) * scale) +
              'px">' +
              (k === "audio"
                ? '<canvas class="wave"></canvas>'
                : m
                  ? '<div class="strip" style="background-image:url(' +
                    urls(m) +
                    'thumb)"></div>'
                  : "") +
              '<div class="tag">' +
              icon(m?.type === "image" ? "Image" : ic) +
              esc(m?.name || c.text) +
              '</div><i class="handle l"></i><i class="handle r"></i></div>'
            );
          })
          .join(""),
      );
    });
  }
  tracks.innerHTML =
    html +
    '<div id="needle" style="left:' +
    (112 + time * scale) +
    'px"></div>';
  tracks.querySelectorAll(".clip").forEach((el) => {
    const c = renderList[el.dataset.index],
      canvas = el.querySelector("canvas");
    if (canvas) wave(canvas, asset(c), c);
    const m = asset(c);
    if (m?.type === "video" && kind(c) !== "audio") {
      const strip = el.querySelector(".strip");
      if (!strips.has(m.id)) {
        const img = document.createElement("img");
        img.src = urls(m) + "strip";
        strips.set(m.id, img);
      }
      const img = strips.get(m.id);
      img
        .decode()
        .then(() => {
          if (!strip.isConnected) return;
          const cv = document.createElement("canvas"),
            w = (cv.width = Math.min(8192, strip.clientWidth * 2)),
            h = (cv.height = strip.clientHeight * 2),
            ctx = cv.getContext("2d"),
            step = (h * 16) / 9;
          for (let x = 0; x < w; x += step) {
            const i = Math.min(
              11,
              Math.floor((12 * (c.in + ((c.out - c.in) * x) / w)) / m.duration),
            );
            ctx.drawImage(img, i * 192, 0, 192, 108, x, 0, step, h);
          }
          cv.style.cssText = "width:100%;height:100%";
          strip.append(cv);
        })
        .catch(() => {});
      if (m.hasAudio && c.volume) {
        const cv = document.createElement("canvas");
        cv.className = "wave inline";
        strip.append(cv);
        wave(cv, m, c);
      }
    }
    el.onpointerdown = (e) => startDrag(e, c, el);
    el.ondblclick = () => {
      seek(c.start);
      $("text")?.select();
    };
  });
  tracks.querySelectorAll(".lane").forEach(
    (el) =>
      (el.onpointerdown = (e) => {
        pause();
        const move = (ev) =>
          seek(frame((ev.clientX - el.getBoundingClientRect().left) / scale));
        move(e);
        pointer(move, () => {});
      }),
  );
}
function pointer(move, up) {
  dragging = true;
  const done = () => {
    window.removeEventListener("pointermove", move);
    dragging = false;
    up();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", done, { once: true });
}
function startDrag(e, c, el) {
  e.preventDefault();
  e.stopPropagation();
  pause();
  const side = e.target.classList.contains("handle")
      ? e.target.classList.contains("l")
        ? "l"
        : "r"
      : "",
    k = kind(c),
    before = copy(p),
    orig = copy(c),
    d = len(c),
    m = asset(c),
    speed = c.speed || 1;
  sel = c.id;
  inspect();
  toolbar();
  tracks
    .querySelectorAll(".selected")
    .forEach((x) => x.classList.remove("selected"));
  el.classList.add("selected");
  const points = [
    0,
    time,
    ...(p.markers || []),
    ...items()
      .filter((x) => x !== c)
      .flatMap((x) => [x.start, end(x)]),
  ];
  let moved = false;
  pointer(
    (ev) => {
      if (Math.abs(ev.clientX - e.clientX) < 3 && !moved) return;
      moved = true;
      let dt = frame((ev.clientX - e.clientX) / scale);
      if (snap && !ev.altKey) {
        const nearest = points
          .flatMap((t) => [
            ...(side === "r" ? [] : [t - orig.start]),
            ...(side === "l" ? [] : [t - end(orig)]),
          ])
          .sort((a, b) => Math.abs(a - dt) - Math.abs(b - dt))[0];
        if (Math.abs(nearest - dt) * scale < 7) dt = nearest;
      }
      if (!side) {
        c.start = Math.max(0, orig.start + dt);
        if (!m) c.end = c.start + d;
      } else if (side === "l") {
        const prev =
          k === "clips"
            ? Math.max(
                0,
                ...p.clips
                  .filter((x) => x !== c && end(x) <= orig.start + 1e-6)
                  .map(end),
              )
            : 0;
        dt = clamp(
          dt,
          Math.max(
            prev - orig.start,
            m?.duration ? -orig.in / speed : -Infinity,
          ),
          d - Math.min(1 / p.fps, d),
        );
        c.start = orig.start + dt;
        if (m?.duration) c.in = Math.max(0, orig.in + dt * speed);
        else if (m) c.out = (d - dt) * speed;
      } else {
        const next =
          k === "clips"
            ? Math.min(
                Infinity,
                ...p.clips
                  .filter((x) => x !== c && x.start >= end(orig) - 1e-6)
                  .map((x) => x.start),
              )
            : Infinity;
        dt = clamp(
          dt,
          Math.min(1 / p.fps, d) - d,
          Math.min(
            next - end(orig),
            m?.duration ? (m.duration - orig.out) / speed : Infinity,
          ),
        );
        if (m) c.out = orig.out + dt * speed;
        else c.end = orig.end + dt;
      }
      el.style.left = c.start * scale + "px";
      el.style.width = len(c) * scale + "px";
      draw();
    },
    () => {
      if (moved && k === "clips" && !side) {
        const old = orig.start,
          t = c.start;
        const target = p.clips
          .filter((x) => x !== c && t < end(x) - 1e-6 && t + d > x.start + 1e-6)
          .sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0];
        if (target) {
          const sorted = p.clips.toSorted(
            (a, b) => (a === c ? old : a.start) - (b === c ? old : b.start),
          );
          const from = sorted.indexOf(c),
            to = sorted.indexOf(target);
          if (to > from) {
            for (const x of sorted.slice(from + 1, to + 1)) x.start -= d;
            c.start = end(target);
          } else {
            c.start = target.start;
            for (const x of sorted.slice(to, from)) x.start += d;
          }
        }
      }
      if (!moved && (time < c.start || time >= end(c))) seek(c.start);
      commit(before);
      timeline();
      inspect();
      draw();
    },
  );
}
function trimAt(left) {
  const c = selected() || p.clips.find((x) => x.start < time && end(x) > time),
    t = frame(time);
  if (!c || t <= c.start || t >= end(c))
    return toast("Place the playhead inside the selected clip.");
  pause();
  edit(() => {
    const speed = c.speed || 1,
      d = end(c) - t;
    if (left) {
      if (asset(c)?.duration) c.in += (t - c.start) * speed;
      else if (c.mediaId) c.out = d * speed;
      c.start = t;
    } else if (c.mediaId) c.out = c.in + (t - c.start) * speed;
    else c.end = t;
  });
}
function split() {
  const t = frame(time),
    inside = (c) => c && c.start < t - 1e-6 && end(c) > t + 1e-6;
  const c = inside(selected())
    ? selected()
    : p.clips.find(inside) || items().find(inside);
  if (!c) return toast("Move the playhead inside a clip to split it.");
  pause();
  edit(() => {
    const b = { ...c, id: uid(), start: t };
    if (c.mediaId) {
      const cut = c.in + (t - c.start) * (c.speed || 1);
      if (asset(c).duration) b.in = cut;
      else b.out -= cut;
      c.out = cut;
      c.fadeOut = 0;
      b.fadeIn = 0;
    } else c.end = t;
    p[kind(c)].push(b);
    sel = b.id;
  });
}
function remove(ripple = false) {
  const c = selected();
  if (!c) return;
  pause();
  edit(() => {
    const k = kind(c);
    p[k] = p[k].filter((x) => x !== c);
    if (ripple)
      for (const x of p[k])
        if (x.start >= end(c) - 1e-6) {
          x.start -= len(c);
          if (!x.mediaId) x.end -= len(c);
        }
    sel = "";
  });
}
function duplicate() {
  const c = selected();
  if (!c) return;
  edit(() => {
    const b = { ...c, id: uid(), start: end(c) },
      k = kind(c);
    if (!c.mediaId) b.end = b.start + len(c);
    if (k === "clips") place(b, b.start);
    p[k].push(b);
    sel = b.id;
    time = b.start;
  });
}
function hit(e) {
  const r = screen.getBoundingClientRect(),
    x = ((e.clientX - r.left) / r.width) * p.width,
    y = ((e.clientY - r.top) / r.height) * p.height;
  return hits.findLast(
    (a) => x >= a.x && x <= a.x + a.a && y >= a.y && y <= a.y + a.b,
  )?.c;
}
screen.onpointermove = (e) =>
  (screen.style.cursor = hit(e) ? "move" : "default");
screen.onpointerdown = (e) => {
  const c = hit(e) || p.clips.find((x) => time >= x.start && time < end(x));
  sel = c?.id || "";
  inspect();
  timeline();
  toolbar();
  if (!hit(e)) return;
  pause();
  const before = copy(p),
    { x, y } = c;
  pointer(
    (ev) => {
      c.x = clamp(x + (ev.clientX - e.clientX) / screen.clientWidth, 0, 1);
      c.y = clamp(y + (ev.clientY - e.clientY) / screen.clientHeight, 0, 1);
      draw();
    },
    () => commit(before),
  );
};
screen.ondblclick = (e) => {
  const c = hit(e);
  if (!c) return addTitle();
  if (c.mediaId) return;
  pause();
  inline = c;
  const before = copy(p),
    r = screen.getBoundingClientRect(),
    box = document.createElement("textarea");
  box.value = c.text;
  box.setAttribute("aria-label", "Edit title on picture");
  box.className = "inline-title";
  const size = r.height * c.size;
  Object.assign(box.style, {
    left: r.x + c.x * r.width + "px",
    top: r.y + c.y * r.height + "px",
    fontSize: size + "px",
    color: c.color,
    background: c.box || "#0003",
    maxWidth: r.width + "px",
  });
  $("monitor").append(box);
  function resize() {
    ctx.save();
    ctx.font = "bold " + size + "px Arial";
    const lines = box.value.split("\n");
    box.style.width =
      Math.max(
        size * 3,
        ...lines.map((line) => ctx.measureText(line).width + size),
      ) + "px";
    box.style.height = size * 1.16 * lines.length + 8 + "px";
    ctx.restore();
  }
  box.oninput = () => {
    c.text = box.value;
    if ($("text")) $("text").value = c.text;
    resize();
    changed();
  };
  box.onblur = () => {
    inline = null;
    box.remove();
    before.version = p.version;
    commit(before);
    draw();
  };
  box.onkeydown = (ev) => {
    if (ev.key === "Escape" || (ev.key === "Enter" && !ev.shiftKey)) {
      ev.preventDefault();
      box.blur();
    }
  };
  draw();
  resize();
  box.focus();
  box.select();
};
$("resize").onpointerdown = () =>
  pointer(
    (e) =>
      document.documentElement.style.setProperty(
        "--height",
        clamp(innerHeight - e.clientY, 195, innerHeight - 390) + "px",
      ),
    () => {},
  );
const ratios = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
  "4:3": [1440, 1080],
  "21:9": [2520, 1080],
};
const ratio = () =>
  Object.keys(ratios).find((k) => {
    const [w, h] = ratios[k];
    return w * p.height === h * p.width;
  }) || "Custom";
function select(id, options, value) {
  return (
    '<select id="' +
    id +
    '">' +
    options
      .map(
        (o) =>
          "<option " + (value === o ? "selected" : "") + ">" + o + "</option>",
      )
      .join("") +
    "</select>"
  );
}
function settings() {
  return (
    '<div class="block"><h3>' +
    icon("Monitor") +
    " Canvas</h3><label>Aspect ratio" +
    select("aspect", [...new Set([ratio(), ...Object.keys(ratios)])], ratio()) +
    "</label><label>Resolution" +
    select("res", [...new Set([p.height, 720, 1080, 1440, 2160])], p.height) +
    "</label><label>Frame rate" +
    select("fps", [...new Set([24, 25, 30, 50, 60, p.fps])], p.fps) +
    "</label><p>" +
    p.width +
    " × " +
    p.height +
    " px · " +
    p.fps +
    ' fps</p></div><div class="block"><h3>' +
    icon("Clock") +
    " Timeline</h3><label>Duration <span>" +
    tc(total()) +
    "</span></label><label>Video clips <span>" +
    p.clips.length +
    "</span></label><label>Audio clips <span>" +
    p.audio.length +
    "</span></label><label>Titles <span>" +
    p.titles.length +
    "</span></label></div>"
  );
}
function bindSettings() {
  document.querySelectorAll("#aspect,#res,#fps").forEach(
    (el) =>
      (el.onchange = () =>
        edit(() => {
          if (el.id === "aspect" && ratios[el.value])
            [p.width, p.height] = ratios[el.value];
          if (el.id === "res") {
            p.width =
              2 * Math.round(((p.width / p.height) * Number(el.value)) / 2);
            p.height = Number(el.value);
          }
          if (el.id === "fps") p.fps = Number(el.value);
        })),
  );
}
$("format").onclick = () => {
  tab = "Project";
  sel = "";
  render();
};
function inspect() {
  const c = selected(),
    panel = $("inspector"),
    k = kind(c),
    m = asset(c);
  const bar =
    '<div class="bar"><h2>' +
    (c
      ? { clips: "Video", audio: "Audio", titles: "Text", layers: "Overlay" }[k]
      : "Inspector") +
    "</h2>" +
    (c ? btn("unselect", "X", "Deselect") : icon("SlidersHorizontal")) +
    "</div>";
  if (!c) {
    panel.innerHTML =
      bar +
      (tab === "Project"
        ? '<div class="block"><h3>Project settings</h3><p>Choose the canvas size and frame rate in the Project panel. Select a clip to adjust it here.</p></div>'
        : settings());
    bindSettings();
    return;
  }
  const field = (label, key, val, min = 0, max = 99999, step = 0.1, mul = 1) =>
    "<label>" +
    label +
    '<input data-key="' +
    key +
    '" data-mul="' +
    mul +
    '" type="number" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    round(val * mul) +
    '"></label>';
  const block = (k, label, html) =>
    '<div class="block"><h3>' +
    icon(k) +
    esc(label) +
    "</h3>" +
    html +
    "</div>";
  const toggle = (key, label, ic) =>
    btn(key, ic, "", label, c[key] ? "on" : "secondary");
  let html = bar;
  if (!m)
    html += block(
      "Type",
      "Content",
      '<textarea id="text" aria-label="Title text">' +
        esc(c.text) +
        "</textarea>" +
        field("Size (%)", "size", c.size, 1, 100, 1, 100) +
        '<label>Color<input type="color" data-key="color" value="' +
        esc(c.color) +
        '"></label><div class="group">' +
        toggle("shadow", "Shadow") +
        toggle("box", "Box") +
        "</div>",
    );
  else
    html +=
      '<div class="block"><h3 class="ellipsis">' +
      icon(m.width ? "Film" : "Music") +
      '<span class="ellipsis">' +
      esc(m.name) +
      "</span></h3></div>";
  if (k !== "audio")
    html += block(
      "Move",
      "Transform",
      (m ? field("Scale (%)", "scale", c.scale ?? 1, 5, 500, 1, 100) : "") +
        (k === "layers" || !m
          ? field("Center X (%)", "x", c.x, 0, 100, 1, 100) +
            field("Center Y (%)", "y", c.y, 0, 100, 1, 100)
          : "") +
        (k === "layers"
          ? field("Opacity (%)", "opacity", c.opacity ?? 1, 0, 100, 1, 100)
          : "") +
        (m
          ? '<div class="group">' +
            toggle("flip", "Mirror", "FlipHorizontal") +
            toggle("gray", "Mono", "Contrast") +
            "</div>"
          : ""),
    );
  const hasSound = m?.hasAudio;
  if (m)
    html += block(
      hasSound ? "Volume2" : "Contrast",
      hasSound ? "Sound & fades" : "Fades",
      (hasSound
        ? field("Volume (%)", "volume", c.volume, 0, 200, 1, 100)
        : "") +
        field("Fade in (s)", "fadeIn", c.fadeIn, 0, len(c)) +
        field("Fade out (s)", "fadeOut", c.fadeOut, 0, len(c)) +
        (hasSound && k !== "audio"
          ? btn("detach", "Music", "", "Detach audio", "secondary")
          : ""),
    );
  if (m && k !== "audio")
    html += block(
      "Paintbrush",
      "Color",
      ["brightness", "contrast", "saturation"]
        .map((key) =>
          field(
            key[0].toUpperCase() + key.slice(1) + " (%)",
            key,
            c[key] ?? 1,
            0,
            200,
            1,
            100,
          ),
        )
        .join("") +
        btn("resetcolor", "RefreshCw", "", "Reset color", "secondary"),
    );
  html += block(
    "Clock",
    "Timing",
    field("Start (s)", "start", c.start) +
      (m?.duration
        ? field("Source in (s)", "in", c.in, 0, c.out - 0.001) +
          field("Source out (s)", "out", c.out, c.in + 0.001, m.duration) +
          field("Speed (×)", "speed", c.speed ?? 1, 0.5, 2, 0.05)
        : field("Duration (s)", "duration", len(c), 0.01)),
  );
  panel.innerHTML = html;
  $("unselect").onclick = () => {
    sel = "";
    render();
  };
  if ($("text")) {
    let before;
    $("text").oninput = (e) => {
      before ??= copy(p);
      c.text = e.target.value;
      draw();
      timeline();
      changed();
    };
    $("text").onchange = () => {
      if (before) {
        before.version = p.version;
        commit(before, false);
        before = null;
      }
    };
  }
  for (const key of ["shadow", "box", "flip", "gray"])
    if ($(key))
      $(key).onclick = () =>
        edit(
          () => (c[key] = key === "box" ? (c.box ? null : "#101116") : !c[key]),
        );
  if ($("resetcolor"))
    $("resetcolor").onclick = () =>
      edit(() => {
        delete c.brightness;
        delete c.contrast;
        delete c.saturation;
        c.gray = false;
      });
  if ($("detach"))
    $("detach").onclick = () =>
      edit(() => {
        const a = { ...c, id: uid() };
        p.audio.push(a);
        c.volume = 0;
        sel = a.id;
      });
  panel.querySelectorAll("[data-key]").forEach(
    (el) =>
      (el.onchange = () => {
        const key = el.dataset.key,
          v =
            el.type === "color"
              ? el.value
              : clamp(+el.value, +el.min, +el.max) / +el.dataset.mul;
        const before = copy(p),
          d = len(c);
        if (key === "duration") {
          if (m) c.out = v;
          else c.end = c.start + v;
        } else {
          c[key] = v;
          if (!m && key === "start") c.end = v + d;
        }
        if (k === "clips") {
          const sorted = p.clips.toSorted((a, b) => a.start - b.start);
          if (sorted.some((x, i) => i && x.start < end(sorted[i - 1]) - 1e-7)) {
            if (key === "start") {
              p = before;
              inspect();
              return toast(
                "That position overlaps another video. Drag the clip to reorder it.",
              );
            }
            const rest = p.clips
              .filter((x) => x !== c && x.start > c.start)
              .sort((a, b) => a.start - b.start);
            let right = end(c);
            for (const x of rest) {
              x.start = Math.max(x.start, right);
              right = end(x);
            }
          }
        }
        commit(before);
      }),
  );
}
async function navigate(project) {
  await flush();
  if (!dirty) location.assign("/?project=" + encodeURIComponent(project.id));
}
$("projects").onclick = async () => {
  await flush();
  const list = (await api("projects")).projects.reverse();
  show(
    "Projects",
    '<div class="group">' +
      btn("new", "Plus", "", "New project", "primary") +
      btn("clone", "Copy", "", "Make a copy", "secondary") +
      "</div><br>" +
      list
        .map(
          (a, i) =>
            '<div class="item"><div class="grow"><p class="ellipsis">' +
            esc(a.name) +
            "</p><small>" +
            a.width +
            " × " +
            a.height +
            " · " +
            a.fps +
            " fps</small></div>" +
            btn(
              "open" + i,
              a.id === p.id ? "Check" : "FolderOpen",
              "Open project",
            ) +
            (a.id === p.id
              ? ""
              : btn("delete" + i, "Trash2", "Delete project")) +
            "</div>",
        )
        .join(""),
  );
  $("new").onclick = async () =>
    navigate(await api("projects", base("Untitled project")));
  $("clone").onclick = async () =>
    navigate(await api("projects", { ...p, name: p.name + " copy" }));
  list.forEach((x, i) => {
    $("open" + i).onclick = () => navigate(x);
    if ($("delete" + i))
      $("delete" + i).onclick = async () => {
        if (confirm("Delete " + x.name + "?")) {
          await api("projects/" + x.id, undefined, "DELETE");
          $("projects").click();
        }
      };
  });
};
async function jobs() {
  show("Exports", '<div id="joblist">Loading…</div>');
  async function update() {
    const j = (await api("exports")).exports
      .reverse()
      .filter((x) => x.projectId === p.id);
    if (!$("joblist")) return;
    $("joblist").innerHTML =
      j
        .map(
          (a, i) =>
            '<div class="item"><div class="grow">MP4 · Export ' +
            (j.length - i) +
            "<small>" +
            esc(a.error || a.status) +
            " · " +
            Math.floor(a.progress * 100) +
            '%</small><progress max="1" value="' +
            a.progress +
            '"></progress></div>' +
            (a.status === "done"
              ? '<a class="primary" href="/api/exports/' +
                a.id +
                '/file">' +
                icon("Download") +
                " Download</a>"
              : ["queued", "running"].includes(a.status)
                ? btn("cancel" + i, "X", "Cancel export")
                : "") +
            "</div>",
        )
        .join("") || '<p class="note">No exports for this project yet.</p>';
    j.forEach((a, i) => {
      if ($("cancel" + i))
        $("cancel" + i).onclick = async () => {
          await api("exports/" + a.id, undefined, "DELETE");
          update();
        };
    });
    if (!j.some((x) => ["running", "queued"].includes(x.status)))
      clearInterval(jobTimer);
  }
  jobTimer = setInterval(update, 850);
  await update();
}
$("jobs").onclick = jobs;
$("export").onclick = async () => {
  if (!total()) return toast("Add a clip or title to export.");
  pause();
  await flush();
  if (dirty) return toast("Waiting for changes to save.");
  await api("projects/" + p.id + "/exports", {});
  jobs();
};
$("keys").onclick = () =>
  show(
    "Keyboard shortcuts",
    Object.entries({
      "Play / pause": "Space",
      "Step one frame": "←   →",
      "Previous / next edit": "Shift + ←   →",
      "Start / end": "Home / End",
      Split: "S",
      "Trim start / end to playhead": "I / O",
      "Add title": "T",
      Duplicate: "⌘ / Ctrl D",
      Delete: "Backspace",
      "Ripple delete": "Shift + Delete",
      "Undo / redo": "⌘ / Ctrl Z / ⇧ Z",
      "Toggle snapping": "N",
      "Toggle marker": "M",
      Zoom: "− / +",
      "Fit timeline": "F",
      Deselect: "Esc",
    })
      .map(
        ([a, b]) => '<div class="item">' + a + "<small>" + b + "</small></div>",
      )
      .join(""),
  );
window.onkeydown = (e) => {
  if (!p || modal.open || dragging) return;
  if (
    /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) &&
    e.target.type !== "range"
  ) {
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") e.target.blur();
    return;
  }
  const cmd = e.metaKey || e.ctrlKey,
    key = e.key.toLowerCase();
  const action = cmd
    ? {
        z: () => $(e.shiftKey ? "redo" : "undo").click(),
        y: () => $("redo").click(),
        d: duplicate,
      }[key]
    : {
        " ": toggle,
        i: () => trimAt(true),
        o: () => trimAt(false),
        s: split,
        t: () => addTitle(),
        delete: () => remove(e.shiftKey),
        backspace: () => remove(e.shiftKey),
        n: () => $("snap").click(),
        m: () => $("marker").click(),
        f: () => $("fit").click(),
        "-": () => zoom(scale / 1.4),
        "=": () => zoom(scale * 1.4),
        "+": () => zoom(scale * 1.4),
        home: () => seek(0),
        end: () => seek(total()),
        escape: () => {
          sel = "";
          render();
        },
        arrowleft: () =>
          e.shiftKey ? $("back").click() : seek(time - 1 / p.fps),
        arrowright: () =>
          e.shiftKey ? $("next").click() : seek(time + 1 / p.fps),
      }[key];
  if (action) {
    e.preventDefault();
    action();
  }
};
open().catch((e) => {
  toast(e.message, 12000);
  $("saved").textContent = "Unable to open";
  $("projects").onclick = () => location.assign("/");
});

function importSubs(text) {
  const seconds = (str) =>
    str
      .trim()
      .replace(",", ".")
      .split(":")
      .reduce((v, n) => v * 60 + Number(n), 0);
  const cues = [];
  for (const block of text.replaceAll("\r", "").split(/\n\s*\n/)) {
    const lines = block.split("\n"),
      i = lines.findIndex((line) => line.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->"),
      start = seconds(a),
      end = seconds(b.trim().split(/\s/)[0]),
      words = lines
        .slice(i + 1)
        .join("\n")
        .replace(/<[^>]*>/g, "")
        .trim();
    if (words && Number.isFinite(end) && start >= 0 && end > start)
      cues.push({
        ...title(words, start),
        end,
        size: 0.048,
        y: 0.87,
        box: "#15151b",
        shadow: false,
      });
  }
  if (!cues.length) return toast("No timed captions found in this file.");
  edit(() => {
    p.titles.push(...cues);
    sel = cues[0].id;
    time = cues[0].start;
    fit();
  });
  toast(cues.length + " captions added");
}
function exportSubs() {
  if (!p.titles.length) return toast("Add some text first.");
  const stamp = (t) => {
    const n = Math.round(t * 1000);
    return (
      pad(Math.floor(n / 3600000)) +
      ":" +
      pad(Math.floor(n / 60000) % 60) +
      ":" +
      pad(Math.floor(n / 1000) % 60) +
      "," +
      String(n % 1000).padStart(3, "0")
    );
  };
  const srt = p.titles
    .toSorted((a, b) => a.start - b.start)
    .map((c, i) =>
      [i + 1, stamp(c.start) + " --> " + stamp(c.end), c.text].join("\n"),
    )
    .join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([srt], { type: "text/plain" }));
  a.download = p.name + ".srt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
