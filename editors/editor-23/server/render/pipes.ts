// Raw frames to and from ffmpeg. Node's child pipes are unix socket pairs, whose tiny buffers
// cost much of the export time on macOS, so ffmpeg gets one end of a loopback TCP connection
// as its stdin or stdout instead. Both ends are made here, and the far end is only taken when
// it is the connection this process opened: nobody else can slip frames in or read them.
import net from 'node:net';
import type { ChildProcess } from 'node:child_process';
import { spawnTracked } from '../ffmpeg.ts';

export interface SpawnHooks {
  signal: AbortSignal;
  /** told about every ffmpeg so that the owner of this thread can kill it too */
  onSpawn?: (child: ChildProcess) => void;
}

function lastLines(text: string): string {
  return text.trim().split('\n').slice(-3).join(' | ');
}

export interface SocketPair {
  /** our end */
  near: net.Socket;
  /** the end for the child process; nothing here reads from it */
  far: net.Socket;
}

/**
 * Two connected loopback sockets, or null when the network stack will not give any.
 * (`listening` lets a test get to the port before we do.)
 */
export function socketPair(listening?: (port: number) => void): Promise<SocketPair | null> {
  return new Promise((resolve) => {
    const server = net.createServer({ pauseOnConnect: true });
    const accepted: net.Socket[] = [];
    let near: net.Socket | null = null;
    let connected = false;
    let settled = false;
    const settle = (far: net.Socket | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.close();
      for (const s of accepted) if (s !== far) s.destroy();
      if (!far) near?.destroy();
      resolve(far ? { near: near!, far } : null);
    };
    // anybody on this computer can connect to the port: only our own connection counts
    const match = () => {
      if (!connected) return;
      const own = accepted.find((s) => s.remotePort === near!.localPort && s.remoteAddress === near!.localAddress);
      if (own) settle(own);
    };
    const timer = setTimeout(() => settle(null), 5000);
    server.on('connection', (s) => {
      s.on('error', () => {});
      accepted.push(s);
      match();
    });
    server.once('error', () => settle(null));
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      listening?.(port);
      near = net.connect(port, '127.0.0.1', () => {
        connected = true;
        match();
      });
      near.on('error', () => settle(null));
    });
  });
}

/** an ffmpeg whose raw video side is connected to `stream` */
interface Piped {
  stream: Promise<any>;
  exit: Promise<number>;
  stderr(): string;
  kill(): void;
}

/** `input`: ffmpeg reads frames from pipe:0; otherwise it writes them to pipe:1 */
function start(args: string[], input: boolean, hooks: SpawnHooks): Piped {
  if (hooks.signal.aborted) throw new Error('aborted');
  let errors = '';
  let child: ChildProcess | null = null;
  let socket: net.Socket | null = null;
  let killed = false;
  let resolveStream: (s: unknown) => void = () => {};
  let rejectStream: (e: Error) => void = () => {};
  let resolveExit: (code: number) => void = () => {};
  const stream = new Promise<unknown>((res, rej) => {
    resolveStream = res;
    rejectStream = rej;
  });
  stream.catch(() => {});
  const exit = new Promise<number>((res) => (resolveExit = res));

  const kill = () => {
    killed = true;
    socket?.destroy();
    if (child) child.kill('SIGKILL');
    else resolveExit(-1);
    rejectStream(new Error(hooks.signal.aborted ? 'aborted' : 'stopped'));
  };
  hooks.signal.addEventListener('abort', kill, { once: true });
  exit.then(() => hooks.signal.removeEventListener('abort', kill));

  const broken = (e: Error) => {
    errors += `\n${e.message}`;
    socket?.destroy();
    rejectStream(e);
    resolveExit(-1);
  };

  const launch = (pair: SocketPair | null) => {
    if (killed) {
      pair?.near.destroy();
      pair?.far.destroy();
      return;
    }
    const end = pair ? pair.far : 'pipe';
    const started = spawnTracked('ffmpeg', args, { stdio: input ? [end, 'ignore', 'pipe'] : ['ignore', end, 'pipe'] });
    child = started;
    // the child has its own handle on the far end now
    pair?.far.destroy();
    socket = pair?.near ?? null;
    hooks.onSpawn?.(started);
    started.stderr!.on('data', (d) => (errors = (errors + d).slice(-8000)));
    started.on('error', broken);
    started.on('close', (code) => {
      resolveExit(code ?? -1);
      // nothing will be read any more: a write that is still waiting must fail, not hang
      if (input) socket?.destroy();
    });
    const side = pair?.near ?? (input ? started.stdin! : started.stdout!);
    side.on('error', () => {});
    resolveStream(side);
  };

  socketPair().then(launch).catch(broken);
  return { stream, exit, stderr: () => lastLines(errors), kill };
}

