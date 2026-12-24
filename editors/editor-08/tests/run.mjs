import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
const temp = mkdtempSync("tests/run-");
const socket = net.createServer().listen(0);
await once(socket, "listening");
const port = socket.address().port;
socket.close();
const env = { ...process.env, PORT: String(port), DATA_DIR: temp };
function ff(...args) {
  execFileSync("ffmpeg", ["-y", "-v", "error", ...args]);
}
ff(
  "-f",
  "lavfi",
  "-i",
  "testsrc2=s=480x270:r=24:d=4",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:duration=4",
  "-c:v",
  "libx264",
  "-c:a",
  "aac",
  "tests/sample.mp4",
);
ff("-i", "tests/sample.mp4", "-frames:v", "1", "tests/still.png");
ff("-i", "tests/sample.mp4", "-vn", "tests/music.wav");
const server = spawn("./start.sh", [], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  await once(server.stdout, "data");
  for (const name of ["ui", "api", "title", "restart"]) {
    const test = spawn(process.execPath, ["tests/" + name + ".mjs"], {
      env,
      stdio: "inherit",
    });
    const [status] = await once(test, "exit");
    if (status !== 0) throw Error(name + " test failed");
  }
} finally {
  server.kill();
  await once(server, "exit");
  rmSync(temp, { recursive: true, force: true });
}
