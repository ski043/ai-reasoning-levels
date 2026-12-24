/** Keeps every project the editor produces valid, whatever the edit did. */
import type { Media, ProjectData } from '../../shared/types.ts';
import { clamp, itemEnd, itemSpeed } from '../../shared/timeline.ts';

const round = (v: number) => Math.round(v * 1e6) / 1e6;

export function normalize(p: ProjectData, media: Map<string, Media>) {
  const fixItem = (c: any) => {
    const m = media.get(c.mediaId);
    c.start = round(Math.max(0, c.start));
    c.volume = round(clamp(c.volume ?? 1, 0, 2));
    if (m && m.type === 'image') { const len = Math.max(0.04, c.out - c.in); c.in = 0; c.out = len; }
    else if (c.freezeAt != null) { const len = Math.max(0.04, c.out - c.in); c.in = 0; c.out = len; }
    else {
      const max = m?.duration ?? Infinity;
      c.in = clamp(c.in, 0, Math.max(0, max - 0.04));
      c.out = clamp(c.out, c.in + 0.02, max);
    }
    c.in = round(c.in); c.out = round(c.out);
    const len = (c.out - c.in) / itemSpeed(c);
    c.fadeIn = round(clamp(c.fadeIn ?? 0, 0, len));
    c.fadeOut = round(clamp(c.fadeOut ?? 0, 0, len));
  };
  p.clips.forEach(fixItem);
  p.audio.forEach(fixItem);
  p.overlays?.forEach(fixItem);
  p.clips.sort((a, b) => a.start - b.start);
  // the main track never overlaps: push later clips along
  for (let i = 1; i < p.clips.length; i++) {
    const end = itemEnd(p.clips[i - 1]);
    if (p.clips[i].start < end + 1e-5) p.clips[i].start = Math.ceil(end * 1e6 - 0.5) / 1e6;
  }
  for (const list of [p.titles, p.captions ?? [], p.effects ?? []] as any[][]) {
    for (const t of list) {
      t.start = round(Math.max(0, t.start));
      t.end = round(Math.max(t.start + 0.05, t.end));
    }
  }
  p.captions?.sort((a, b) => a.start - b.start);
}