/** reads consecutive raw frames of `bytes` bytes from an ffmpeg writing to pipe:1 */
export class FrameReader {
  private piped: Piped;
  private bytes: number;
  private queue: Uint8Array[] = [];
  private free: Uint8Array[] = [];
  private current: Uint8Array | null = null;
  private filled = 0;
  private ended = false;
  private failure: Error | null = null;
  private wake: (() => void) | null = null;
  private socket: any = null;
  private closed = false;

  constructor(args: string[], bytes: number, hooks: SpawnHooks) {
    this.bytes = bytes;
    this.piped = start(args, false, hooks);
    this.piped.stream.then(
      (socket: any) => {
        if (this.closed) {
          socket.destroy?.();
          return;
        }
        this.socket = socket;
        socket.on('data', (chunk: Buffer) => this.receive(chunk));
        socket.on('end', () => this.finish());
        socket.on('close', () => this.finish());
        socket.on('error', () => this.finish());
      },
      () => this.finish(),
    );
  }

  private receive(chunk: Buffer): void {
    let at = 0;
    while (at < chunk.length) {
      if (!this.current) {
        this.current = this.free.pop() ?? new Uint8Array(this.bytes);
        this.filled = 0;
      }
      const n = Math.min(this.bytes - this.filled, chunk.length - at);
      this.current.set(chunk.subarray(at, at + n), this.filled);
      this.filled += n;
      at += n;
      if (this.filled === this.bytes) {
        this.queue.push(this.current);
        this.current = null;
      }
    }
    if (this.queue.length >= 2) this.socket.pause();
    if (this.queue.length) this.wake?.();
  }

  private finish(): void {
    if (this.ended) return;
    this.ended = true;
    // tell a failed decode from a finished one
    this.piped.exit.then((code) => {
      if (code !== 0 && !this.closed) this.failure = new Error(this.piped.stderr() || `ffmpeg stopped (${code})`);
      this.wake?.();
    });
  }

  /** the next frame (give it back with recycle), or null at the end of the stream */
  async next(): Promise<Uint8Array | null> {
    for (;;) {
      const frame = this.queue.shift();
      if (frame) {
        if (this.queue.length < 2) this.socket?.resume();
        return frame;
      }
      if (this.ended) {
        await this.piped.exit;
        await Promise.resolve();
        if (this.failure) throw this.failure;
        return null;
      }
      this.socket?.resume();
      await new Promise<void>((resolve) => (this.wake = resolve));
      this.wake = null;
    }
  }

  recycle(frame: Uint8Array): void {
    if (this.free.length < 3) this.free.push(frame);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.piped.kill();
    this.queue = [];
    this.free = [];
    this.wake?.();
  }
}

/** feeds raw frames to an ffmpeg reading from pipe:0 */
export class FrameWriter {
  private piped: Piped;
  private signal: AbortSignal;

  constructor(args: string[], hooks: SpawnHooks) {
    this.signal = hooks.signal;
    this.piped = start(args, true, hooks);
  }

  /** resolves when `frame` has left this process and may be overwritten */
  async write(frame: Uint8Array): Promise<void> {
    const socket = (await this.piped.stream.catch((e) => this.fail(e))) as net.Socket;
    await new Promise<void>((resolve, reject) => {
      const dead = () => reject(new Error(this.signal.aborted ? 'aborted' : this.piped.stderr() || 'the video encoder stopped unexpectedly'));
      if (socket.destroyed) return void this.piped.exit.then(dead);
      socket.write(frame, (error) => (error ? this.piped.exit.then(dead) : resolve()));
    });
  }

  private fail(error: Error): never {
    throw new Error(this.signal.aborted ? 'aborted' : this.piped.stderr() || error.message);
  }

  /** closes the input and waits for ffmpeg to finish the file */
  async finish(): Promise<void> {
    const socket = (await this.piped.stream.catch((e) => this.fail(e))) as net.Socket;
    socket.end();
    const code = await this.piped.exit;
    if (this.signal.aborted) throw new Error('aborted');
    if (code !== 0) throw new Error(this.piped.stderr() || `ffmpeg stopped (${code})`);
  }

  kill(): void {
    this.piped.kill();
  }
}
