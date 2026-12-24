// The Christmas wrapping paper on the walls of Room 51. Drawn once in colour and once as a roughness map.
// window.PAL = { bg, cream, gold, goldDark, line } decides which.
const S = 2048, P = window.PAL, NS = "http://www.w3.org/2000/svg";
const N = 6, C = S / N;
const svg = document.createElementNS(NS, "svg");
svg.setAttribute("width", S); svg.setAttribute("height", S); svg.setAttribute("viewBox", `0 0 ${S} ${S}`);
let out = `<rect width="${S}" height="${S}" fill="${P.bg}"/>`;

const star = (r, k = 8, inner = 0.3) => {
  let d = "";
  for (let i = 0; i < k * 2; i++) {
    const long = i % 4 === 0 ? 1 : 0.55, rr = i % 2 ? r * inner * 0.72 : r * long, a = (i * Math.PI) / k - Math.PI / 2;
    d += (i ? "L" : "M") + (rr * Math.cos(a)).toFixed(1) + "," + (rr * Math.sin(a)).toFixed(1);
  }
  return d + "Z";
};

const mouse = `
  <path d="M-62,30 C-92,34 -112,16 -104,-8 C-98,-28 -76,-26 -78,-10" fill="none" stroke="${P.gold}" stroke-width="5" stroke-linecap="round"/>
  <path d="M-66,34 C-74,-4 -44,-38 -6,-36 C10,-35 22,-30 32,-22 C48,-24 66,-10 82,12 C84,16 80,20 74,21 C62,24 50,28 40,34 Z" fill="${P.cream}"/>
  <path d="M30,-20 C16,-34 20,-56 36,-57 C52,-57 56,-38 45,-23 Z" fill="${P.cream}" stroke="${P.bg}" stroke-width="3.5"/>
  <path d="M34,-27 C28,-36 31,-47 37,-47 C44,-46 45,-36 40,-27 Z" fill="${P.goldDark}"/>
  <circle cx="57" cy="-3" r="4.2" fill="${P.bg}"/>
  <path d="M-44,30 C-46,8 -30,-6 -12,-4" fill="none" stroke="${P.bg}" stroke-width="3" stroke-linecap="round"/>
  <path d="M-62,35 h26 M22,35 h22" stroke="${P.cream}" stroke-width="7" stroke-linecap="round"/>
  <path d="M66,12 l24,-8 M67,15 l26,1" stroke="${P.gold}" stroke-width="1.8" stroke-linecap="round"/>`;

let needles = "";
for (let i = 0; i < 13; i++) {
  const t = i / 12, y = 66 - t * 118, len = 20 + 26 * Math.sin(Math.PI * Math.min(1, 0.22 + (1 - t) * 0.72));
  for (const s of [-1, 1]) needles += `<path d="M${(6 * Math.sin(t * 3)).toFixed(1)},${y.toFixed(1)} q${s * len * 0.6},${-len * 0.25} ${s * len},${-len * 0.78}"/>`;
}
const sprig = `
  <g transform="rotate(16)"><g fill="none" stroke="${P.cream}" stroke-width="4.6" stroke-linecap="round">${needles}<path d="M-4,84 C2,60 6,20 0,-66" stroke-width="5.4"/></g>
  <g fill="${P.gold}"><circle cx="-13" cy="62" r="9.5"/><circle cx="11" cy="70" r="9.5"/><circle cx="2" cy="51" r="9.5"/></g></g>`;

const bell = `
  <g transform="rotate(-9)">
  <path d="M0,-44 C24,-44 32,-24 34,2 C35,18 42,28 50,36 L-50,36 C-42,28 -35,18 -34,2 C-32,-24 -24,-44 0,-44 Z" fill="${P.gold}"/>
  <path d="M-52,36 h104" stroke="${P.gold}" stroke-width="8" stroke-linecap="round"/>
  <path d="M-33,14 C-12,21 12,21 33,14" stroke="${P.bg}" stroke-width="3.5" fill="none"/>
  <path d="M-17,-28 C-24,-14 -24,-4 -24,4" stroke="${P.shine}" stroke-width="5" fill="none" stroke-linecap="round"/>
  <circle cx="0" cy="50" r="10" fill="${P.gold}"/>
  <path d="M0,-50 C-14,-78 -46,-74 -42,-58 C-39,-46 -16,-46 0,-50 C16,-46 39,-46 42,-58 C46,-74 14,-78 0,-50 Z" fill="${P.cream}"/>
  <path d="M-3,-48 C-14,-36 -22,-32 -30,-31 M3,-48 C14,-36 22,-32 30,-31" stroke="${P.cream}" stroke-width="6" fill="none" stroke-linecap="round"/>
  <circle cx="0" cy="-52" r="7" fill="${P.goldDark}"/></g>`;

const put = (x, y, s, art, flip = 1) => {
  for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
    const X = x + dx, Y = y + dy;
    if (X > -200 && X < S + 200 && Y > -200 && Y < S + 200) out += `<g transform="translate(${X.toFixed(1)} ${Y.toFixed(1)}) scale(${s * flip} ${s})">${art}</g>`;
  }
};

// A fine ogee trellis of gold dots, with a motif in every cell and a star on every crossing.
for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) {
  const x = c * C + C / 2, y = r * C + (c % 2 ? C / 2 : 0) + C / 4, k = (r + (c % 2) * 2 + (c >> 1)) % 3;
  put(x, y, [0.80, 0.86, 0.80][k], [sprig, mouse, bell][k], (r + c) % 2 ? -1 : 1);
  put(x, y + C / 2, 1, `<path d="${star(27)}" fill="${P.gold}"/>`);
  for (const s of [-1, 1]) for (let i = 2; i < 19; i++) {
    const t = i / 20, px = s * C * t, py = C / 2 - (C / 2) * t - Math.sin(t * 2 * Math.PI) * 13;
    put(x + px, y + py, 1, i === 10 ? `<path d="${star(11, 4, 0.42)}" fill="${P.cream}"/>` : i === 9 || i === 11 ? "" : `<circle r="3" fill="${P.gold}"/>`);
  }
}
svg.innerHTML = out;
document.body.appendChild(svg);
