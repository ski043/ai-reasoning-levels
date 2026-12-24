import type { MediaItem } from '../../../shared/model/types.ts';
import type { Tier } from './pieces.ts';

/**
 * Single pictures for places that nobody has looked at before. The server makes one of them much
 * sooner than a whole piece, so the exact picture appears soon after a jump.
 */

/** While the playhead moves, not every place gets its own request. */
const APART = 120;
const AT_ONCE = 2;
/** The piece is asked for as well once the playhead has been in it for this time. */
const ALONE = 350;

interface Request {
  index: number;
  running: boolean;
  abort: AbortController;
}

/** What is going on in one file. */
interface Place {
  piece: number;
  since: number;
  asked: number;
  requests: Request[];
}

const leave = (place: Place): void => { for (const r of place.requests) if (r.running) r.abort.abort(); };

export class Singles {
  private places = new Map<string, Place>();
  /** Files of which the server has all pieces. */
  private complete = new Set<string>();
  private changed: () => void;
  private arrived: (source: string, index: number, image: ImageBitmap) => void;

  constructor(arrived: (source: string, index: number, image: ImageBitmap) => void, changed: () => void) {
    this.arrived = arrived;
    this.changed = changed;
  }

  /** Asks for a picture of a piece. Returns true as long as it is best to wait for just this one. */
  ask(media: MediaItem, tier: Tier, index: number, piece: number): boolean {
    const source = `${media.id}/${tier}`;
    if (this.complete.has(source)) return false;
    const now = performance.now();
    let place = this.places.get(source);
    if (place?.piece !== piece) {
      if (place) leave(place);
      place = { piece, since: now, asked: place?.asked ?? -Infinity, requests: [] };
      this.places.set(source, place);
    }
    const { requests } = place;
    if (now - place.asked >= APART && !requests.some((r) => r.index === index)) {
      place.asked = now;
      requests.push({ index, running: true, abort: new AbortController() });
      const running = requests.filter((r) => r.running);
      if (running.length > AT_ONCE) running[0].abort.abort();
      void this.load(source, requests.at(-1)!);
    }
    return now - place.since < ALONE && requests.some((r) => r.running);
  }

  private async load(source: string, one: Request): Promise<void> {
    const { signal } = one.abort;
    try {
      const res = await fetch(`/api/media/${source.replace('/', '/frame/')}/${one.index}`, { signal, priority: 'high' } as RequestInit);
      if (res.status === 200) {
        const image = await createImageBitmap(await res.blob());
        if (signal.aborted) image.close();
        else this.arrived(source, one.index, image);
      } else if (res.headers.has('X-Complete')) this.complete.add(source);
    } catch { /* its piece will come */ }
    one.running = false;
    this.changed();
  }

  /** While playing, or when the playhead is dragged quickly, single pictures are of no use. */
  stop(): void {
    for (const place of this.places.values()) leave(place);
    this.places.clear();
  }

  get busy(): boolean {
    for (const { requests } of this.places.values()) if (requests.some((r) => r.running)) return true;
    return false;
  }
}
