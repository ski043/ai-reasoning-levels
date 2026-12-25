// Lines a separately recorded sound up with a video.
import type { SyncReply, SyncRequest } from './sync-worker.ts';

/**
 * offset as in soundFrom: video source time s sounds like time s + offset of the audio file.
 * confidence is 0..1; below about 0.5 the two files probably do not belong together, so ask
 * before using the offset. Rejects with a message for people, or with an AbortError.
 */
export function findSoundOffset(
  videoMediaId: string,
  audioMediaId: string,
  opts: { signal?: AbortSignal } = {},
): Promise<{ offset: number; confidence: number }> {
  const aborted = () => new DOMException('Syncing was cancelled.', 'AbortError');
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(aborted());
      return;
    }
    const worker = new Worker(new URL('./sync-worker.ts', import.meta.url), { type: 'module' });
    const cancel = () => {
      worker.terminate();
      reject(aborted());
    };
    opts.signal?.addEventListener('abort', cancel, { once: true });
    const finish = () => {
      opts.signal?.removeEventListener('abort', cancel);
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<SyncReply>) => {
      finish();
      if (event.data.type === 'done') resolve(event.data.result);
      else reject(new Error(event.data.message));
    };
    worker.onerror = (e) => {
      finish();
      reject(new Error(`The two sounds could not be compared. ${e.message ?? ''}`.trim()));
    };
    worker.postMessage({ videoMediaId, audioMediaId } satisfies SyncRequest);
  });
}
