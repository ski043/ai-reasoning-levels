import { type Cue, renderMidnight } from "./score";

const post = self.postMessage as unknown as (message: unknown, transfer: Transferable[]) => void;

self.onmessage = ({ data }: MessageEvent<Cue[]>) => {
  const sides = renderMidnight(data);
  post(sides, sides.map((s) => s.buffer));
};
