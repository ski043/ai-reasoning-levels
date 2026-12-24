import * as THREE from "three";

export type Night = { date: string; available: boolean };
export type Boards = ReturnType<typeof createBoards>;
const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif';
const HAND = '"Snell Roundhand","Apple Chancery","Segoe Script","URW Chancery L",cursive';
const CHALK = '"Chalkduster","Bradley Hand","Segoe Print","Comic Sans MS",cursive';

function board(w: number, h: number) {
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  return { g: canvas.getContext("2d")!, w, h, texture };
}
const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });

function paper(b: ReturnType<typeof board>, spineLeft: boolean) {
  const { g, w, h } = b; g.fillStyle = "#e6d9b8"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { const x = Math.random() * w, y = Math.random() * h, r = 30 + Math.random() * 160, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, "rgba(140,95,40,.045)"); q.addColorStop(1, "rgba(140,95,40,0)"); g.fillStyle = q; g.fillRect(0, 0, w, h); }
  const s = g.createLinearGradient(spineLeft ? 0 : w, 0, spineLeft ? w * 0.16 : w * 0.84, 0); s.addColorStop(0, "rgba(60,35,10,.5)"); s.addColorStop(1, "rgba(60,35,10,0)"); g.fillStyle = s; g.fillRect(0, 0, w, h);
}

