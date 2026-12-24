// Decides what is on screen for one output frame.
import type { Clip, ProjectData, Title, TransitionType } from './model.ts';
import { clamp, clipDuration, clipEnd, fadeEnvelope, frameAt, keyframeValue, sortByStart, sourceTimeAt } from './time.ts';

export interface VisualLayer {
  clip: Clip;
  role: 'main' | 'overlay';
  /** Seconds since the clip started (may be slightly outside it during a transition). */
  local: number;
  /** Source position in seconds. */
  sourceTime: number;
  opacity: number;
}

export type MainLayer =
  | { kind: 'single'; layer: VisualLayer }
  | { kind: 'transition'; type: TransitionType; progress: number; from: VisualLayer; to: VisualLayer };

export interface TitleLayer {
  title: Title;
  /** Seconds since the title appeared. */
  local: number;
  duration: number;
}

export interface FrameLayers {
  time: number;
  main: MainLayer | null;
  overlays: VisualLayer[];
  titles: TitleLayer[];
}

export interface TransitionWindow {
  from: Clip;
  to: Clip;
  type: TransitionType;
  /** Cut position in seconds and total length of the transition. */
  cut: number;
  duration: number;
  frameFrom: number;
  frameTo: number;
}

/** Two main-track clips count as touching when the gap is below 1.5 frames. */
export function areAdjacent(a: Clip, b: Clip, fps: number): boolean {
  return Math.abs(clipEnd(a) - b.start) <= 1.5 / fps;
}

export function transitionWindows(p: ProjectData): TransitionWindow[] {
  const clips = sortByStart(p.clips);
  const out: TransitionWindow[] = [];
  for (let i = 1; i < clips.length; i++) {
    const to = clips[i];
    const from = clips[i - 1];
    const tr = to.transition;
    if (!tr || !(tr.duration > 0) || !areAdjacent(from, to, p.fps)) continue;
    const duration = Math.min(tr.duration, clipDuration(from), clipDuration(to));
    const cut = frameAt(to.start, p.fps) / p.fps;
    const frameFrom = frameAt(cut - duration / 2, p.fps);
    const frameTo = frameAt(cut + duration / 2, p.fps);
    if (frameTo <= frameFrom) continue;
    out.push({ from, to, type: tr.type, cut, duration, frameFrom, frameTo });
  }
  return out;
}

function visualLayer(clip: Clip, role: 'main' | 'overlay', time: number): VisualLayer {
  const duration = clipDuration(clip);
  const local = time - clip.start;
  const inside = clamp(local, 0, duration);
  let opacity = clip.opacity ?? 1;
  opacity = keyframeValue(clip.keyframes?.opacity, inside, opacity);
  opacity *= fadeEnvelope(inside, duration, clip.fadeIn, clip.fadeOut);
  return {
    clip,
    role,
    local,
    sourceTime: sourceTimeAt(clip, time),
    opacity: clamp(opacity, 0, 1),
  };
}

export function isTrackHidden(p: ProjectData, key: string): boolean {
  return !!p.tracks?.[key]?.hidden;
}

export function composeFrame(p: ProjectData, frame: number, windows = transitionWindows(p)): FrameLayers {
  const fps = p.fps;
  const time = frame / fps;
  let main: MainLayer | null = null;

  if (!isTrackHidden(p, 'main')) {
    const win = windows.find((w) => frame >= w.frameFrom && frame < w.frameTo);
    if (win) {
      main = {
        kind: 'transition',
        type: win.type,
        progress: (frame + 0.5 - win.frameFrom) / (win.frameTo - win.frameFrom),
        from: visualLayer(win.from, 'main', time),
        to: visualLayer(win.to, 'main', time),
      };
    } else {
      for (const clip of p.clips) {
        const a = frameAt(clip.start, fps);
        const b = frameAt(clipEnd(clip), fps);
        if (frame >= a && frame < b) {
          main = { kind: 'single', layer: visualLayer(clip, 'main', time) };
          break;
        }
      }
    }
  }

  const overlays: VisualLayer[] = [];
  for (const clip of p.overlays ?? []) {
    if (isTrackHidden(p, `v${clip.track ?? 1}`)) continue;
    if (frame >= frameAt(clip.start, fps) && frame < frameAt(clipEnd(clip), fps)) {
      overlays.push(visualLayer(clip, 'overlay', time));
    }
  }
  overlays.sort((a, b) => (a.clip.track ?? 1) - (b.clip.track ?? 1) || a.clip.start - b.clip.start);

  const titles: TitleLayer[] = [];
  p.titles.forEach((title) => {
    if (isTrackHidden(p, `t${title.track ?? 0}`)) return;
    if (frame >= frameAt(title.start, fps) && frame < frameAt(title.end, fps)) {
      titles.push({ title, local: Math.max(0, time - title.start), duration: title.end - title.start });
    }
  });
  titles.sort((a, b) => (a.title.track ?? 0) - (b.title.track ?? 0));

  return { time, main, overlays, titles };
}

/** Every visual layer drawn in this frame, bottom to top. */
export function visualLayers(f: FrameLayers): VisualLayer[] {
  const list: VisualLayer[] = [];
  if (f.main) {
    if (f.main.kind === 'single') list.push(f.main.layer);
    else list.push(f.main.from, f.main.to);
  }
  list.push(...f.overlays);
  return list;
}
