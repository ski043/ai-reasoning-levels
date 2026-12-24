// The audio thread: plays what the mixer worker sends straight to it, so a busy page cannot interrupt the sound.
import { SoundQueue, type Delivery, type Order } from './sound-queue';

declare const currentTime: number;
declare function registerProcessor(name: string, processor: new () => { process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean }): void;
declare class AudioWorkletProcessor { readonly port: MessagePort }

class Output extends AudioWorkletProcessor {
  #mixer: MessagePort | null = null;
  #queue = new SoundQueue((news) => this.port.postMessage(news), (run, played) => this.#mixer?.postMessage({ run, played }));

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Order | { type: 'mixer'; port: MessagePort }>) => {
      if (e.data.type !== 'mixer') { this.#queue.order(e.data); return; }
      this.#mixer = e.data.port;
      this.#mixer.onmessage = (m: MessageEvent<Delivery>) => this.#queue.deliver(m.data);
    };
  }

  process(_: Float32Array[][], [[left, right]]: Float32Array[][]): boolean {
    this.#queue.pull(left, right, currentTime);
    return true;
  }
}
registerProcessor('rushes-output', Output);
