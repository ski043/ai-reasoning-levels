// Finished frames of projects and versions as small pictures. The server draws them, which takes a moment, so they are
// asked for one after the other; the browser keeps them, because their address names the version.
import { useEffect, useState } from 'react';

const PARALLEL = 2;
const loaded = new Set<string>();
const running = new Map<string, Promise<boolean>>();
let queue: { url: string; done(ok: boolean): void }[] = [];
let active = 0;

function pump(): void {
  while (active < PARALLEL && queue.length) {
    const { url, done } = queue.shift()!, img = new Image();
    active++;
    const end = (ok: boolean) => { active--; if (ok) loaded.add(url); running.delete(url); done(ok); pump(); };
    img.onload = () => end(true);
    img.onerror = () => end(false);
    img.src = url;
  }
}
function load(url: string): Promise<boolean> {
  let run = running.get(url);
  if (!run) { run = new Promise((done) => queue.push({ url, done })); running.set(url, run); pump(); }
  return run;
}
/** Nobody looks at it any more, and it has not been asked for yet. */
function forget(url: string): void {
  const at = queue.findIndex((q) => q.url === url);
  if (at < 0) return;
  const [q] = queue.splice(at, 1);
  running.delete(url);
  q.done(false);
}

/** The address once its picture is there; before that, and when it cannot be drawn, null. */
export function useFrame(url: string | null): { src: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!url || loaded.has(url)) return;
    let current = true;
    void load(url).then((ok) => { if (current) setState({ url, ok }); });
    return () => { current = false; forget(url); };
  }, [url]);
  if (url && loaded.has(url)) return { src: url, failed: false };
  return { src: null, failed: !!url && state?.url === url && !state.ok };
}

/** A moment that says something about the video: not the very start, which is often still black. */
export const tellingTime = (duration: number): number => Math.round(Math.min(duration / 3, 3) * 100) / 100;
