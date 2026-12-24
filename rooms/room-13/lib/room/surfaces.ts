/** Every tiling surface in the room, painted in code. */
import * as THREE from "three";
import { canvas, grain, mix, noise, pixels, texture, wrapped, type RGB } from "./paint";
import { random } from "./shared";

export type Surface = {
  map: THREE.Texture;
  /** G = roughness, B = metalness. */
  orm?: THREE.Texture;
};

/** Sample a square noise field with wrap-around. */
const sampler = (field: Float32Array, size: number) => (x: number, y: number) =>
  field[((y | 0) & (size - 1)) * size + ((x | 0) & (size - 1))];

function parquet(): Surface {
  // 90° herringbone, planks four cells long, turned 45° on the floor
  const S = 2048;
  const CELL = S / 16;
  const fine = sampler(noise(512, 512, 5, 120, 3, 11), 512);
  const broad = sampler(noise(512, 512, 3, 14, 4, 23), 512);
  const rand = random(7);
  const planks = Array.from({ length: 256 }, () => ({ tone: rand(), du: rand() * 512, dv: rand() * 512, red: rand() }));
  const [rough, rctx] = canvas(S, S);
  const orm = rctx.createImageData(S, S);
  const dark: RGB = [50, 27, 15];
  const mid: RGB = [103, 61, 33];
  const light: RGB = [148, 98, 56];

  const [map] = pixels(S, S, (x, y, i, out) => {
    const gx = x / CELL;
    const gy = y / CELL;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    const fx = gx - cx;
    const fy = gy - cy;
    const d = (((cx - cy) % 8) + 8) % 8;
    let along: number;
    let across: number;
    let id: number;
    if (d < 4) {
      along = d + fx;
      across = fy;
      id = ((cy & 15) * 16 + ((cx - d) & 15)) & 255;
    } else {
      const step = 7 - d;
      along = step + fy;
      across = fx;
      id = ((cx & 15) + ((cy - step) & 15) * 16 + 97) & 255;
    }
    const p = planks[id];
    const g = fine(along * 62 + p.du, across * 126 + p.dv);
    const b = broad(along * 70 + p.du, across * 90 + p.dv);
    let c = mix(dark, mid, Math.min(1, Math.max(0, p.tone * 0.75 + (b - 0.5) * 1.3 + 0.12)));
    c = mix(c, light, Math.max(0, g - 0.56) * 2.6);
    const line = Math.abs(Math.sin((across * 9 + b * 6 + p.tone * 9) * Math.PI));
    const shade = 0.88 + 0.12 * Math.pow(line, 0.35) + (g - 0.5) * 0.22;
    // bevelled joints
    const edge = Math.min(across, 1 - across, along, 4 - along) * CELL;
    const gap = edge < 1.6 ? 0.3 : edge < 4 ? 0.82 : 1;
    const lift = across * CELL < 4 && edge >= 1.6 ? 1.18 : 1;
    out[0] = c[0] * shade * gap * lift * (1 + p.red * 0.05);
    out[1] = c[1] * shade * gap * lift;
    out[2] = c[2] * shade * gap * lift;
    orm.data[i * 4 + 1] = edge < 1.6 ? 215 : 52 + g * 42 + b * 14;
    orm.data[i * 4 + 3] = 255;
  });
  rctx.putImageData(orm, 0, 0);
  const metres = 16 * 0.092;
  return {
    map: texture(map, { metres, rotation: Math.PI / 4 }),
    orm: texture(rough, { metres, rotation: Math.PI / 4, color: false }),
  };
}

function walnut(dark: RGB, mid: RGB, light: RGB, seed: number, rings = 13): Surface {
  const S = 1024;
  const warp = sampler(noise(512, 512, 2, 4, 4, seed), 512);
  const streak = sampler(noise(512, 512, 4, 190, 2, seed + 1), 512);
  const pore = sampler(noise(512, 512, 150, 260, 1, seed + 2), 512);
  const [map] = pixels(S, S, (x, y, _i, out) => {
    const w = warp(x / 2, y / 2);
    const s = streak(x / 2, y / 2 + w * 26);
    const t = (y / S) * rings + w * 3.2;
    const ring = Math.pow(Math.abs(Math.sin(t * Math.PI)), 0.42);
    let c = mix(dark, mid, ring * 0.8 + (w - 0.5));
    c = mix(c, light, Math.max(0, s - 0.55) * 1.9);
    let shade = 0.8 + s * 0.4;
    if (pore(x / 2, y / 2) > 0.79) shade *= 0.72;
    out[0] = c[0] * shade;
    out[1] = c[1] * shade;
    out[2] = c[2] * shade;
  });
  return { map: texture(map, { metres: 1.1 }) };
}

