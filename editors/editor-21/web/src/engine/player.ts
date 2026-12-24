// The preview: draws the frame under the playhead with the shared compositor and keeps time.

import { type Layer, type MediaLayer, type TextLayer, describeFrame } from '../../../shared/evaluate.ts';
import { type Project, frameCount, projectDuration } from '../../../shared/model.ts';
import { Renderer } from '../../../shared/renderer.ts';
import { useEditor } from '../state/editor.ts';
import { useTransport } from '../state/transport.ts';
import { AudioEngine } from './audio.ts';
import { Pictures } from './pictures.ts';
import { textEngine, onFontsLoaded } from './text.ts';

export const audioEngine = new AudioEngine();

function mediaLayers(layers: Layer[]): MediaLayer[] {
  const out: MediaLayer[] = [];
  for (const l of layers) {
    if (l.kind === 'media') out.push(l);
    else if (l.kind === 'transition') {
      if (l.from) out.push(l.from);
      if (l.to) out.push(l.to);
    }
  }
  return out;
}

export class Player {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private renderer!: Renderer;
  private pictures!: Pictures;
  private raf = 0;
  private cssWidth = 640;
  private cssHeight = 360;
  private unsubscribe: (() => void)[] = [];
  private exact = false;
  private clock: { at: number; time: number } | null = null;
  private scrubAt = 0;
  /** Size of the picture inside the canvas element, for the overlay. */
  onLayout: () => void = () => {};
  /** Called when a frame is on screen. */
  onDraw: () => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser cannot draw the preview (WebGL2 is not available).');
    this.gl = gl;
    this.build();
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restored);

    this.unsubscribe.push(
      useEditor.subscribe((s, b) => {
        if (s.project !== b.project || s.media !== b.media) {
          if (s.project) audioEngine.setProject(s.project, s.mediaMap);
          if (s.media !== b.media) this.pictures.forget(new Set(s.media.map((m) => m.id)));
          const t = useTransport.getState();
          if (s.project && t.time > frameCount(s.project) / s.project.fps) t.seek(frameCount(s.project) / s.project.fps);
          this.invalidate();
        }
      }),
      useTransport.subscribe((s, b) => {
        if (s.playing !== b.playing || (s.playing && s.rate !== b.rate)) this.playState();
        else if (s.time !== b.time && !s.playing) {
          if (s.scrubbing && performance.now() - this.scrubAt > 70) {
            this.scrubAt = performance.now();
            void audioEngine.scrub(s.time);
          }
          this.invalidate();
        }
      }),
      onFontsLoaded(() => this.invalidate()),
    );
    const s = useEditor.getState();
    if (s.project) audioEngine.setProject(s.project, s.mediaMap);
    this.invalidate();
  }

  private build(): void {
    this.renderer = new Renderer(this.gl, textEngine);
    this.pictures = new Pictures(this.renderer, this.gl, () => this.invalidate());
  }

  private lost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  };
  private restored = () => {
    this.build();
    this.invalidate();
  };

  resize(cssWidth: number, cssHeight: number): void {
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.invalidate();
  }

  private fit(p: Project): { css: [number, number]; pixels: [number, number] } {
    const s = Math.min(this.cssWidth / p.width, this.cssHeight / p.height);
    const css: [number, number] = [Math.max(1, Math.floor(p.width * s)), Math.max(1, Math.floor(p.height * s))];
    // Never render more than the export would. Both sides come from one factor, so that at full
    // size the preview has exactly the pixels of the video.
    const scale = Math.min(1, s * (window.devicePixelRatio || 1));
    return { css, pixels: [Math.max(2, Math.round(p.width * scale)), Math.max(2, Math.round(p.height * scale))] };
  }

  invalidate(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private playState(): void {
    const t = useTransport.getState();
    const p = useEditor.getState().project;
    if (!p) return;
    if (t.playing) {
      const loop = this.loopRange(p);
      if (t.rate > 0) {
        this.clock = null;
        void audioEngine.start(t.time, t.rate, loop);
      } else {
        audioEngine.stop();
        this.clock = { at: performance.now(), time: t.time };
      }
    } else {
      audioEngine.stop();
      this.clock = null;
      void audioEngine.prime(t.time);
    }
    this.invalidate();
  }

  /** Loop playback covers the selection if there is one, otherwise everything. */
  private loopRange(p: Project): [number, number] | null {
    if (!useEditor.getState().view.loop) return null;
    const { selection } = useEditor.getState();
    let lo = Infinity;
    let hi = 0;
    const all = [...p.clips, ...(p.overlays ?? []), ...p.audio];
    for (const r of selection) {
      const c = all.find((x) => x.id === r.id);
      if (c) (lo = Math.min(lo, c.start)), (hi = Math.max(hi, c.start + (c.out - c.in) / (c.speed ?? 1)));
      const t = [...p.titles, ...(p.shapes ?? [])].find((x) => x.id === r.id);
      if (t) (lo = Math.min(lo, t.start)), (hi = Math.max(hi, t.end));
    }
    if (hi <= lo) (lo = 0), (hi = frameCount(p) / p.fps);
    return [lo, hi];
  }

  private advance(p: Project): number {
    const t = useTransport.getState();
    let time: number | null;
    if (t.rate > 0) time = audioEngine.time();
    else time = this.clock!.time + ((performance.now() - this.clock!.at) / 1000) * t.rate;
    if (time === null) return t.time;
    const total = frameCount(p) / p.fps;
    if (t.rate > 0 && time >= total - 1e-4 && !useEditor.getState().view.loop) {
      const last = Math.max(0, frameCount(p) - 1) / p.fps;
      useTransport.setState({ playing: false, rate: 1, time: last });
      return last;
    }
    if (t.rate < 0 && time <= 0) {
      useTransport.setState({ playing: false, rate: 1, time: 0 });
      return 0;
    }
    useTransport.setState({ time });
    return time;
  }

  private frame = () => {
    this.raf = 0;
    const { project, mediaMap } = useEditor.getState();
    if (!project) {
      this.gl.clearColor(0, 0, 0, 1);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      return;
    }
    const playing = useTransport.getState().playing;
    const time = playing ? this.advance(project) : useTransport.getState().time;
    this.draw(project, time);

    if (playing) {
      // Get ready for what comes in the next moments.
      const rate = useTransport.getState().rate;
      for (const ahead of [0.25, 0.7]) {
        const t = time + ahead * rate;
        if (t >= 0) this.pictures.warm(mediaLayers(describeFrame(project, Math.floor(t * project.fps) / project.fps, mediaMap).layers), mediaMap);
      }
      this.pictures.sweep();
      this.invalidate();
    } else void this.exact;
  };

  private draw(project: Project, time: number): void {
    const { mediaMap } = useEditor.getState();
    const { css, pixels } = this.fit(project);
    if (this.canvas.width !== pixels[0] || this.canvas.height !== pixels[1] || this.canvas.style.width !== `${css[0]}px`) {
      this.canvas.width = pixels[0];
      this.canvas.height = pixels[1];
      this.canvas.style.width = `${css[0]}px`;
      this.canvas.style.height = `${css[1]}px`;
      this.onLayout();
    }
    this.renderer.resize(pixels[0], pixels[1], project.width, project.height);

    const total = frameCount(project);
    // Parked at the very end, show the last frame rather than black.
    const index = Math.min(Math.floor(time * project.fps + 1e-4), Math.max(0, total - 1));
    const frame = describeFrame(project, index / project.fps, mediaMap);
    const reversed = new Set([...project.clips, ...(project.overlays ?? [])].filter((c) => c.reversed).map((c) => c.id));
    const playingBackwards = useTransport.getState().playing && useTransport.getState().rate < 0;
    const { textures, exact } = this.pictures.prepare(mediaLayers(frame.layers), mediaMap, (key) => reversed.has(key) !== playingBackwards);
    this.exact = exact;
    const texts = frame.layers.filter((l): l is TextLayer => l.kind === 'text');
    if (texts.length) void textEngine.prepare(texts.map((l) => l.spec));
    this.renderer.render(frame, (l) => textures.get(l) ?? null, index);
    this.renderer.present(pixels[0], pixels[1]);
    this.onDraw();
  }

  /** True when what is on screen is exactly the frame at the playhead. */
  get settled(): boolean {
    return this.exact && !this.raf;
  }

  get duration(): number {
    const p = useEditor.getState().project;
    return p ? projectDuration(p) : 0;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    for (const u of this.unsubscribe) u();
    audioEngine.stop();
    this.pictures.dispose();
    this.renderer.dispose();
  }
}
