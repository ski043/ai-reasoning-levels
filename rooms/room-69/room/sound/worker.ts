/** Writes all sounds in the background, so that the picture does not have to wait for them. */
import { PIECES } from "./pieces.ts";

const page = self as unknown as Worker;
for (const [name, make] of PIECES) {
  const strip = make();
  page.postMessage({ name, strip }, [strip.buffer]);
}