/** Overlapping waves in gold on deep teal, the old seigaiha. */
function wallpaper(): Surface {
  const S = 512;
  const [map, ctx] = canvas(S, S);
  const [orm, o] = canvas(S, S);
  ctx.fillStyle = "#0e343c";
  ctx.fillRect(0, 0, S, S);
  o.fillStyle = "rgb(0,205,0)";
  o.fillRect(0, 0, S, S);
  const R = 64;
  const step = R / 2;
  const gold = "#b98f4a";
  for (let j = -2; j <= S / step + 2; j++) {
    const y = j * step;
    for (let i = -1; i <= S / (2 * R) + 1; i++) {
      const x = i * 2 * R + (((j % 2) + 2) % 2) * R;
      const fill = ctx.createRadialGradient(x, y, 4, x, y, R);
      fill.addColorStop(0, "#14464e");
      fill.addColorStop(1, "#0b2c34");
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, R, Math.PI, 0);
      ctx.fill();
      o.fillStyle = "rgb(0,205,0)";
      o.beginPath();
      o.arc(x, y, R, Math.PI, 0);
      o.fill();
      [
        [R - 2, 2.6, 0.95],
        [R * 0.73, 1.4, 0.55],
        [R * 0.47, 1.4, 0.42],
        [R * 0.2, 2, 0.75],
      ].forEach(([r, w, a]) => {
        ctx.globalAlpha = a;
        ctx.strokeStyle = gold;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI, 0);
        ctx.stroke();
        ctx.globalAlpha = 1;
        o.strokeStyle = `rgba(0,100,200,${a})`;
        o.lineWidth = w;
        o.beginPath();
        o.arc(x, y, r, Math.PI, 0);
        o.stroke();
      });
    }
  }
  grain(ctx, 16, 3);
  return { map: texture(map, { metres: 0.62 }), orm: texture(orm, { metres: 0.62, color: false }) };
}

type MetalSpec = { base: RGB; patina: RGB; amount: number; rough: number; metal: number; seed: number; brush?: number };

function metal({ base, patina, amount, rough, metal: m, seed, brush = 1 }: MetalSpec): Surface {
  const S = 512;
  const blot = noise(S, S, 5, 5, 5, seed);
  const streak = noise(S, S, 4, 160, 2, seed + 1);
  const speck = noise(S, S, 90, 90, 1, seed + 2);
  const [orm, rctx] = canvas(S, S);
  const data = rctx.createImageData(S, S);
  const [map] = pixels(S, S, (_x, _y, i, out) => {
    const p = Math.max(0, Math.min(1, (blot[i] - 0.5) * 4 * amount + amount - 0.35));
    const c = mix(base, patina, p);
    const shade = 1 + (streak[i] - 0.5) * 0.26 * brush + (speck[i] - 0.5) * 0.12;
    out[0] = c[0] * shade;
    out[1] = c[1] * shade;
    out[2] = c[2] * shade;
    data.data[i * 4 + 1] = 255 * Math.min(1, rough + p * 0.35 + (streak[i] - 0.5) * 0.18);
    data.data[i * 4 + 2] = 255 * m * (1 - p * 0.6);
    data.data[i * 4 + 3] = 255;
  });
  rctx.putImageData(data, 0, 0);
  return { map: texture(map, { metres: 0.5 }), orm: texture(orm, { metres: 0.5, color: false }) };
}

function velvet(base: RGB, seed: number): Surface {
  const S = 512;
  const crush = noise(S, S, 6, 6, 4, seed);
  const pile = noise(S, S, 200, 200, 1, seed + 1);
  const [map] = pixels(S, S, (_x, _y, i, out) => {
    const shade = 0.72 + crush[i] * 0.55 + (pile[i] - 0.5) * 0.35;
    out[0] = base[0] * shade;
    out[1] = base[1] * shade;
    out[2] = base[2] * shade;
  });
  return { map: texture(map, { metres: 0.7 }) };
}

