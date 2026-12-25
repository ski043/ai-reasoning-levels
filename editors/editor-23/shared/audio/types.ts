// Contract of the sound mixer. The same code mixes the preview and the export.
import type { AudioAnalysis } from '../types.ts';

export interface PcmSource {
  /** samples per channel at 48 kHz */
  readonly length: number;
  /** copy [start, start+count) into l and r; anything outside the file is zero */
  read(start: number, count: number, l: Float32Array, r: Float32Array): void;
}

export interface AudioProvider {
  pcm(mediaId: string): PcmSource | null;
  analysis(mediaId: string): AudioAnalysis | null;
}

export interface SourceRange {
  mediaId: string;
  from: number; // sample, inclusive
  to: number; // sample, exclusive
}

export interface Mixer {
  /** samples in the whole film: round(projectDuration * 48000) */
  readonly length: number;
  /** which source samples `render(start, count)` will read */
  needs(start: number, count: number): SourceRange[];
  /** overwrite l and r with the finished mix of [start, start+count) */
  render(start: number, count: number, l: Float32Array, r: Float32Array): void;
}

// shared/audio/mixer.ts exports:
//   createMixer(project: ProjectData, media: MediaMap, provider: AudioProvider): Mixer
// shared/audio/analysis.ts exports:
//   analyzeAudio(source: PcmSource): AudioAnalysis
