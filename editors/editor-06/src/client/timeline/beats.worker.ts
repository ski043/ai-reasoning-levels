// Finding the beat of a song takes a second or two, so it happens away from the interface.
import { detectBeats } from '@shared/audio';

self.onmessage = (e: MessageEvent<Int16Array | Uint8Array>) => { self.postMessage(detectBeats(e.data)); };
