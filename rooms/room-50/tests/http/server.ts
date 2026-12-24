import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Answer = { status: number; body: any; headers: Headers };

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

/** The built app, started the way the hotel starts it, on its own port and data folder. */
export async function startApp(env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "room-http-"));
  const dataDir = join(root, "not", "there", "yet");
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  let child: ChildProcess;

  async function start() {
    child = spawn("npm", ["start"], {
      env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ...env },
      stdio: "ignore",
      detached: true,
    });
    for (let i = 0; i < 200; i++) {
      try {
        if ((await fetch(`${url}/api/room`)).ok) return;
      } catch {}
      await sleep(50);
    }
    throw new Error("The app did not start");
  }

  /** Pulls the plug: no chance to tidy up. */
  async function kill() {
    const gone = new Promise((resolve) => child.once("exit", resolve));
    process.kill(-child.pid!, "SIGKILL");
    await gone;
  }

  async function call(method: string, path: string, body?: unknown): Promise<Answer> {
    const response = await fetch(url + path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {}
    return { status: response.status, body: parsed, headers: response.headers };
  }

  await start();
  return {
    url,
    dataDir,
    start,
    kill,
    call,
    book: (guestName: string, checkIn: string, checkOut: string, extra: object = {}) =>
      call("POST", "/api/bookings", { guestName, checkIn, checkOut, ...extra }),
    list: async () => (await call("GET", "/api/bookings")).body.bookings,
    async stop() {
      await kill();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The UTC date this many days from now. */
export const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
