// Recognises image files by their first bytes, for the cases ffprobe does not cover.

/** True when the first element is <svg>, after any XML declaration, comments and doctype. */
export function isSvg(bytes: Buffer): boolean {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  let s = bytes.toString('latin1', 0, 65_536);
  if (utf16) s = s.replaceAll('\0', '').slice(2);
  s = s.replace(/^\xef\xbb\xbf/, '').trimStart();
  while (s.startsWith('<?') || s.startsWith('<!')) {
    const inner = s.indexOf('['), close = s.indexOf('>');
    let end: number;
    if (s.startsWith('<!--')) end = s.indexOf('-->') + 2;
    // A doctype may carry definitions in [ ], which contain > themselves.
    else if (inner >= 0 && inner < close) end = s.indexOf('>', s.indexOf(']', inner));
    else end = close;
    if (end < 2) return false;
    s = s.slice(end + 1).trimStart();
  }
  return /^<svg[\s>]/i.test(s);
}

/** WebP, HEIC, AVIF or JPEG XL. */
export function looksLikeImage(bytes: Buffer): boolean {
  const s = bytes.toString('latin1', 0, 40);
  return /^RIFF[\s\S]{4}WEBP/.test(s) || /^[\s\S]{4}ftyp[\s\S]*(hei[cxms]|hev[cx]|mif1|msf1|avif|avis)/.test(s) || s.startsWith('\xff\x0a') || s.startsWith('\0\0\0\x0cJXL ');
}

/** A WebP file whose header says that it moves. */
export const isAnimatedWebp = (bytes: Buffer): boolean => /^RIFF[\s\S]{4}WEBPVP8X/.test(bytes.toString('latin1', 0, 16)) && (bytes[20] & 0x02) !== 0;
