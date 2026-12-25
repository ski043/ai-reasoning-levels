// A sandboxed iframe without allow-same-origin has the origin "null", so there
// our own page needs CORS to reach its own API. But any website can make a
// "null" frame. The permission is therefore tied to a secret that only this
// room's page carries: other sites cannot read the page, so cannot learn it.

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

let key: string | undefined;

export function frameKey(): string {
  if (key) return key;
  const dir = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data");
  const file = join(dir, "frame.key");
  const fresh = randomBytes(18).toString("base64url");
  try {
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(file, fresh, { flag: "wx" });
    } catch {
      // there is one already
    }
    const stored = readFileSync(file, "utf8").trim();
    if (stored.length >= 16) key = stored;
    else writeFileSync(file, (key = fresh));
  } catch (error) {
    // only sandboxed frames depend on this, so the room still opens without it
    console.error(error);
    key = fresh;
  }
  return key;
}
