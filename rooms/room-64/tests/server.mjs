import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { once } from "node:events";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

// Each test suite gets a separate database. It can start multiple app servers
// against the same files, stop all of them and restart without changing the data.
export function temporaryHotel() {
  mkdirSync(".checks", { recursive: true });
  const dir = mkdtempSync(resolve(".checks/booking-"));
  const processes = new Set();
  async function start(holdSeconds) {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = server.address().port;
    server.close();
    await once(server, "close");
    const env = { ...process.env, PORT: String(port), DATA_DIR: dir, NEXT_TELEMETRY_DISABLED: "1" };
    if (holdSeconds !== undefined) env.HOLD_SECONDS = String(holdSeconds);
    else delete env.HOLD_SECONDS;
    const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
      env,
      stdio: ["ignore", "ignore", "inherit"],
    });
    processes.add(child);
    child.once("exit", () => processes.delete(child));
    const base = `http://127.0.0.1:${port}/api`;
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null) throw Error("Next.js exited");
      if (
        await fetch(base + "/room").then(
          (r) => r.ok,
          () => false
        )
      )
        return base;
      await delay(100);
    }
    throw Error("Next.js did not start");
  }
  async function stop(signal = "SIGTERM") {
    await Promise.all(
      [...processes].map((child) => {
        const exit = once(child, "exit");
        child.kill(signal);
        return exit;
      })
    );
  }

  async function cleanup() {
    await stop();
    rmSync(dir, { force: true, recursive: true });
  }
  return { start, stop, cleanup };
}
