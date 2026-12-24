// Synthesises the built-in sound effects, so they are original and license-free.
import fs from 'node:fs';
import path from 'node:path';

const RATE = 48000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/** State-variable filter, usable as low/band/high pass with a moving cutoff. */
function svf() {
  let low = 0;
  let band = 0;
  return (x, freq, q, mode = 'band') => {
    const f = 2 * Math.sin((Math.PI * Math.min(freq, RATE / 6)) / RATE);
    low += f * band;
    const high = x - low - band / q;
    band += f * high;
    return mode === 'low' ? low : mode === 'high' ? high : band;
  };
}

const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));
const sine = (f, t) => Math.sin(2 * Math.PI * f * t);

function render(seconds, fn) {
  const n = Math.round(seconds * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  fn(left, right, n);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const gain = peak > 0 ? 0.85 / peak : 1;
  const fade = Math.min(n, Math.round(0.005 * RATE));
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, (n - i) / fade) * gain;
    left[i] *= k;
    right[i] *= k;
  }
  return [left, right];
}

function each(fn) {
  return (l, r, n) => {
    for (let i = 0; i < n; i++) {
      const [a, b] = fn(i / RATE, i);
      l[i] = a;
      r[i] = b ?? a;
    }
  };
}

const effects = {
  whoosh: () => {
    const nl = rng(1);
    const nr = rng(2);
    const fl = svf();
    const fr = svf();
    return render(0.9, each((t) => {
      const e = Math.sin((Math.PI * Math.min(t, 0.9)) / 0.9) ** 2;
      const freq = 250 + 3600 * Math.sin((Math.PI * t) / 0.9) ** 3;
      const pan = t / 0.9;
      return [fl(nl(), freq, 1.6) * e * (1 - pan * 0.6), fr(nr(), freq * 1.07, 1.6) * e * (0.4 + pan * 0.6)];
    }));
  },
  swipe: () => {
    const n = rng(3);
    const f = svf();
    return render(0.35, each((t) => {
      const e = env(t, 0.04, 0.07);
      return [f(n(), 1500 + 9000 * t, 0.9, 'high') * e];
    }));
  },
  pop: () =>
    render(0.18, each((t) => {
      const f = 420 + 900 * Math.exp(-t / 0.012);
      return [sine(f, t) * env(t, 0.002, 0.04)];
    })),
  click: () => {
    const n = rng(4);
    return render(0.06, each((t) => [(sine(2200, t) * 0.6 + n() * 0.5) * env(t, 0.0005, 0.006)]));
  },
  ding: () =>
    render(1.6, each((t) => {
      const e = env(t, 0.002, 0.42);
      const v = (sine(1318.5, t) + 0.5 * sine(2637, t) * Math.exp(-t * 3) + 0.25 * sine(3951, t) * Math.exp(-t * 6)) * e;
      return [v, v * 0.92 + 0.08 * sine(1322, t) * e];
    })),
  notification: () =>
    render(0.75, each((t) => {
      const a = t < 0.14 ? sine(880, t) * env(t, 0.004, 0.09) : 0;
      const b = t >= 0.12 ? sine(1174.7, t - 0.12) * env(t - 0.12, 0.004, 0.18) : 0;
      return [a + b];
    })),
  success: () =>
    render(1.1, each((t) => {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      let v = 0;
      notes.forEach((f, i) => {
        const at = i * 0.09;
        if (t >= at) v += (sine(f, t - at) + 0.3 * sine(2 * f, t - at)) * env(t - at, 0.004, i === 3 ? 0.35 : 0.12);
      });
      return [v];
    })),
  buzzer: () =>
    render(0.6, each((t) => {
      const sq = Math.sign(sine(110, t)) * 0.5 + Math.sign(sine(116, t)) * 0.5;
      return [sq * (t < 0.55 ? 1 : (0.6 - t) / 0.05)];
    })),
  riser: () => {
    const n = rng(5);
    const f = svf();
    return render(2.4, each((t) => {
      const x = t / 2.4;
      const tone = sine(180 + 700 * x * x, t) * 0.4 + sine(2 * (180 + 700 * x * x), t) * 0.15;
      return [(f(n(), 300 + 7000 * x * x, 2.5) * 0.8 + tone) * x * x];
    }));
  },
  impact: () => {
    const n = rng(6);
    const f = svf();
    return render(1.6, each((t) => {
      const boom = sine(48 + 70 * Math.exp(-t / 0.05), t) * env(t, 0.002, 0.45);
      const hit = f(n(), 900, 0.7, 'low') * env(t, 0.001, 0.09);
      return [boom + hit * 0.9];
    }));
  },
  drop: () =>
    render(1.3, each((t) => [sine(220 * Math.pow(0.12, t / 1.3), t) * env(t, 0.01, 0.6)])),
  shutter: () => {
    const n = rng(7);
    const f = svf();
    return render(0.22, each((t) => {
      const a = env(t, 0.0008, 0.012);
      const b = t > 0.085 ? env(t - 0.085, 0.0008, 0.02) : 0;
      return [f(n(), 3200, 0.8, 'band') * (a + b * 0.8)];
    }));
  },
  typing: () => {
    const n = rng(8);
    const f = svf();
    const strokes = [0, 0.11, 0.19, 0.33, 0.41, 0.52, 0.6, 0.74, 0.86, 0.93, 1.06, 1.17];
    return render(1.3, each((t) => {
      let e = 0;
      for (const s of strokes) if (t >= s && t < s + 0.05) e += env(t - s, 0.0008, 0.008);
      return [f(n(), 2600, 1.2) * e];
    }));
  },
  sparkle: () =>
    render(1.4, each((t) => {
      const notes = [2093, 2637, 3136, 4186, 3520, 2794, 4699];
      let l = 0;
      let r = 0;
      notes.forEach((f, i) => {
        const at = i * 0.075;
        if (t >= at) {
          const v = sine(f, t - at) * env(t - at, 0.003, 0.16);
          if (i % 2) r += v;
          else l += v;
        }
      });
      return [l + r * 0.35, r + l * 0.35];
    })),
};

export const EFFECT_NAMES = {
  whoosh: 'Whoosh',
  swipe: 'Swipe',
  pop: 'Pop',
  click: 'Click',
  ding: 'Ding',
  notification: 'Notification',
  success: 'Success',
  buzzer: 'Wrong Buzzer',
  riser: 'Riser',
  impact: 'Impact',
  drop: 'Bass Drop',
  shutter: 'Camera Shutter',
  typing: 'Keyboard Typing',
  sparkle: 'Sparkle',
};

function wav([left, right]) {
  const n = left.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
  }
  return buf;
}

export function writeSoundEffects(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const list = [];
  for (const [id, make] of Object.entries(effects)) {
    const data = make();
    fs.writeFileSync(path.join(dir, `${id}.wav`), wav(data));
    list.push({ id, name: EFFECT_NAMES[id], duration: Math.round((data[0].length / RATE) * 100) / 100 });
  }
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(list));
  console.log(`sound effects: ${list.length}`);
}
