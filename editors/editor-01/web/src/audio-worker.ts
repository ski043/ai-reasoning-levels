import { Mixer, SR, type PcmNeed } from '../../shared/audio.ts';
import type { ProjectBody } from '../../shared/types.ts';

// Runs the shared mixer away from the page, so editing never makes the sound stutter.
const SIZE = 1 << 18, cache = new Map<string, { d: Int16Array | null; p: Promise<void>; used: number }>(); let clock = 0;
const key = (n: { mediaId: string; denoise: boolean }, i: number) => `${n.mediaId}|${n.denoise ? 1 : 0}|${i}`;
function chunk(n: { mediaId: string; denoise: boolean }, i: number) {
  const k = key(n, i); let c = cache.get(k);
  if (!c) {
    const e = { d: null as Int16Array | null, p: Promise.resolve(), used: 0 }; c = e;
    e.p = fetch(`/api/media/${n.mediaId}/pcm${n.denoise ? '?denoise=1' : ''}`, { headers: { range: `bytes=${i * SIZE * 4}-${(i + 1) * SIZE * 4 - 1}` } })
      .then(async (r) => { if (r.status === 206) e.d = new Int16Array((await r.arrayBuffer().then((b) => b.slice(0, b.byteLength & ~3) as ArrayBuffer)) as ArrayBuffer); else if (r.status === 416 || r.status === 404) e.d = new Int16Array(0); else throw 0; }).catch(() => { cache.delete(k); });
    cache.set(k, e);
    if (cache.size > 220) for (const [q] of [...cache].filter((x) => x[1].d).sort((a, b) => a[1].used - b[1].used).slice(0, 40)) cache.delete(q);
  }
  c.used = ++clock; return c;
}
const load = (needs: PcmNeed[]) => { const ps: Promise<void>[] = []; for (const n of needs) for (let i = Math.floor(n.start / SIZE); i <= Math.floor((n.start + n.count) / SIZE); i++) { const c = chunk(n, i); if (!c.d) ps.push(c.p); } return ps; };

const empty: ProjectBody = { name: '', width: 2, height: 2, fps: 30, clips: [], audio: [], titles: [] };
const mixer = new Mixer(empty, (mediaId, denoise, start, count, L, R) => {
  for (let i = Math.max(0, -start); i < count;) {
    const at = start + i, ci = Math.floor(at / SIZE), o = at - ci * SIZE, n = Math.min(count - i, SIZE - o), d = cache.get(key({ mediaId, denoise }, ci))?.d;
    if (d) { const m = Math.min(n, (d.length >> 1) - o); for (let k = 0; k < m; k++) { L[i + k] = d[(o + k) * 2] / 32768; R[i + k] = d[(o + k) * 2 + 1] / 32768; } }
    i += n;
  }
});
let run = 0, chain = Promise.resolve();
onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'project') chain = chain.then(() => mixer.setProject(m.project));
  if (m.type === 'warm') load(mixer.needs(m.sample, SR));
  if (m.type === 'seek') { run = m.run; chain = chain.then(() => mixer.seek(m.sample)); }
  if (m.type === 'block') chain = chain.then(async () => {
    if (m.run !== run) return;
    const missing = load(mixer.needs(mixer.pos, m.n)); load(mixer.needs(mixer.pos + m.n, SR * 4));
    if (missing.length) await Promise.race([Promise.all(missing), new Promise((r) => setTimeout(r, m.first ? 1500 : 250))]);
    if (m.run !== run) return;
    const [L, R] = mixer.render(m.n); (postMessage as any)({ run: m.run, L, R }, [L.buffer, R.buffer]);
  });
};
