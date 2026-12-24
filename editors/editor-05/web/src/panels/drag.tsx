import type { MediaItem } from '../../../shared/model/types.ts';
import type { Entry } from '../edit/model.ts';
import { Store, useStore } from '../lib/store.ts';
import { trackPointer, type Move } from '../lib/pointer.ts';
import { replaceWith } from '../state/actions.ts';
import { entryAt, incoming, nameOf, type Incoming } from '../timeline/gestures.ts';
import { pointToEntry } from '../timeline/Timeline.tsx';
import { ui } from '../timeline/ui.ts';

/** Dragging from the library to the timeline or into the picture. */

const card = new Store<{ at: { x: number; y: number } | null; label: string }>({ at: null, label: '' });

export function DragCard() {
  const { at, label } = useStore(card, (s) => s);
  return at && <div className="dragcard cutoff" style={{ left: at.x + 10, top: at.y + 10 }}>{label}</div>;
}

export interface DragOut {
  label: string;
  /** May take a moment, for example while the server gets a file ready. */
  incoming: () => Incoming | Promise<Incoming>;
  click?: () => void;
  /** Dropped on the picture, with the place in parts of it. */
  onPicture?: (x: number, y: number) => void;
  /** A file that can also take the place of another one, by dropping it on a clip with ⌥. */
  swap?: { fits: (entry: Entry) => boolean; media: () => MediaItem | Promise<MediaItem> };
}

const pictureAt = (x: number, y: number): { x: number; y: number } | null => {
  const r = document.querySelector('.stage')?.getBoundingClientRect();
  if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
  return { x: (x - r.left) / r.width, y: (y - r.top) / r.height };
};

export function dragOut(e: React.PointerEvent, o: DragOut): void {
  let way: ReturnType<typeof incoming> | null = null;
  let last: Move | null = null;
  let over = false;
  const under = (m: Move): Entry | undefined => {
    const hit = m.alt && o.swap ? entryAt(m.x, m.y) : undefined;
    return hit && o.swap!.fits(hit) ? hit : undefined;
  };
  const finish = (m: Move) => {
    way!.move(m);
    if (way!.drop().length > 0) return;
    const at = o.onPicture && pictureAt(m.x, m.y);
    if (at) o.onPicture!(at.x, at.y);
  };
  trackPointer(e, {
    threshold: 5,
    cursor: 'grabbing',
    start: () => {
      const what = o.incoming();
      if (!(what instanceof Promise)) { way = incoming(what); return; }
      void what.then((w) => { way = incoming(w); if (over && last) finish(last); }, () => undefined);
    },
    move: (m) => {
      last = m;
      if (m.alt && o.swap) {
        way?.leave();
        const hit = under(m);
        ui.set({ aim: hit?.id ?? null });
        card.set({ at: { x: m.x, y: m.y }, label: hit ? `Replace “${nameOf(hit)}”` : o.label });
        return;
      }
      ui.set({ aim: null });
      const there = way?.move(m) ?? false;
      card.set({ at: there ? null : { x: m.x, y: m.y }, label: o.label });
    },
    end: (m) => {
      card.set({ at: null });
      last = m;
      if (m.alt && o.swap) {
        const hit = under(m);
        ui.set({ aim: null });
        if (hit) void Promise.resolve(o.swap.media()).then((media) => replaceWith(media, [hit.id]), () => undefined);
        return;
      }
      over = true;
      if (way) finish(m);
    },
    cancel: () => { card.set({ at: null }); ui.set({ aim: null }); way?.leave(); },
    click: o.click,
  });
}

/** Dragging something that belongs onto a clip, like a look. */
export function dragOnto(e: React.PointerEvent, o: { label: string; fits: (entry: Entry) => boolean; drop: (entry: Entry, x: number) => void; click?: () => void }): void {
  const find = (x: number, y: number): Entry | undefined => { const hit = pointToEntry(x, y); return hit && o.fits(hit) ? hit : undefined; };
  const end = () => { card.set({ at: null }); ui.set({ aim: null }); };
  trackPointer(e, {
    threshold: 5,
    cursor: 'grabbing',
    move: (m) => { card.set({ at: { x: m.x, y: m.y }, label: o.label }); ui.set({ aim: find(m.x, m.y)?.id ?? null }); },
    end: (m) => { end(); const hit = find(m.x, m.y); if (hit) o.drop(hit, m.x); },
    cancel: end,
    click: o.click,
  });
}
