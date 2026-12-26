import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { createServer } from "node:net";

mkdirSync(".test-data", { recursive: true });
const dir = mkdtempSync(resolve(".test-data/run-"));
const servers = [];
export async function start(holdSeconds = 2) {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const p = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, HOLD_SECONDS: String(holdSeconds) },
    stdio: ["ignore", "ignore", "inherit"],
  });
  servers.push(p);
  const url = "http://127.0.0.1:" + port + "/api/";
  for (let i = 0; i < 150; i++) {
    if (p.exitCode !== null) throw Error("Server failed");
    try {
      if ((await fetch(url + "room")).ok) return url;
    } catch {}
    await pause(100);
  }
  throw Error("Server timed out");
}
export async function stop() {
  await Promise.all(
    servers.splice(0).map(async (p) => {
      if (p.exitCode !== null) return;
      const done = once(p, "exit");
      p.kill();
      await done;
    }),
  );
}

export async function cleanup() {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
