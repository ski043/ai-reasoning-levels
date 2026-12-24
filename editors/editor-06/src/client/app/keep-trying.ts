// For windows that show something from the server: when it is away, they fill by themselves as soon as it is back.
import { isTemporary, messageOf } from '../state/api';

/** ms */
const PAUSE = 2000;

/** Loads something, again and again while the server is away. Returns a function that gives up, so it fits an effect. */
export function keepTrying<T>(load: () => Promise<T>, done: (answer: T) => void, failed: (message: string) => void): () => void {
  let wanted = true, timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    load().then((answer) => { if (wanted) done(answer); }, (e: unknown) => {
      if (!wanted) return;
      const again = isTemporary(e);
      failed(again ? `${messageOf(e)} This loads by itself as soon as it can.` : messageOf(e));
      if (again) timer = setTimeout(run, PAUSE);
    });
  };
  run();
  return () => { wanted = false; clearTimeout(timer); };
}
