// Cobalt brushwork for the bath china: seeded strokes, fir twigs, snowflakes, trees and running mice.
const DEEP = "#173a86", MID = "#2f5cb0", SOFT = "#7f9fd6", WASH = "#b9cbea";
const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(5151);
const ran = (a, b) => a + (b - a) * rnd();
const pick = a => a[Math.floor(rnd() * a.length)];
const G = (x, y, s, body, rot = 0, extra = "") => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" ${extra}>${body}</g>`;
// One loaded brush stroke: fat in the middle, pointed at the end.
const dab = (x, y, a, l, w, c, o = 1) => { const dx = Math.cos(a) * l, dy = Math.sin(a) * l, nx = -Math.sin(a) * w, ny = Math.cos(a) * w; return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}q${(dx * .35 + nx).toFixed(1)} ${(dy * .35 + ny).toFixed(1)} ${dx.toFixed(1)} ${dy.toFixed(1)}q${(-dx * .65 - nx).toFixed(1)} ${(-dy * .65 - ny).toFixed(1)} ${(-dx).toFixed(1)} ${(-dy).toFixed(1)}z" fill="${c}" opacity="${o}"/>`; };
// A fir twig along f(t) -> [x, y].
const twig = (f, n, len, w = 2.6) => {
  let back = "", front = "", stem = "";
  for (let i = 0; i <= n; i++) {
    const t = i / n, [x, y] = f(t), [x2, y2] = f(Math.min(1, t + .01)), [x1, y1] = f(Math.max(0, t - .01)), a = Math.atan2(y2 - y1, x2 - x1), k = Math.min(1, .55 + 2 * Math.min(t, 1 - t));
    stem += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    for (const s of [-1, 1]) {
      back += dab(x, y, a + s * ran(.75, 1.05), len * k * ran(.8, 1.1), w * 1.5, SOFT, .75);
      front += dab(x + ran(-2, 2), y + ran(-2, 2), a + s * ran(.5, .85), len * k * ran(.7, 1.08), w, pick([DEEP, DEEP, MID]), ran(.75, 1));
    }
  }
  return back + `<path d="${stem}" fill="none" stroke="${DEEP}" stroke-width="${w * 1.1}" stroke-linecap="round"/>` + front;
};
const berries = (x, y, r = 7) => [[-r, 2], [r, 3], [0, -r * .9]].map(([a, b]) => `<circle cx="${x + a}" cy="${y + b}" r="${r}" fill="${MID}"/><circle cx="${x + a}" cy="${y + b}" r="${r}" fill="none" stroke="${DEEP}" stroke-width="1.8"/><circle cx="${x + a - r * .3}" cy="${y + b - r * .35}" r="${r * .3}" fill="#eef3fb"/>`).join("");
const bow = s => `<g transform="scale(${s})" stroke="${DEEP}" stroke-width="2.4" stroke-linejoin="round"><path d="M-3 4C-14 22 -20 34 -30 44L-18 43L-14 53C-6 38 -1 24 2 6Z" fill="${MID}"/><path d="M3 4C14 22 20 36 28 48L17 45L11 54C5 38 1 24 -2 6Z" fill="${SOFT}"/><path d="M0 0C-18 -22 -44 -22 -42 -4C-42 14 -18 14 0 0Z" fill="${MID}"/><path d="M0 0C18 -22 44 -22 42 -4C42 14 18 14 0 0Z" fill="${MID}"/><path d="M-8 -2C-18 -10 -30 -12 -36 -6M8 -2C18 -10 30 -12 36 -6" fill="none" stroke="#dfe8f7" stroke-width="2"/><ellipse rx="8" ry="9" fill="${DEEP}"/></g>`;
const flakes = [
  r => `M0 0V-${r}M0 -${r * .46}L-${r * .27} -${r * .72}M0 -${r * .46}L${r * .27} -${r * .72}M0 -${r * .74}L-${r * .17} -${r * .92}M0 -${r * .74}L${r * .17} -${r * .92}M0 -${r * .24}L-${r * .15} -${r * .4}M0 -${r * .24}L${r * .15} -${r * .4}`,
  r => `M0 0V-${r * .9}M0 -${r * .3}L-${r * .2} -${r * .5}L0 -${r * .7}L${r * .2} -${r * .5}Z`,
  r => `M0 0V-${r}M-${r * .24} -${r * .4}L0 -${r * .6}L${r * .24} -${r * .4}M-${r * .17} -${r * .68}L0 -${r * .84}L${r * .17} -${r * .68}`,
];
const flake = (r, k = 0, c = MID, w = 2.6) => [...Array(6)].map((_, i) => `<path d="${flakes[k](r)}" transform="rotate(${i * 60})" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`).join("") + (r > 14 ? `<circle r="${r * .11}" fill="${DEEP}"/>` + (k === 1 ? [...Array(6)].map((_, i) => `<circle cy="${-r * .98}" r="${r * .07}" fill="${DEEP}" transform="rotate(${i * 60})"/>`).join("") : "") : "");
// A fir tree of drooping strokes, tip at (0, -h).
const tree = (h, tone = 1) => {
  const c1 = tone ? SOFT : WASH, c2 = tone ? [DEEP, DEEP, MID] : [SOFT, SOFT, "#9ab3df"], rows = Math.round(h / 13);
  let s = `<path d="M${-h * .03} 0L0 ${-h}L${h * .03} 0Z" fill="${tone ? DEEP : SOFT}"/>`;
  for (let i = 1; i <= rows; i++) {
    const t = i / rows, y = -h + t * h * .9, w = 5 + t * h * .30;
    for (const k of [-1, 1]) {
      s += dab(k * ran(0, 3), y - 3, k > 0 ? ran(.42, .62) : Math.PI - ran(.42, .62), w * ran(.95, 1.15), 5 + t * 3, c1, .8);
      s += dab(k * ran(0, 2), y, k > 0 ? ran(.48, .75) : Math.PI - ran(.48, .75), w * ran(.8, 1.08), 2.6 + t * 1.8, pick(c2), ran(.8, 1));
      if (t > .25) s += dab(k * w * .15, y + 1, k > 0 ? ran(.9, 1.15) : Math.PI - ran(.9, 1.15), w * ran(.5, .7), 2.4 + t, pick(c2), .9);
    }
  }
  return s;
};
// A running mouse, about 190 long with its tail, feet on y = 0, facing right. kind: 0 scarf, 1 parcel, 2 hat and lantern, 3 pulling.
const mouse = (kind = 0, gait = 0) => {
  const line = `fill="none" stroke="${DEEP}" stroke-linecap="round" stroke-linejoin="round"`;
  const legs = gait
    ? `<path d="M46 -22C54 -12 48 -6 40 -3L48 -1M-40 -18C-34 -8 -26 -6 -20 -2L-10 -2" ${line} stroke-width="6"/><path d="M34 -20C32 -10 24 -8 18 -6L25 -3M-46 -20C-56 -10 -62 -8 -70 -5L-64 -1" ${line} stroke-width="5" opacity=".6"/>`
    : `<path d="M48 -22C60 -16 70 -14 80 -6L90 -8M-44 -20C-58 -14 -66 -4 -80 -4L-86 -10" ${line} stroke-width="6"/><path d="M38 -20C46 -10 54 -8 62 -2L71 -4M-34 -18C-42 -8 -52 -2 -62 0L-68 -5" ${line} stroke-width="5" opacity=".6"/>`;
  const body = `M-60 -34C-54 -62 -14 -70 14 -58C22 -68 42 -72 56 -58C68 -52 80 -44 88 -35C90 -29 84 -26 74 -25C62 -22 56 -20 46 -18C30 -12 8 -14 -8 -13C-34 -8 -62 -14 -60 -34Z`;
  let s = `<path d="M-58 -36C-86 -42 -92 -72 -118 -66C-138 -60 -132 -42 -120 -46" ${line} stroke-width="4.4"/>` + legs;
  s += `<ellipse cx="22" cy="-66" rx="11" ry="13" transform="rotate(-24 22 -66)" fill="${SOFT}" stroke="${DEEP}" stroke-width="2.6"/>`;
  s += `<path d="${body}" fill="#8fabdb"/><path d="M-60 -34C-54 -62 -14 -70 14 -58C4 -52 -20 -52 -34 -40C-44 -30 -40 -18 -30 -12C-50 -12 -62 -18 -60 -34Z" fill="${MID}" opacity=".85"/><path d="M-6 -16C14 -20 34 -26 44 -36C48 -28 58 -24 74 -25C62 -22 56 -20 46 -18C30 -12 8 -14 -6 -16Z" fill="${MID}" opacity=".7"/>`;
  s += `<path d="${body}" ${line} stroke-width="3"/>` + [[-44, -46], [-30, -54], [-14, -58], [-36, -30], [-22, -38]].map(([x, y]) => dab(x, y, Math.PI - .5, 12, 2, DEEP, .8)).join("");
  s += `<ellipse cx="38" cy="-71" rx="13" ry="15.500" transform="rotate(16 38 -71)" fill="#dbe5f6" stroke="${DEEP}" stroke-width="3"/><path d="M33 -64C32 -74 38 -80 44 -80" ${line} stroke-width="2"/>`;
  s += `<circle cx="63" cy="-46" r="3.800" fill="${DEEP}"/><circle cx="64.300" cy="-47.500" r="1.300" fill="#fff"/><circle cx="88" cy="-34" r="3.600" fill="${DEEP}"/><path d="M74 -34L100 -44M75 -31L103 -33M74 -29L97 -21" ${line} stroke-width="1.400"/>`;
  if (kind === 0) s += `<path d="M34 -54C30 -42 32 -30 40 -22L30 -18C20 -28 18 -44 23 -57Z" fill="${DEEP}"/><path d="M24 -50C4 -58 -4 -78 -30 -76L-34 -86C-6 -92 12 -72 27 -60ZM22 -42C2 -46 -12 -62 -34 -58L-32 -50C-14 -52 0 -36 21 -32Z" fill="${MID}" stroke="${DEEP}" stroke-width="2.200"/>`;
  if (kind === 1) s += `<g transform="translate(-22 -62) rotate(-8)"><path d="M-22 0V-32H20V0Z" fill="#dbe5f6" stroke="${DEEP}" stroke-width="3"/><path d="M-1 0V-32M-22 -16H20" stroke="${DEEP}" stroke-width="4"/><path d="M-1 -32C-14 -48 -22 -38 -1 -32C14 -48 20 -38 -1 -32" ${line} stroke-width="3"/></g><path d="M-44 -58C-20 -30 10 -30 30 -52" ${line} stroke-width="2.400"/>`;
  if (kind === 2) s += `<path d="M24 -80C28 -100 12 -112 -4 -104C6 -102 8 -92 10 -76Q18 -84 24 -80Z" fill="${MID}" stroke="${DEEP}" stroke-width="2.600"/><circle cx="-6" cy="-103" r="5.500" fill="#eef3fb" stroke="${DEEP}" stroke-width="2.200"/><path d="M8 -76Q28 -92 52 -78" ${line} stroke-width="7"/><path d="M8 -76Q28 -92 52 -78" fill="none" stroke="#dbe5f6" stroke-width="3" stroke-linecap="round"/><path d="M34 -28L92 -84V-72" ${line} stroke-width="3"/><path d="M84 -72H100L103 -50H81Z" fill="#eef3fb" stroke="${DEEP}" stroke-width="2.600"/><circle cx="92" cy="-60" r="4.500" fill="${MID}"/>`;
  if (kind === 3) s += `<path d="M34 -54C30 -42 32 -30 40 -20L32 -17C22 -28 20 -44 25 -57Z" fill="${DEEP}"/><path d="M26 -40C-30 -40 -90 -36 -150 -22" ${line} stroke-width="2.400"/>`;
  return s;
};
const sledge = `<path d="M-74 -14H46C66 -14 70 -34 56 -38M-56 -14V-28M20 -14V-28M-74 -28H40" fill="none" stroke="${DEEP}" stroke-width="5" stroke-linecap="round"/>`;