export function createBoards() {
  const left = board(768, 1020), right = board(768, 1020), slate = board(640, 950), dial = board(512, 512), plate = board(512, 256), gauge = board(256, 256);

  { // title page
    const { g, w } = left; paper(left, false); g.textAlign = "center"; g.fillStyle = "#2a1a10";
    g.font = `italic 34px ${SERIF}`; g.fillText("Log of", w / 2, 170); g.font = `700 76px ${SERIF}`; g.fillText("The Keeper’s", w / 2, 262); g.fillText("Light", w / 2, 345);
    g.strokeStyle = "#7a2418"; g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.28, 385); g.lineTo(w * 0.72, 385); g.stroke();
    g.font = `44px ${HAND}`; g.fillStyle = "#1d2b45";
    ["9 Nov. 1911. Reef gave way", "at ten past four. We sank for", "eleven minutes and landed", "standing up. Lamp never", "went out.", "", "I do not think I am alone."].forEach((t, i) => g.fillText(t, w / 2, 480 + i * 60));
    left.texture.needsUpdate = true;
  }
  { // the lamp telegraph's face
    const { g } = dial; g.clearRect(0, 0, 512, 512); g.translate(256, 256); g.fillStyle = "#efe4c6"; g.beginPath(); g.arc(0, 0, 252, 0, 7); g.fill();
    for (const [a0, a1, c] of [[-Math.PI, -Math.PI / 2, "#14242e"], [-Math.PI / 2, 0, "#c98a2b"]] as const) { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 232, a0, a1); g.fill(); }
    g.fillStyle = "#efe4c6"; g.beginPath(); g.arc(0, 0, 112, 0, 7); g.fill(); g.textAlign = "center"; g.font = `700 50px ${SERIF}`;
    g.save(); g.rotate(-Math.PI / 4); g.fillStyle = "#cfe5e6"; g.fillText("DARK", 0, -156); g.restore(); g.save(); g.rotate(Math.PI / 4); g.fillStyle = "#2a1505"; g.fillText("LIT", 0, -156); g.restore();
    g.fillStyle = "#2a1a10"; g.font = `700 60px ${SERIF}`; g.fillText("LAMP", 0, 168); g.font = `italic 27px ${SERIF}`; g.fillText("first order, 1874", 0, 206);
    g.lineWidth = 6; g.strokeStyle = "#2a1a10"; g.beginPath(); g.arc(0, 0, 238, 0, 7); g.stroke(); dial.texture.needsUpdate = true;
  }
  {
    const { g, w, h } = plate; g.fillStyle = "#c9a35a"; g.fillRect(0, 0, w, h); g.strokeStyle = "#3b2408"; g.lineWidth = 5; g.strokeRect(12, 12, w - 24, h - 24); g.fillStyle = "#2c1a06"; g.textAlign = "center";
    g.font = `700 74px ${SERIF}`; g.fillText("HORN", w / 2, 98); g.font = `italic 34px ${SERIF}`; g.fillText("Sound once, then wait.", w / 2, 152); g.fillText("It is usually listening.", w / 2, 198); plate.texture.needsUpdate = true;
  }
  {
    const { g } = gauge; g.translate(128, 128); g.fillStyle = "#efe6cd"; g.beginPath(); g.arc(0, 0, 124, 0, 7); g.fill(); g.strokeStyle = "#221"; g.lineWidth = 3;
    for (let i = 0; i <= 20; i++) { const a = 2.4 + i * 0.227, r = i % 5 ? 96 : 84; g.beginPath(); g.moveTo(Math.cos(a) * 108, Math.sin(a) * 108); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke(); }
    g.fillStyle = "#221"; g.textAlign = "center"; g.font = `700 24px ${SERIF}`; g.fillText("3,811 m", 0, 56); g.strokeStyle = "#a02015"; g.lineWidth = 6; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(6.3) * 90, Math.sin(6.3) * 90); g.stroke(); g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); gauge.texture.needsUpdate = true;
  }

  function update(nights: Night[], price: number) {
    const cost = `$${(price / 100).toLocaleString("en-US")}`;
    { // chalk board by the door
      const { g, w, h } = slate; g.fillStyle = "#15191a"; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(210,220,215,${Math.random() * 0.035})`; g.lineWidth = 20 + Math.random() * 50; g.beginPath(); g.moveTo(Math.random() * w, Math.random() * h); g.lineTo(Math.random() * w, Math.random() * h); g.stroke(); }
      g.fillStyle = "#e9ebe2"; g.textAlign = "center"; g.font = `46px ${CHALK}`; g.fillText("The lamp room", w / 2, 78); g.font = `28px ${CHALK}`; g.fillStyle = "#b9c4bd"; g.fillText(`${cost} a night`, w / 2, 124);
      nights.slice(0, 14).forEach((n, i) => { const y = 188 + i * 54; g.textAlign = "left"; g.fillStyle = "#dfe3da"; g.font = `30px ${CHALK}`; g.fillText(day(n.date, { weekday: "short", day: "numeric", month: "short" }), 46, y); g.textAlign = "right"; g.fillStyle = n.available ? "#9fdcb8" : "#e79a85"; g.fillText(n.available ? "free" : "taken", w - 46, y); });
      slate.texture.needsUpdate = true;
    }
    { // right-hand page of the log
      const { g, w } = right; paper(right, true); g.fillStyle = "#2a1a10"; g.textAlign = "center"; g.font = `700 54px ${SERIF}`; g.fillText("Stays", w / 2, 118); g.font = `italic 30px ${SERIF}`; g.fillText(`${cost} the night`, w / 2, 164);
      g.strokeStyle = "rgba(80,50,20,.35)"; g.lineWidth = 2;
      nights.slice(0, 12).forEach((n, i) => { const y = 236 + i * 56; g.beginPath(); g.moveTo(90, y + 14); g.lineTo(w - 60, y + 14); g.stroke(); g.textAlign = "left"; g.fillStyle = "#1d2b45"; g.font = `38px ${HAND}`; g.fillText(day(n.date, { weekday: "short", day: "numeric", month: "long" }), 100, y); g.textAlign = "right"; g.fillStyle = n.available ? "#3b5d43" : "#8c2a1c"; g.fillText(n.available ? "free" : "taken", w - 70, y); });
      g.textAlign = "center"; g.fillStyle = "#7a2418"; g.font = `italic 32px ${SERIF}`; g.fillText("Open the log to book a stay", w / 2, 950); right.texture.needsUpdate = true;
    }
  }
  update([], 42000);
  return { textures: { page_l: left.texture, page_r: right.texture, slate: slate.texture, dial: dial.texture, plate: plate.texture, gauge: gauge.texture }, update };
}
