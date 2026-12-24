// Buffers for raw pictures. They are large, so they are used again instead of being left to the garbage collector.

export class Frame {
  #uses = 1;
  constructor(readonly bytes: Buffer, private readonly giveBack: (bytes: Buffer) => void) {}
  /** Somebody else needs the picture too. Everyone calls drop() once. */
  keep(): this { this.#uses++; return this; }
  drop(): void { if (--this.#uses === 0) this.giveBack(this.bytes); }
}

export class FramePool {
  #free = new Map<number, Buffer[]>();
  #waiting = 0;
  /** `limit`: bytes that may lie around unused. */
  constructor(private readonly limit: number) {}

  take(size: number): Frame {
    const list = this.#free.get(size), bytes = list?.pop();
    if (bytes) this.#waiting -= size;
    return new Frame(bytes ?? Buffer.allocUnsafeSlow(size), (b) => this.#put(b));
  }

  #put(bytes: Buffer): void {
    if (this.#waiting + bytes.length > this.limit) {
      // Rather keep what was used last; other sizes are from clips that are over.
      this.#free.clear();
      this.#waiting = 0;
    }
    const list = this.#free.get(bytes.length);
    if (list) list.push(bytes); else this.#free.set(bytes.length, [bytes]);
    this.#waiting += bytes.length;
  }
}
