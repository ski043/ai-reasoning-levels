// Runs in the browser: the real player and store without the rest of the interface, plus measuring tools.
import { drawStill, engineStats, grabFrame, player } from '../../src/client/engine/index';
import * as session from '../../src/client/state/session';
import * as store from '../../src/client/state/store';

const canvas = document.querySelector('canvas')!;
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reads the number that the barcode fixtures show in their lower half, inside a part of the canvas. */
const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
small.canvas.width = 64; small.canvas.height = 4;
function code(area = { x: 0, y: 0, w: 1, h: 1 }): number {
  const { width: W, height: H } = canvas;
  small.drawImage(canvas, area.x * W, (area.y + area.h * 0.7) * H, area.w * W, area.h * 0.1 * H, 0, 0, 64, 4);
  const d = small.getImageData(0, 0, 64, 4).data;
  let n = 0;
  for (let i = 0; i < 16; i++) if (d[(2 * 64 + i * 4 + 2) * 4] > 128) n |= 1 << i;
  return n;
}
const pixel = (x: number, y: number) => {
  small.drawImage(canvas, x * canvas.width, y * canvas.height, 1, 1, 0, 0, 1, 1);
  return [...small.getImageData(0, 0, 1, 1).data].slice(0, 3);
};

/** Records everything that is sent to the loudspeaker, with the times at which it is heard. */
const tape = { left: [] as Float32Array[], right: [] as Float32Array[], /** Audio time of the first sample. */ time: NaN, ctx: null as AudioContext | null, on: false };
const RECORDER = `registerProcessor('tape', class extends AudioWorkletProcessor {
  process([[l, r]]) { if (l) this.port.postMessage({ time: currentTime, l: l.slice(), r: (r ?? l).slice() }); return true; }
})`;
const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
  if (a[0] instanceof AudioDestinationNode && this.context.audioWorklet && !tape.ctx) {
    const ctx = tape.ctx = this.context as AudioContext;
    void ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([RECORDER], { type: 'text/javascript' }))).then(() => {
      const node = new AudioWorkletNode(ctx, 'tape', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
      node.port.onmessage = ({ data }) => {
        if (!tape.on) return;
        if (!tape.left.length) tape.time = data.time;
        tape.left.push(data.l); tape.right.push(data.r);
      };
      connect.call(this, node);
    });
  }
  return connect.apply(this, a);
} as typeof AudioNode.prototype.connect;

const joined = (parts: Float32Array[]) => { const all = new Float32Array(parts.length * 128); parts.forEach((p, i) => all.set(p, i * 128)); return all; };
function base64(a: Float32Array): string {
  const bytes = new Uint8Array(a.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const startTape = () => { tape.left = []; tape.right = []; tape.on = true; };
/** `heardAt`: performance.now() when the first sample came out of the loudspeaker. */
function stopTape() {
  tape.on = false;
  const { contextTime, performanceTime } = tape.ctx!.getOutputTimestamp();
  return { left: base64(joined(tape.left)), right: base64(joined(tape.right)), heardAt: performanceTime! + (tape.time - contextTime!) * 1000 };
}

/** Seeks and waits until the exact picture is there. Returns ms. */
async function go(n: number, opts?: { scrub?: boolean }): Promise<number> {
  const t = performance.now();
  player.seek(n, opts);
  await player.settled();
  return performance.now() - t;
}

/** Plays for a while and notes what was on screen in every refresh. */
async function watch(ms: number, o: { rate?: number; area?: Parameters<typeof code>[0]; read?: boolean } = {}) {
  const seen: { t: number; frame: number; code: number; buffering: boolean }[] = [];
  const begin = performance.now();
  player.play(o.rate);
  while (performance.now() - begin < ms && player.state.playing) {
    await frame();
    // After the player's own turn in the same refresh.
    await Promise.resolve();
    seen.push({ t: performance.now() - begin, frame: player.state.frame, code: o.read === false ? 0 : code(o.area), buffering: player.state.buffering });
  }
  return seen.map((s) => ({ ...s, at: begin + s.t }));
}

Object.assign(window, { player, store, session, engineStats, grabFrame, drawStill, canvas, code, pixel, go, watch, wait, frame, startTape, stopTape, ready: true });
