// The audio engine. The browser's worker and the server's export both use it, so the video sounds like the preview.
export { SAMPLE_RATE, dbToGain, gainToDb, type PcmReader, type Range } from './base';
export { Mixer, type PcmNeed } from './mixer';
export { AUDIO_PRESETS } from './fx/presets';
export { PeakBuilder, buildPeaks } from './peaks';
export * from './analysis';
export { SFX, synthSfx, sfxToWav, type SfxCategory, type SfxInfo } from './sfx';
