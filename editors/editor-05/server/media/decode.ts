import type { MediaDetails } from '../../shared/model/types.ts';
import { ProcessError, run, SAFE, type RunOptions } from '../ffmpeg.ts';
import { hdrTable } from './hdr.ts';
import type { SourceInfo, VideoSource } from './probe.ts';

/**
 * How pictures are read from a file. Preview copies and exports both use this,
 * so frame number n is the same picture everywhere.
 */

type PictureFormat = 'yuv420p' | 'rgba' | 'jpeg';

export interface DecodeRequest {
  file: string;
  source: SourceInfo;
  details: MediaDetails;
  /** First picture, counted in the steady frame grid of the file. */
  from: number;
  /** Keep only every n-th picture of the grid. */
  step?: number;
  width: number;
  height: number;
  format: PictureFormat;
  /** Decode with the graphics chip, see `usesChip`. */
  chip?: boolean;
}

export const LABEL = 'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv';
/** JPEG pictures always use the matrix of BT.601 and the full range. Without the step through 10 bits they get a little darker. */
const JPEG_COLOURS = 'out_color_matrix=bt601:out_range=pc:flags=bicubic+accurate_rnd,format=yuv420p10le,format=yuvj420p,setparams=colorspace=smpte170m:range=pc';
export const TO_JPEG = `scale=${JPEG_COLOURS}`;

// ---- the video decoder of the graphics chip ----------------------------------

const refused = new Set<string>();
const FULL_HD = 1920 * 1080;

/**
 * Macs have a decoder for videos in their graphics chip. The pictures are exactly the same, and the
 * processor stays free for everything else. It needs a moment to get ready, so it is only used for
 * large videos, and for `one` picture only if that is very large. It is also less patient with
 * damaged files: whoever uses it has to watch for complaints and then go on without it.
 */
export const usesChip = (file: string, source: SourceInfo, one = false): boolean => process.platform === 'darwin' && (source.video?.chip ?? 0) >= FULL_HD * (one ? 1.2 : 1) && !refused.has(file);

/** From now on this file is only decoded by the processor. */
export const refuseChip = (file: string): void => { refused.add(file); };
export const CHIP = ['-hwaccel', 'videotoolbox'];

/** Runs ffmpeg for pictures of a file: with the chip if that is quicker, and without it after a complaint. */
export async function decode(file: string, source: SourceInfo, args: (chip: boolean) => string[], options: RunOptions & { one?: boolean } = {}): Promise<Buffer> {
  for (;;) {
    const chip = usesChip(file, source, options.one);
    const { code, stdout, stderr } = await run('ffmpeg', ['-nostdin', '-v', 'error', ...args(chip)], options);
    if (chip && stderr) refuseChip(file);
    else if (code !== 0) throw new ProcessError('ffmpeg', code, stderr);
    else return stdout;
  }
}

// ---- filters -------------------------------------------------------------------

const quoted = (file: string): string => `'${file.replaceAll('\\', '\\\\').replaceAll("'", "'\\\\\\''").replaceAll(':', '\\:')}'`;

/** Brings pictures to a size and into ordinary colours. */
export function pictureFilters(video: VideoSource, width: number, height: number, format: PictureFormat): string[] {
  const flags = 'flags=bicubic+accurate_rnd';
  if (video.hdr) {
    return [
      `scale=${width}:${height}:in_color_matrix=bt2020:${flags}+full_chroma_int`, 'format=gbrp10le', `lut3d=file=${quoted(hdrTable(video.hdr))}:interp=tetrahedral`,
      ...(format === 'jpeg' ? [TO_JPEG] : format === 'rgba' ? ['format=rgba', 'setparams=color_primaries=bt709:color_trc=bt709'] : ['scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p', LABEL]),
    ];
  }
  const size = `scale=${width}:${height}${video.matrix ? `:in_color_matrix=${video.matrix}` : ''}`;
  // The pictures are ordinary BT.709 from here on, whatever the label of the file says.
  if (format === 'rgba') return [`${size}:out_range=pc:${flags}+full_chroma_int`, 'format=rgba', 'setparams=color_primaries=bt709:color_trc=bt709'];
  if (format === 'jpeg') return [`${size}:${JPEG_COLOURS}`];
  return [`${size}:out_color_matrix=bt709:out_range=tv:${flags}`, 'format=yuv420p', LABEL];
}

/** Arguments up to and including the video filter. */
export function decodeArgs(r: DecodeRequest, after: string[] = []): string[] {
  const video = r.source.video!;
  const { fpsNum: num = 30, fpsDen: den = 1 } = r.details;
  const start = (r.from * den) / num;
  const filters: string[] = [];
  if (video.interlaced) filters.push('bwdif=mode=send_frame:deint=interlaced');
  filters.push(`fps=fps=${num}/${den}:start_time=0:round=near`);
  // When the last pictures are missing, the one before stays on screen.
  filters.push('tpad=stop=-1:stop_mode=clone');
  if (r.step && r.step > 1) filters.push(`framestep=${r.step}`);
  filters.push(...pictureFilters(video, r.width, r.height, r.format), 'setsar=1', ...after);
  return [
    ...(r.chip ? CHIP : []),
    ...(start > 0 ? ['-noaccurate_seek', '-ss', start.toFixed(6)] : []),
    ...SAFE, ...(video.decoder ? ['-c:v', video.decoder] : []), '-i', r.file,
    '-map', `0:${video.index}`, '-an', '-sn', '-dn', '-vf', filters.join(','), '-fps_mode', 'passthrough',
  ];
}
