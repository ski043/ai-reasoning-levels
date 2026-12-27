// Renders sounds away from the main thread, one after the other.
import { renderNow, type RenderJob } from "./render";

const scope = self as unknown as { onmessage: (event: MessageEvent<RenderJob>) => void; postMessage(message: unknown, transfer: Transferable[]): void };

scope.onmessage = ({ data }) => {
  const recording = renderNow(data);
  scope.postMessage(recording, recording.channels.map((samples) => samples.buffer));
};
