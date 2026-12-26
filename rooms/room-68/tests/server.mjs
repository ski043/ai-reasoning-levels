// Starts the built app the way the hotel does, on its own port and data folder.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DAY = 86_400_000;

export const day = (offset) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

export async function startHotel({ holdSeconds, dataDir } = {}) {
  const folder = dataDir ?? join(mkdtempSync(join(tmpdir(), "room68-")), "made", "on", "demand");
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), DATA_DIR: folder };
  delete env.HOLD_SECONDS;
  if (holdSeconds !== undefined) env.HOLD_SECONDS = String(holdSeconds);
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], {
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 15_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error("The app stopped. Has it been built?");
    try {
      if ((await fetch(`${base}/api/room`)).ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error("The app did not start in time.");
    await sleep(50);
  }

  async function call(method, path, body) {
    const response = await fetch(base + path, {
      method,
      signal: AbortSignal.timeout(20_000),
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  return {
    base,
    folder,
    call,
    book: (guestName, from, to, extra = {}) =>
      call("POST", "/api/bookings", { guestName, checkIn: day(from), checkOut: day(to), ...extra }),
    get: async (id) => (await call("GET", `/api/bookings/${id}`)).body,
    /** Which of the nights from..to are free, as a string such as "x..x". */
    nights: async (from, to) =>
      (await call("GET", `/api/availability?from=${day(from)}&to=${day(to)}`)).body.nights
        .map((night) => (night.available ? "." : "x"))
        .join(""),
    /** Stops the app without warning, as a power cut would. */
    stop: (signal = "SIGKILL") =>
      new Promise((done) => {
        child.once("exit", done);
        child.kill(signal);
      }),
    /** Changes the books directly. Only for simulating the passing of time. */
    sql: (query, ...values) => {
      const db = new DatabaseSync(join(folder, "bookings.sqlite"));
      db.prepare(query).run(...values);
      db.close();
    },
    clean: () => rmSync(folder, { recursive: true, force: true }),
  };
}
