// Everything that listens to sound instead of making it. Pure functions over s16 PCM or waveform data.
export { silentRanges, soundRanges, mergeRanges, speechThreshold, suggestThreshold, timelineActivity, type SilenceOptions, type TimelinePart } from './silence';
export { detectBeats, type Beats } from './beats';
export { LoudnessMeter, YOUTUBE_LOUDNESS, loudnessGain, type Loudness } from './loudness';
export { duckKeyframes, type DuckOptions } from './duck';
export { groupWords, scriptParts, splitCaptions, timeTranscript, type TimedText, type TranscriptOptions } from './captions';
