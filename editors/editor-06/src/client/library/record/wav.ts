/** Samples from -1 to 1 as whole numbers of 16 bits. */
export function pcmOf(samples: Float32Array): Int16Array<ArrayBuffer> {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) pcm[i] = Math.round(Math.min(1, Math.max(-1, samples[i])) * 32767);
  return pcm;
}

/** What is left without the first `skip` samples. */
export function from(parts: Int16Array<ArrayBuffer>[], skip: number): Int16Array<ArrayBuffer>[] {
  let left = skip;
  return parts.flatMap((part) => {
    const rest = part.subarray(Math.min(left, part.length));
    left = Math.max(0, left - part.length);
    return rest.length ? [rest] : [];
  });
}

/** One channel as a WAV file. */
export function wavOf(parts: Int16Array<ArrayBuffer>[], rate: number): Blob {
  const head = new DataView(new ArrayBuffer(44)), bytes = parts.reduce((n, p) => n + p.byteLength, 0), text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); head.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true);
  text(36, 'data'); head.setUint32(40, bytes, true);
  return new Blob([head.buffer, ...parts], { type: 'audio/wav' });
}
