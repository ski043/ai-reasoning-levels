import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
const dir = mkdtempSync("./.moon-test-");
let server;
async function start() {
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start"],
    {
      env: { ...process.env, PORT: "3785", DATA_DIR: dir, HOLD_SECONDS: "2" },
      stdio: "inherit",
    },
  );
  for (let i = 0; i < 100; i++) {
    await delay(100);
    if (server.exitCode !== null) throw Error("Test server exited");
    if (
      await fetch("http://localhost:3785/api/room")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
  }
  throw Error("Server unavailable");
}
async function stop() {
  if (server && server.exitCode === null && !server.signalCode) {
    server.kill();
    await once(server, "exit");
  }
}
async function run(file, ...args) {
  const task = spawn(process.execPath, ["tests/" + file + ".mjs", ...args], {
    stdio: "inherit",
    env: { ...process.env, ARTIFACT_DIR: dir },
  });
  const [status] = await once(task, "exit");
  if (status !== 0) throw Error(file + " failed");
}
try {
  await start();
  await run("test-api");
  await run("restart", "before");
  await stop();
  await delay(2100);
  await start();
  await run("restart", "after");
  await run("check");
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
