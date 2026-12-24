// Two original cabin prints and the engraved brass nameplates share a sheet.
import sharp from "sharp";
import { PI, tau, sin, cos, samples, randomStream } from "./mesh.mjs";
const rng = randomStream(192);
const row = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
const polyline = (points) => points.map(([x, y]) => x.toFixed(2) + "," + y.toFixed(2)).join(" ");

const seal = `<g transform="translate(512 575)" stroke="#f8d793" fill="none">
  <circle r="314" stroke-width="3"/>
  <circle r="292" stroke-width="1"/>
  ${row(96, (i) => `<path d="M0 -293v${i % 8 === 0 ? 26 : 9}" stroke-width="2" transform="rotate(${i * 3.75})"/>`)}
  ${row(31, (i) => `<path d="M0 -258V-214" stroke-width="2" transform="rotate(${(i - 15) * 5})"/>`)}
</g>`;
const jellies = `<g transform="translate(519 695) rotate(-11)">
  ${row(28, (i) => {
    const x = (i - 14) * 16;
    return `<path fill="none" stroke="${i % 3 === 0 ? "#e9503c" : i % 3 === 1 ? "#db936d" : "#ebac59"}"
      stroke-linecap="round" opacity="${0.52 + rng() * 0.46}" stroke-width="${2 + rng() * 3.5}"
      d="M${x} -22 q${-7 + rng() * 91} 68 0 143 t${-21 + rng() * 62} 133 t${-31 + rng() * 72} ${72 + rng() * 177}"/>`;
  })}
  ${row(7, (i) => {
    const x = (i - 3) * 46;
    return `<path stroke="${i % 2 ? "#ee8156" : "#d44b32"}" stroke-width="19" stroke-linecap="round"
      d="M${x} -5 c82 98 -78 150 -9 225 s-70 114 4 ${67 + rng() * 130}" fill="none" opacity=".83"/>`;
  })}
  <path fill="url(#cap)" d="M-278 32 Q-288 -178 -105 -238 Q9 -282 126 -222 Q274 -152 278 32 Q-12 117 -278 32Z"/>
  ${row(
    19,
    (i) => `<path stroke="#ffe19d" stroke-width="3" fill="none" opacity=".72"
    d="M0 -254 Q${(i - 9) * 27} -234 ${(i - 9) * 30} 38"/>`,
  )}
  <ellipse cy="27" rx="278" ry="45" fill="#d34132" stroke="#ffde91" stroke-width="6"/>
  ${row(28, (i) => `<circle cx="${(i - 13.5) * 19.3}" cy="${32 + 22 * cos((i - 13.5) * 0.112)}" r="${3 + rng() * 4}" fill="#ffd783"/>`)}
</g>`;
const poster = `<rect width="1024" height="1536" fill="url(#teal)"/>
 <rect x="28" y="28" width="968" height="1480" fill="none" stroke="#f0c088" stroke-width="6"/>
 <rect x="46" y="46" width="932" height="1444" fill="none" stroke="#f0c088" stroke-width="2"/>
 ${row(129, () => `<circle cx="${64 + rng() * 896}" cy="${91 + rng() * 1040}" r="${1 + rng() * 4}" fill="#e9c28c" opacity="${0.21 + rng() * 0.65}"/>`)}
 ${seal}
 ${jellies}
 <g fill="#ffe5ac" text-anchor="middle">
  <text x="512" y="154" font-family="Helvetica,sans-serif" font-weight="400" font-size="34" letter-spacing="13">THE PELAGIC COLLECTION</text>
  <text x="512" y="1310" font-family="Georgia,serif" font-size="151" letter-spacing="12">AURELIA</text>
  <text x="512" y="1413" font-family="Helvetica,sans-serif" font-size="31" letter-spacing="14">PLATE XXI  /  MEDUSAE</text>
 </g>
 <path d="M279 206h466M260 1350h504" fill="none" stroke="#f4c281" stroke-width="3"/>`;
