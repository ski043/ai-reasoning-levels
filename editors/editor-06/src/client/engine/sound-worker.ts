// The mixer's own thread. Finished blocks go straight to the audio thread.
import { PcmStore } from './pcm-store';
import { SoundMix, type Bounds, type RunOrder } from './sound-mix';
import type { SoundProject } from './sound-project';

export type SoundCommand =
  | { type: 'output'; port: MessagePort }
  | ({ type: 'project' } & SoundProject)
  | ({ type: 'start' } & RunOrder)
  | ({ type: 'bounds' } & Bounds)
  | { type: 'stop' }
  | { type: 'cue' | 'scrub'; at: number };

let output: MessagePort | null = null;
const mix = new SoundMix(new PcmStore(), (d, transfer) => output?.postMessage(d, transfer));

self.onmessage = ({ data: c }: MessageEvent<SoundCommand>) => {
  switch (c.type) {
    case 'output':
      output = c.port;
      output.onmessage = ({ data }: MessageEvent<{ run: number; played: number }>) => mix.played(data.run, data.played);
      break;
    case 'project': mix.setProject(c); break;
    case 'start': mix.start(c); break;
    case 'bounds': mix.setBounds(c); break;
    case 'stop': mix.stop(); break;
    case 'cue': mix.cue(c.at); break;
    case 'scrub': mix.scrub(c.at); break;
  }
};
