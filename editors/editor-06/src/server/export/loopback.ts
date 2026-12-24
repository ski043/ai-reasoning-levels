// Raw pictures travel between ffmpeg and this process through a TCP connection on this computer. The pipes Node makes
// hold only 8 kB on a Mac, so every full HD frame would need hundreds of switches between the two processes.
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { track } from '../ffmpeg';

export interface Connected {
  child: ChildProcess;
  socket: Socket;
  /** Exit code. Never rejects. */
  ended: Promise<number | null>;
  /** What ffmpeg has complained about so far. */
  log(): string;
}

const LOG_LIMIT = 8000;

/** ffmpeg did not like what it was given. */
export class EndedEarly extends Error {}

/** Starts ffmpeg with the arguments for the given address and waits for it to connect. */
export async function connectFfmpeg(args: (url: string) => string[]): Promise<Connected> {
  const server = createServer({ noDelay: true });
  server.maxConnections = 1;
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const connected = new Promise<Socket>((resolve) => server.once('connection', resolve));
  try {
    const child = track(spawn('ffmpeg', args(`tcp://127.0.0.1:${(server.address() as AddressInfo).port}`), { stdio: ['ignore', 'ignore', 'pipe'] }));
    let log = '';
    child.stderr!.on('data', (b: Buffer) => { log = (log + b.toString()).slice(-LOG_LIMIT); });
    const failed = new Promise<never>((_, reject) => child.once('error', reject));
    const ended = new Promise<number | null>((resolve) => { child.once('close', resolve); child.once('error', () => resolve(null)); });
    const socket = await Promise.race([connected, failed, ended.then((code) => { throw new (code === null ? Error : EndedEarly)(`ffmpeg ended with code ${code}: ${log.trim()}`); })]);
    // A broken connection always means that ffmpeg has ended, which is handled there.
    socket.on('error', () => {});
    return { child, socket, ended, log: () => log.trim() };
  } finally {
    server.close();
  }
}
