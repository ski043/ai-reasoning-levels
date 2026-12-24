// Opens any image people upload as an upright sRGB Skia picture. Runs only inside media-worker.
//
// Skia reads JPEG, PNG, WebP, GIF, BMP and AVIF itself and honours orientation and colour profiles. ffmpeg reads the
// rest (HEIC, TIFF and others); its picture is handed to Skia as PNG with the colour profile attached. On a Mac,
// sips is the last resort for HEIC variants ffmpeg does not know.
import { loadImage, type Image } from '@napi-rs/canvas';
import { readFile, rm } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { run } from './ffmpeg';
import { isSvg } from './sniff';

export interface OpenPicture {
  image: Image;
  /** Full upright size; `image` itself may already be smaller. */
  width: number; height: number;
  /** Keep the pixels exact: drawings and screenshots. */
  lossless: boolean;
}

/** `maxSide`: a hint how large the result has to be at most. */
export async function openPicture(path: string, maxSide: number): Promise<OpenPicture> {
  const bytes = await readFile(path);
  if (isSvg(bytes)) return openSvg(bytes);
  const heif = isHeif(bytes);
  const viaFfmpeg = () => openWithFfmpeg(path, bytes, maxSide, heif);
  const viaSkia = async () => {
    const image = await loadImage(bytes);
    if (!(image.width > 0 && image.height > 0)) throw new Error('empty picture');
    return { image, width: image.width, height: image.height, lossless: /^(\x89PNG|GIF8|BM)/.test(bytes.toString('latin1', 0, 4)) };
  };
  const ways = heif ? [viaFfmpeg, () => openWithSips(path)] : [viaSkia, viaFfmpeg, () => openWithSips(path)];
  let error: unknown;
  for (const way of ways) try { return await way(); } catch (e) { error ??= e; }
  throw error;
}

const isHeif = (b: Buffer) => b.toString('latin1', 4, 8) === 'ftyp' && /hei[cxms]|hev[cx]|mif1|msf1/.test(b.toString('latin1', 8, 40)) && !b.toString('latin1', 8, 40).includes('avif');

async function openWithFfmpeg(path: string, bytes: Buffer, maxSide: number, heif: boolean): Promise<OpenPicture> {
  const fit = `showinfo=checksum=0,scale=w='min(iw,${maxSide})':h='min(ih,${maxSide})':force_original_aspect_ratio=decrease:flags=lanczos+accurate_rnd+full_chroma_int`;
  const decode = (args: string[]) => run('ffmpeg', ['-v', 'info', '-nostats', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', path, ...args,
    '-frames:v', '1', '-c:v', 'png', '-compression_level', '0', '-f', 'image2pipe', 'pipe:1'], { timeout: 60_000, maxStdout: 400e6 });
  // Phones store large pictures as a grid of tiles, which only a complex filter graph puts together.
  let r = heif ? await decode(['-filter_complex', `[0:g:0]${fit}[out]`, '-map', '[out]']) : await decode(['-map', '0:v:0', '-vf', fit]);
  if (heif && !r.stdout.length) r = await decode(['-map', '0:v:0', '-vf', fit]);
  const size = /showinfo.* s:(\d+)x(\d+)/.exec(r.stderr);
  if (!r.stdout.length || !size) throw new Error('ffmpeg cannot read this picture');
  const profile = heif ? heifProfile(bytes) : null;
  const image = await loadImage(profile ? withProfile(r.stdout, profile) : r.stdout);
  return { image, width: Number(size[1]), height: Number(size[2]), lossless: false };
}

async function openWithSips(path: string): Promise<OpenPicture> {
  if (process.platform !== 'darwin') throw new Error('sips is only there on a Mac');
  const out = `${path}.sips.png`;
  try {
    await run('sips', ['-s', 'format', 'png', path, '--out', out], { timeout: 60_000 });
    const image = await loadImage(await readFile(out));
    return { image, width: image.width, height: image.height, lossless: false };
  } finally { await rm(out, { force: true }); }
}

/** The ICC profile of a HEIC file; without it, photos from phones (Display P3) look dull. */
function heifProfile(b: Buffer): Buffer | null {
  const at = b.indexOf('colrprof', 0, 'latin1');
  if (at < 4) return null;
  const end = at - 4 + b.readUInt32BE(at - 4);
  return end > at + 8 && end <= b.length ? b.subarray(at + 8, end) : null;
}

/** Puts an iCCP chunk behind the header of a PNG. */
function withProfile(png: Buffer, profile: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from('iCCPprofile\0\0', 'latin1'), deflateSync(profile)]);
  const length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(body.length - 4);
  crc.writeUInt32BE(crc32(body));
  const header = 33;
  return Buffer.concat([png.subarray(0, header), length, body, crc, png.subarray(header)]);
}

// ---------------------------------------------------------------- SVG

/** Drawings have no pixels of their own: they are drawn this large (longer side) so they stay sharp when enlarged. */
const SVG_SIDE = 2048;
const UNITS: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, em: 16, rem: 16, ex: 8 };

async function openSvg(bytes: Buffer): Promise<OpenPicture> {
  const source = new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : bytes[0] === 0xfe ? 'utf-16be' : 'utf-8').decode(bytes);
  const root = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(source)?.[0];
  if (!root) throw new Error('no svg element');
  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(root)?.slice(1).find((v) => v !== undefined)?.trim();
  const length = (v: string | undefined) => {
    const m = /^\+?([\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)$/i.exec(v ?? '');
    const px = m ? Number(m[1]) * (UNITS[m[2].toLowerCase()] ?? NaN) : NaN;
    return px > 0 && Number.isFinite(px) ? px : undefined;
  };
  const box = attr('viewBox')?.split(/[\s,]+/).map(Number);
  const [boxW, boxH] = box?.length === 4 && box[2] > 0 && box[3] > 0 ? [box[2], box[3]] : [undefined, undefined];
  let w = length(attr('width')), h = length(attr('height'));
  if (w && !h) h = boxW ? (w * boxH!) / boxW : 150;
  else if (h && !w) w = boxW ? (h * boxW) / boxH! : 300;
  else if (!w || !h) [w, h] = [boxW ?? 300, boxH ?? 150];

  const s = SVG_SIDE / Math.max(w!, h!);
  const drawn = { w: Math.max(1, Math.round(w! * s)), h: Math.max(1, Math.round(h! * s)) };
  const sized = root
    .replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, '')
    .replace(/^<svg/i, `<svg width="${drawn.w}" height="${drawn.h}"${boxW ? '' : ` viewBox="0 0 ${w} ${h}"`}`);
  const image = await loadImage(Buffer.from(source.replace(root, () => sized).replace(/encoding\s*=\s*["']utf-16[^"']*["']/i, 'encoding="utf-8"')));
  if (!(image.width > 0 && image.height > 0)) throw new Error('empty drawing');
  return { image, width: Math.max(1, Math.round(w!)), height: Math.max(1, Math.round(h!)), lossless: true };
}