const contours = `<rect width="1024" height="1536" fill="#eedfbb"/>
  <defs><clipPath id="frame"><rect x="81" y="81" width="862" height="1374"/></clipPath></defs>
  <g clip-path="url(#frame)">
   ${row(19, (i) => `<path d="M${i * 56} 0v1536"/>`)}
   ${row(28, (i) => `<path d="M0 ${i * 56}h1024"/>`)}
   <g fill="none" stroke-opacity=".85">
    ${row(3, (c) =>
      row(29, (i) => {
        const [x, y] = [
          [97, 601],
          [929, 1180],
          [761, 119],
        ][c];
        const r = i * 19.55 + 17;
        const points = samples(200, (u) => {
          const t = u * tau,
            v =
              r *
              (1 +
                0.131 * sin(4 * t) +
                0.077 * sin(6 * t + 0.97 * c) +
                0.016 * cos(13 * t + 2 * c) +
                0.039 * sin(9 * t + r * 0.019));
          return [x + v * cos(t), y + 0.81 * v * sin(t)];
        });
        return `<polyline points="${polyline(points)}" stroke="${c === 0 ? "#32747b" : c === 1 ? "#187680" : "#698e8c"}" stroke-width="${i % 6 === 0 ? 4 : 1.2}" />`;
      }),
    )}
    <path d="M48 1185Q589 1127 553 822T973 421" stroke="#b34327" stroke-width="5" stroke-dasharray="11 9"/>
    ${row(83, (i) => `<text x="${72 + rng() * 827}" y="${108 + rng() * 1272}" stroke="none" fill="#184254" font-family="Georgia,serif" font-size="19">${Math.round(12 + rng() * 142)}</text>`)}
   </g>
  </g>
  <g transform="translate(539 759)">
    <circle r="119" fill="#f8e5bb" stroke="#945333" stroke-width="3"/>
    ${row(48, (i) => `<path d="M0 -119v${i % 6 ? 8 : 18}" stroke-width="2" transform="rotate(${i * 7.5})"/>`)}
    ${row(8, (i) => `<path d="M0 -${i % 2 ? 64 : 102}L17 0L0 13L-17 0Z" fill="${i % 2 ? "#43777a" : "#bd5635"}" transform="rotate(${i * 45})"/>`)}
    <circle r="16" fill="#23414c"/>
  </g>
  <g fill="#143945" text-anchor="middle" stroke="none">
   <rect x="103" y="1193" width="492" height="234" fill="#eedfbb" stroke="#274451" stroke-width="3"/>
   <text x="350" y="1270" font-family="Georgia,serif" font-size="51">Aurelia Bank</text>
   <text x="350" y="1330" font-family="Georgia,serif" font-size="23" letter-spacing="6">SOUNDINGS IN METRES</text>
   <text x="350" y="1383" font-family="Georgia,serif" font-size="18" letter-spacing="3">04° 14′ N    /    073° 34′ E</text>
  </g>
  <rect x="63" y="63" width="898" height="1410" stroke-width="4" fill="none"/>
  <rect x="81" y="81" width="862" height="1374" stroke-width="2" fill="none"/>`;

const atlas = `<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="2048">
 <defs>
  <linearGradient id="cap" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" stop-color="#ffcb80"/><stop offset=".72" stop-color="#ed603e"/><stop offset="1" stop-color="#b93723"/>
  </linearGradient>
  <linearGradient id="teal" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" stop-color="#175865"/><stop offset="1" stop-color="#062e3e"/>
  </linearGradient>
 </defs>
 <rect width="100%" height="100%" fill="#deb878"/>
 <g fill="#291a12" text-anchor="middle">
   <text x="1024" y="195" font-family="Georgia,serif" font-size="189" letter-spacing="38">AURELIA · 21</text>
   <text x="1024" y="448" font-family="Helvetica,sans-serif" font-size="163" letter-spacing="35">RESERVATIONS</text>
 </g>
 <g transform="translate(0 512)">${poster}</g>
 <g transform="translate(1024 512)" stroke="#183f47" stroke-width="1" stroke-opacity=".57">${contours}</g>
</svg>`;
await sharp(Buffer.from(atlas))
  .resize(1536)
  .png({ palette: true, colours: 220 })
  .toFile("public/art/details.png");
