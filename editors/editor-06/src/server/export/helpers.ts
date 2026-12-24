// Child processes that start ffmpegs of their own.
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Each one leads its own process group, so that it can be ended together with everything it has started. */
export function startHelper(name: 'render-worker' | 'audio-worker', args: string[] = []): ChildProcess {
  const script = fileURLToPath(new URL(`./${name}.js`, import.meta.url));
  return fork(script, args, { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced', detached: true });
}

export function killHelper(child: ChildProcess): void {
  if (!child.pid) return;
  try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}
