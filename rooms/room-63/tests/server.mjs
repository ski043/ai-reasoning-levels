import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export const dir = await mkdtemp(resolve("tests/.booking-"));
const processes = new Set();
export let logs = "";

export async function start(holdSeconds) {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = String(probe.address().port);
  await new Promise((done) => probe.close(done));

  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: {
      ...process.env,
      PORT: port,
      DATA_DIR: resolve(dir, "data"),
      HOLD_SECONDS: String(holdSeconds),
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  processes.add(app);
  app.stdout.on("data", (chunk) => (logs += chunk));
  app.stderr.on("data", (chunk) => (logs += chunk));
  app.on("exit", () => processes.delete(app));
  const base = `http://127.0.0.1:${port}/api`;
  for (let attempt = 0; attempt < 200 && processes.has(app); attempt++) {
    const response = await fetch(base + "/room").catch(() => null);
    if (response) {
      assert.equal(response.status, 200);
      await response.json();
      return base;
    }
    await sleep(60);
  }
  throw new Error("Production server failed to start");
}

export async function stopAll() {
  await Promise.all(
    Array.from(processes, (app) => {
      const exit = once(app, "exit");
      app.kill("SIGKILL"); // Exercise recovery without a graceful shutdown.
      return exit;
    }),
  );
}
