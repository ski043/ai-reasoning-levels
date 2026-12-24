// Takes preview segments apart: one piece per frame. See "Preview segments" in docs/ARCHITECTURE.md.

/** Calls `found` with the place of every 00 00 01 and the byte after it. */
function eachNal(d: Uint8Array, found: (at: number, header: number) => boolean | void): void {
  const end = d.length - 3;
  for (let i = 0; i < end;) {
    const c = d[i + 2];
    if (c > 1) i += 3;
    else if (c === 1 && d[i] === 0 && d[i + 1] === 0) {
      if (found(i, d[i + 3]) === false) return;
      i += 4;
    } else i++;
  }
}

const DELIMITER = 9, SEQUENCE = 7;

/** H.264 in Annex B, cut at the access-unit delimiters. */
export function splitH264(d: Uint8Array): Uint8Array[] {
  const starts: number[] = [];
  eachNal(d, (at, header) => { if ((header & 31) === DELIMITER) starts.push(at > 0 && d[at - 1] === 0 ? at - 1 : at); });
  return starts.map((from, i) => d.subarray(from, starts[i + 1] ?? d.length));
}

/** What a decoder has to know before the first frame: the codec string, for instance avc1.64001f, and the bytes it stands for. */
export function h264Setup(d: Uint8Array): { codec: string; parameters: string } | null {
  let from = -1, to = d.length;
  eachNal(d, (at, header) => {
    if (from >= 0) { to = at; return false; }
    if ((header & 31) === SEQUENCE) from = at + 3;
    return true;
  });
  if (from < 0) return null;
  const hex = [...d.subarray(from, to)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { codec: `avc1.${hex.slice(2, 8)}`, parameters: hex };
}

/** JPEG files one after another. */
export function splitJpeg(d: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let from = 0; from + 4 < d.length && d[from] === 0xff && d[from + 1] === 0xd8;) {
    const end = jpegEnd(d, from);
    out.push(d.subarray(from, end));
    from = end;
  }
  return out;
}

/** The byte after the JPEG that starts at `from`. */
function jpegEnd(d: Uint8Array, from: number): number {
  let i = from + 2;
  while (i + 3 < d.length && d[i] === 0xff) {
    const marker = d[i + 1];
    if (marker === 0xd9) return i + 2;
    i += 2 + ((d[i + 2] << 8) | d[i + 3]);
    if (marker !== 0xda) continue;
    // Picture data until the next marker; FF 00 and restart markers belong to it.
    for (; i + 1 < d.length; i++) if (d[i] === 0xff && d[i + 1] !== 0 && (d[i + 1] < 0xd0 || d[i + 1] > 0xd7)) break;
  }
  return d.length;
}
