import { useEffect, useRef } from 'react';
import type { Clip, Graphic, MediaInfo, Project, Title } from '../../../shared/model.ts';
import { compile, planFrame, SceneRenderer, type Plan } from '../../../shared/scene.ts';
import { blank } from '../store.ts';
import { ColorPass } from '../player/gl.ts';
import { browserEnv, loadFonts } from '../player/player.ts';

// Small live pictures of presets. They are drawn by the same code as the preview and the export.
const env = browserEnv(); let pass: ColorPass | null = null;
export const TW = 216, TH = 122;

function card(a: string, b: string, ink: string, letter: string) { const c = document.createElement('canvas'); c.width = 432; c.height = 244; const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 432, 244); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, 432, 244); x.fillStyle = ink; x.font = '700 120px "Hanken Grotesk"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(letter, 216, 130); return c; }
let cards: [HTMLCanvasElement, HTMLCanvasElement] | null = null; const cardsOf = () => (cards ??= [card('#3f6b74', '#27474e', '#a9cdd2', 'A'), card('#c98f35', '#8d5c1b', '#ffe3ad', 'B')]);
const M = (id: string): MediaInfo => ({ id, name: id, type: 'image', duration: null, width: 432, height: 244, hasAudio: false });

export function TransitionTile({ type }: { type: string }) {
  const ref = useRef<HTMLCanvasElement>(null), raf = useRef(0);
  const draw = (p: number) => { const c = ref.current; if (!c) return; const pr = blank({ width: 432, height: 244 }), s = new SceneRenderer(pr, env, TW, TH), cl = (id: string) => ({ id, mediaId: id, start: 0, in: 0, out: 9, volume: 1, fadeIn: 0, fadeOut: 0 }) as Clip, r = (id: string) => ({ clip: cl(id), media: M(id), main: true, src: 0, local: 1, dur: 9 }); const plan: Plan = { n: 0, time: 0, main: [r('a'), r('b')], trans: { type, p }, overlays: [], texts: [] }; const [A, B] = cardsOf(); s.draw({ canvas: c, ctx: c.getContext('2d')! }, plan, (q) => ({ img: q.clip.id === 'a' ? A : B, width: 432, height: 244 })); };
  useEffect(() => { draw(type === 'dissolve' ? 0.5 : 0.45); return () => cancelAnimationFrame(raf.current); }, [type]);
  const run = () => { cancelAnimationFrame(raf.current); const t0 = performance.now(), f = () => { const t = ((performance.now() - t0) / 900) % 1.5; draw(Math.max(0.001, Math.min(0.999, t))); raf.current = requestAnimationFrame(f); }; f(); };
  return <canvas ref={ref} width={TW} height={TH} onPointerEnter={run} onPointerLeave={() => { cancelAnimationFrame(raf.current); draw(0.45); }} />;
}

/** Titles, shapes and captions; they move while the mouse is over them. */
export function SceneTile({ doc, at = 1, back = 'linear-gradient(140deg,#37444a,#20282b)' }: { doc: Partial<Project> & { titles?: Title[]; graphics?: Graphic[] }; at?: number; back?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), raf = useRef(0);
  const draw = (t: number) => { const c = ref.current; if (!c) return; const p = blank({ width: 1920, height: 1084, background: '#00000000', ...doc }), x = c.getContext('2d')!; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, TW, TH); const s = new SceneRenderer(p, env, TW, TH); s.draw({ canvas: c, ctx: x }, planFrame(compile(p, () => undefined), Math.round(t * 30)), () => null); };
  useEffect(() => { let on = true; draw(at); void loadFonts(blank(doc)).then(() => { if (on) draw(at); }); return () => { on = false; cancelAnimationFrame(raf.current); }; }, [doc, at]);
  const run = () => { cancelAnimationFrame(raf.current); const t0 = performance.now(), len = Math.max(1, ...(doc.titles ?? []).map((t) => t.end), ...(doc.graphics ?? []).map((t) => t.end), ...(doc.captions?.items ?? []).map((t) => t.end)), f = () => { draw(((performance.now() - t0) / 1000) % len); raf.current = requestAnimationFrame(f); }; f(); };
  return <canvas ref={ref} width={TW} height={TH} style={{ background: back }} onPointerEnter={run} onPointerLeave={() => { cancelAnimationFrame(raf.current); draw(at); }} />;
}

export function LookTile({ look, img }: { look: string | null; img: HTMLImageElement | HTMLCanvasElement | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current!, x = c.getContext('2d')!, src = img ?? sample(), iw = (src as any).naturalWidth || src.width, ih = (src as any).naturalHeight || src.height, k = Math.max(TW / iw, TH / ih), put = (i: CanvasImageSource) => x.drawImage(i, (TW - iw * k) / 2, (TH - ih * k) / 2, iw * k, ih * k); pass ??= new ColorPass(); const clip = { look: { id: look, amount: 100 } } as unknown as Clip; if (look && pass.run(src as any, iw, ih, clip, false)) put(pass.canvas as any); else put(src); }, [look, img]);
  return <canvas ref={ref} width={TW} height={TH} />;
}
let smp: HTMLCanvasElement | null = null;
function sample() { if (smp) return smp; const c = document.createElement('canvas'); c.width = 432; c.height = 244; const x = c.getContext('2d')!; let g = x.createLinearGradient(0, 0, 0, 170); g.addColorStop(0, '#5b8fb9'); g.addColorStop(1, '#f1c9a0'); x.fillStyle = g; x.fillRect(0, 0, 432, 244); x.fillStyle = '#fff1cf'; x.beginPath(); x.arc(310, 110, 26, 0, 7); x.fill(); x.fillStyle = '#6f7f77'; x.beginPath(); x.moveTo(0, 170); x.lineTo(120, 70); x.lineTo(210, 150); x.lineTo(290, 100); x.lineTo(432, 180); x.lineTo(432, 244); x.lineTo(0, 244); x.fill(); g = x.createLinearGradient(0, 170, 0, 244); g.addColorStop(0, '#4f7a3f'); g.addColorStop(1, '#24391f'); x.fillStyle = g; x.beginPath(); x.moveTo(0, 190); x.quadraticCurveTo(200, 150, 432, 200); x.lineTo(432, 244); x.lineTo(0, 244); x.fill(); x.fillStyle = '#c0392b'; x.fillRect(86, 168, 34, 26); return (smp = c); }
