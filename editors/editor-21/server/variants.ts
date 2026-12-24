// Processed copies of a file's sound (speed without pitch change, noise reduction, voice effects).
// The preview streams the very file the export mixes, so effects sound the same in both.

import fs from 'node:fs';
import path from 'node:path';
import { type AudioVariant, variantKey } from '../shared/audio.ts';
import { AUDIO_RATE, type AudioFx, clamp } from '../shared/model.ts';
import { commitFile } from './db.ts';
import { mediaDir } from './media-db.ts';
import { ffmpeg } from './proc.ts';
import { whenReady } from './processing.ts';

const PRESETS: Record<string, string> = {
  telephone: 'highpass=f=450,lowpass=f=2900,acompressor=threshold=0.1:ratio=4:makeup=2',
  radio: 'highpass=f=220,lowpass=f=4800,acompressor=threshold=0.08:ratio=5:makeup=2.5',
  megaphone: 'highpass=f=600,lowpass=f=3800,acrusher=bits=10:mix=0.35:mode=log,acompressor=threshold=0.08:ratio=8:makeup=3',
  echo: 'aecho=0.85:0.75:220:0.38',
  reverb: 'aecho=0.8:0.8:43|71|103|149:0.34|0.27|0.2|0.14',
  deep: `asetrate=${AUDIO_RATE}*0.8,aresample=${AUDIO_RATE},atempo=1.25`,
  chipmunk: `asetrate=${AUDIO_RATE}*1.4,aresample=${AUDIO_RATE},atempo=0.7142857`,
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
  bass: 'bass=g=9:f=110,alimiter=limit=0.97',
  treble: 'treble=g=7:f=3500,alimiter=limit=0.97',
};

export function filterChain(stretch: number, fx: AudioFx | undefined): string[] {
  const chain: string[] = [];
  if (Math.abs(stretch - 1) > 1e-4) {
    let s = stretch;
    while (s < 0.5) {
      chain.push('atempo=0.5');
      s /= 0.5;
    }
    chain.push(`atempo=${s.toFixed(6)}`);
  }
  const denoise = clamp(fx?.denoise ?? 0, 0, 1);
  if (denoise > 0) chain.push(`afftdn=nr=${(6 + 30 * denoise).toFixed(1)}:nf=-32:tn=1`);
  if (fx?.voice) {
    chain.push(
      'highpass=f=75',
      'equalizer=f=220:t=q:w=1:g=-2',
      'equalizer=f=3200:t=q:w=1:g=3',
      'acompressor=threshold=0.1:ratio=3:attack=6:release=140:makeup=2',
      'alimiter=limit=0.95:level=false',
    );
  }
  if (fx?.preset && PRESETS[fx.preset]) chain.push(PRESETS[fx.preset]!);
  return chain;
}

const pending = new Map<string, Promise<string>>();

/** Path of the PCM file for a variant, making it if needed. */
export async function ensureVariant(v: AudioVariant): Promise<string> {
  await whenReady(v.mediaId);
  const dir = mediaDir(v.mediaId);
  const base = path.join(dir, 'audio.pcm');
  const key = variantKey(v);
  if (key === 'base') return base;
  if (!/^[a-z0-9-]+$/.test(key)) throw new Error('Unknown sound effect.');
  const file = path.join(dir, `audio-${key}.pcm`);
  if (fs.existsSync(file)) return file;
  let job = pending.get(file);
  if (!job) {
    job = (async () => {
      const tmp = `${file}.tmp`;
      const chain = filterChain(v.stretch, v.fx);
      await ffmpeg([
        '-f', 's16le', '-ar', String(AUDIO_RATE), '-ac', '2', '-i', base,
        '-af', chain.length ? chain.join(',') : 'anull',
        '-ar', String(AUDIO_RATE), '-ac', '2', '-c:a', 'pcm_s16le', '-f', 's16le', tmp,
      ]);
      commitFile(tmp, file);
      return file;
    })().finally(() => pending.delete(file));
    pending.set(file, job);
  }
  return job;
}
