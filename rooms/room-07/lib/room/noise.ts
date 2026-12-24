/** Samples per second of everything that can be heard. */
export const RATE = 48_000;
/** Seconds at the end of a noise that its start already contains. */
export const JOIN = 0.05;

export type Noises = { white: AudioBuffer; brown: AudioBuffer; dust: AudioBuffer; small: AudioBuffer; large: AudioBuffer };

const buffer = (seconds: number, numberOfChannels: number) => new AudioBuffer({ length: Math.floor(seconds * RATE), numberOfChannels, sampleRate: RATE });

/** Calculates the raw material of all sounds. This takes a moment, so it is done before the guest is let in. */
export function noises(): Noises {
  return { white: noise(3, false), brown: noise(9, true), dust: dust(), small: space(1.5, 5.2, 0.45), large: space(6.5, 1.15, 0.12) };
}

function noise(seconds: number, brown: boolean): AudioBuffer {
  const b = buffer(seconds, 1);
  const d = b.getChannelData(0);
  const n = d.length;
  let low = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    low = (low + 0.02 * w) / 1.02;
    d[i] = brown ? low * 3.4 : w;
  }
  // The start fades in over what follows the end of the loop, so the join cannot be heard.
  const fade = Math.floor(JOIN * RATE);
  for (let i = 0; i < fade; i++) d[i] = d[i] * (i / fade) + d[n - fade + i] * (1 - i / fade);
  return b;
}

/** The echo of a space: seconds, how quickly it fades, how bright it stays. */
function space(seconds: number, decay: number, bright: number): AudioBuffer {
  const b = buffer(seconds, 2);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let low = 0;
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / RATE;
      const k = bright * Math.exp(-t * 0.9);
      low += (Math.random() * 2 - 1 - low) * Math.max(k, 0.015);
      d[i] = low * Math.exp(-t * decay) * Math.min(1, t / 0.012);
      sum += d[i] * d[i];
    }
    const level = 1 / Math.sqrt(sum);
    for (let i = 0; i < d.length; i++) d[i] *= level;
  }
  return b;
}

/** Five turns of an old record without its music. */
function dust(): AudioBuffer {
  const turn = 60 / 78;
  const b = buffer(turn * 5, 1);
  const d = b.getChannelData(0);
  const n = d.length;
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * 0.018;
  for (let k = 0; k < 130; k++) {
    const at = Math.floor(Math.random() * (n - 60));
    const v = Math.random() ** 4 * 0.5;
    for (let i = 0; i < 40; i++) d[at + i] += v * Math.exp(-i / 6) * (Math.random() * 2 - 1);
  }
  // One scratch that comes round with every turn.
  for (let r = 0; r < 5; r++) for (let i = 0; i < 60; i++) d[Math.floor((r + 0.4) * RATE * turn) + i] += 0.28 * Math.exp(-i / 9) * (Math.random() * 2 - 1);
  return b;
}