function weave(base: RGB, seed: number, metres = 0.25, pitch = 4, strength = 0.14): Surface {
  const S = 512;
  const slub = noise(S, S, 6, 90, 3, seed);
  const cross = noise(S, S, 90, 6, 3, seed + 1);
  const [map] = pixels(S, S, (x, y, i, out) => {
    const over = ((x / pitch) | 0) % 2 === ((y / pitch) | 0) % 2;
    const shade = 1 + (over ? strength : -strength) * 0.6 + (slub[i] - 0.5) * 0.28 + (cross[i] - 0.5) * 0.2;
    out[0] = base[0] * shade;
    out[1] = base[1] * shade;
    out[2] = base[2] * shade;
  });
  return { map: texture(map, { metres }) };
}

function knit(): Surface {
  const S = 512;
  const [map, ctx] = canvas(S, S);
  const W = 32;
  const H = 32;
  ctx.fillStyle = "#123c44";
  ctx.fillRect(0, 0, S, S);
  const rand = random(19);
  for (let row = -1; row <= S / H; row++) {
    const stripe = row % 8 === 2 || row % 8 === 3;
    for (let col = -1; col <= S / W; col++) {
      const x = col * W + W / 2;
      const y = row * H + H / 2;
      const tint = rand() * 18;
      ctx.fillStyle = stripe ? `rgb(${190 + tint},${170 + tint},${128 + tint})` : `rgb(${26 + tint},${82 + tint},${90 + tint})`;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + side * 7, y, 6.5, 18, side * -0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  grain(ctx, 34, 21);
  return { map: texture(map, { metres: 0.24 }) };
}

function plain(base: RGB, variation: number, seed: number, metres = 0.5, cells = 8): Surface {
  const S = 256;
  const blot = noise(S, S, cells, cells, 5, seed);
  const [map] = pixels(S, S, (_x, _y, i, out) => {
    const shade = 1 + (blot[i] - 0.5) * variation;
    out[0] = base[0] * shade;
    out[1] = base[1] * shade;
    out[2] = base[2] * shade;
  });
  return { map: texture(map, { metres }) };
}

function leather(): Surface {
  const S = 512;
  const cells = noise(S, S, 70, 70, 2, 31);
  const wear = noise(S, S, 4, 4, 5, 32);
  const [map] = pixels(S, S, (_x, _y, i, out) => {
    const crease = Math.abs(cells[i] - 0.5) < 0.035 ? 0.7 : 1;
    const shade = (0.78 + wear[i] * 0.5) * crease;
    out[0] = 96 * shade;
    out[1] = 40 * shade;
    out[2] = 22 * shade;
  });
  return { map: texture(map, { metres: 0.3 }) };
}

function rope(): Surface {
  const [map] = pixels(128, 128, (x, y, _i, out) => {
    const twist = Math.sin(((x * 4) / 128 + (y * 3) / 128) * Math.PI * 2);
    const shade = 0.72 + 0.36 * Math.pow(Math.abs(twist), 0.6) + ((x * 37 + y * 11) % 13) / 90;
    out[0] = 158 * shade;
    out[1] = 118 * shade;
    out[2] = 62 * shade;
  });
  return { map: texture(map, { metres: [0.05, 0.2] }) };
}

/** Blue-and-white china with a shoal swimming round it. */
function porcelain(): Surface {
  const W = 256;
  const H = 400;
  const [map, ctx] = canvas(W, H);
  ctx.fillStyle = "#e4e8ea";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#22418c";
  ctx.fillStyle = "#22418c";
  wrapped(ctx, () => {
    for (const y of [96, 232]) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = -4; x <= W + 4; x += 4) ctx.lineTo(x, y + Math.sin((x / W) * Math.PI * 8) * 5);
      ctx.stroke();
    }
    for (const [x, y] of [
      [54, 150],
      [182, 178],
    ]) {
      ctx.beginPath();
      ctx.ellipse(x, y, 30, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 28, y);
      ctx.lineTo(x - 50, y - 15);
      ctx.lineTo(x - 50, y + 15);
      ctx.fill();
      ctx.fillStyle = "#e4e8ea";
      ctx.beginPath();
      ctx.arc(x + 17, y - 3, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#22418c";
    }
  });
  return { map: texture(map, { metres: [0.16, 0.25] }) };
}

/** Amber jelly with darker canals, used by every bare lamp. */
function lampGlass(): Surface {
  const [map] = pixels(128, 256, (x, y, _i, out) => {
    const vein = Math.pow(Math.abs(Math.sin((x / 128) * Math.PI)), 18);
    const freckle = ((x * 53 + y * 97) % 101) / 101 > 0.93 ? 0.8 : 1;
    const shade = (0.8 + 0.2 * Math.sin((y / 256) * Math.PI * 2)) * freckle;
    out[0] = 255 * shade;
    out[1] = (196 - vein * 90) * shade;
    out[2] = (128 - vein * 80) * shade;
  });
  return { map: texture(map, { metres: [0.047, 0.2] }) };
}

function lampShade(): Surface {
  const slub = noise(256, 256, 30, 30, 3, 41);
  const [map] = pixels(256, 256, (x, _y, i, out) => {
    const pleat = Math.abs(((x / 256) * 4) % 1 - 0.5) * 2;
    const shade = 0.66 + pleat * 0.34 + (slub[i] - 0.5) * 0.2;
    out[0] = 246 * shade;
    out[1] = 200 * shade;
    out[2] = 134 * shade;
  });
  return { map: texture(map, { metres: 0.1 }) };
}

function bookCloth(base: RGB, seed: number): Surface {
  return weave(base, seed, 0.12, 3, 0.16);
}

/** Nine rows of the recipe book, so loading can report progress between them. */
export const SURFACES: Record<string, () => Surface> = {
  floor: parquet,
  wood: () => walnut([40, 20, 11], [96, 52, 27], [142, 90, 48], 101),
  wood_panel: () => walnut([33, 17, 10], [78, 42, 23], [116, 70, 39], 111, 9),
  beam: () => walnut([24, 13, 8], [55, 31, 18], [90, 56, 33], 121, 17),
  wallpaper,
  reveal: () => metal({ base: [132, 112, 66], patina: [48, 98, 90], amount: 0.95, rough: 0.4, metal: 0.65, seed: 51, brush: 0.4 }),
  brass: () => metal({ base: [214, 170, 92], patina: [120, 92, 48], amount: 0.34, rough: 0.24, metal: 1, seed: 61 }),
  bronze: () => metal({ base: [150, 110, 66], patina: [62, 70, 52], amount: 0.5, rough: 0.38, metal: 0.95, seed: 71 }),
  copper: () => metal({ base: [200, 116, 78], patina: [62, 122, 104], amount: 0.45, rough: 0.3, metal: 0.95, seed: 81 }),
  iron: () => metal({ base: [66, 66, 72], patina: [86, 52, 34], amount: 0.3, rough: 0.5, metal: 0.85, seed: 91, brush: 0.5 }),
  velvet_green: () => velvet([16, 80, 64], 131),
  velvet_red: () => velvet([122, 16, 27], 141),
  linen: () => weave([214, 202, 178], 151),
  duvet: () => weave([206, 188, 152], 161, 0.34, 5, 0.09),
  blanket: knit,
  paper: () => plain([210, 188, 142], 0.34, 171),
  leather,
  ivory: () => plain([226, 210, 172], 0.16, 181, 0.2, 3),
  button_red: () => plain([172, 8, 10], 0.1, 191, 0.2),
  black: () => plain([24, 21, 23], 0.3, 201),
  porcelain,
  rope,
  book0: () => bookCloth([104, 24, 27], 211),
  book1: () => bookCloth([22, 70, 52], 221),
  book2: () => bookCloth([26, 42, 92], 231),
  book3: () => bookCloth([156, 106, 38], 241),
  book4: () => bookCloth([84, 68, 52], 251),
  lamp_glass: lampGlass,
  lamp_shade: lampShade,
  lamp_green: () => plain([26, 128, 82], 0.25, 261, 0.3, 3),
};
