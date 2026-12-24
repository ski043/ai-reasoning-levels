// How loud something is and how it sounds.
import { Volume2, VolumeX } from 'lucide-react';
import { dbToGain, gainToDb } from '@shared/audio';
import type { AudioFx, Clip, Project } from '@shared/types';
import { NAMES } from '../../app/words';
import { useCommand } from '../../edit/commands';
import { findItem, normaliseVolume, setProps, TARGET_LOUDNESS } from '../../edit/ops';
import { commit, getMedia, useEditor } from '../../state/store';
import { Button, NumberField, Row } from '../../ui';
import { useAnimated } from '../model/animated';
import { field, MIXED, orNull, prop, useLens, useScope, useShared, type Lens } from '../model/shared';
import { Chips } from '../parts/Chips';
import { Part } from '../parts/Part';
import { Actions, AnimatedRow, Note, NumberRow } from '../parts/rows';
import { presetOf, SOUND_PRESETS } from './presets';
import { scaleVolume } from './speech';

const MUTED = prop('muted', false), LEVEL_LENSES = [MUTED], LEVEL_PROPS = ['volume', 'pan'] as const;
/** Lowered music: its keyframes follow from the normal volume. */
const NORMAL_VOLUME: Lens<number> = { initial: 1, get: (it) => (it as Clip).volume, set: (it, v) => scaleVolume(it as Clip, v) };
const VOLUME = { label: 'Volume', min: 0, max: 2, step: 0.01, scale: 100, unit: '%', snaps: [1] };
/** Quieter than this is silence. */
const FLOOR = -60;

export function LevelPart() {
  const ducked = useShared((it) => !!(it as Clip).duck), volume = useAnimated('volume', 'volume'), normal = useLens(NORMAL_VOLUME, 'volume'), muted = useLens(MUTED, 'mute');
  const now = ducked === true ? normal : volume;
  return (
    <Part id="level" title="Volume" lenses={LEVEL_LENSES} props={LEVEL_PROPS}>
      {ducked === true ? <NumberRow {...VOLUME} lens={NORMAL_VOLUME} hint="The volume while nobody speaks. The lowered parts go along with it." /> : <AnimatedRow {...VOLUME} prop="volume" defaultValue={1} />}
      <Row label="Decibels">
        <NumberField
          label="Volume in decibels" width={76} unit="dB" min={FLOOR} max={6} step={0.5} precision={1} defaultValue={0} value={now.value === null ? null : Math.max(FLOOR, gainToDb(now.value))}
          onStart={now.onStart} onEnd={now.onEnd} onCancel={now.onCancel} onChange={(db) => now.onChange(db <= FLOOR ? 0 : dbToGain(db))}
        />
        <Button size="s" variant={muted.value ? 'secondary' : 'quiet'} icon={muted.value ? VolumeX : Volume2} aria-pressed={muted.value === true} onClick={() => muted.put(muted.value !== true)}>{muted.value ? 'Muted' : 'Mute'}</Button>
      </Row>
      <AnimatedRow prop="pan" label="Left, right" what="balance" min={-1} max={1} step={0.01} scale={100} origin={0} snaps={[0]} signed unit="%" defaultValue={0} />
      <LoudnessRow />
    </Part>
  );
}

const loudness = (p: Project | null, id: string) => { const it = p && (findItem(p, id)?.item as Clip | undefined); return it ? getMedia(it.mediaId)?.loudness ?? null : null; };

/** Brings every item to what YouTube plays at, so nobody has to reach for the volume between two clips. */
function LoudnessRow() {
  const { ids } = useScope();
  // The media is part of the question, so new measurements are seen.
  const measured = useEditor((s) => { void s.media; return ids.filter((id) => loudness(s.project, id) !== null).length; });
  const pending = useEditor((s) => ids.some((id) => { const it = s.project && (findItem(s.project, id)?.item as Clip | undefined); return !!it && s.media[it.mediaId]?.derived.audio === 'pending'; }));
  const only = useEditor((s) => (ids.length === 1 ? loudness(s.project, ids[0]) : null)), volume = useShared((it) => (it as Clip).volume);
  const done = useEditor((s) => {
    const p = s.project && normaliseVolume(s.project, ids, getMedia);
    // A difference that nobody hears.
    return !!p && ids.every((id) => { const a = findItem(s.project!, id)?.item as Clip | undefined, b = findItem(p, id)?.item as Clip | undefined; return !a || !b || Math.abs(gainToDb(a.volume) - gainToDb(b.volume)) < 0.5; });
  });
  if (!measured) return pending ? <Note>The loudness is still being measured.</Note> : null;
  const plays = only !== null && volume !== MIXED && volume > 0 ? only + gainToDb(volume) : null;
  return (
    <>
      <Actions>
        <Button size="s" disabled={done} onClick={() => { commit(NAMES.loudness, (p) => normaliseVolume(p, ids, getMedia)); }}>{done ? 'Matches YouTube' : NAMES.loudness}</Button>
      </Actions>
      {plays !== null && <Note>{`Plays at ${plays.toFixed(1)} LUFS. YouTube plays videos at ${TARGET_LOUDNESS}.`.replaceAll('-', '−')}</Note>}
    </>
  );
}

// ---------------------------------------------------------------- effects

const fx = (name: keyof AudioFx) => field('audioFx', name, 0);
const VOICE = fx('voice'), DENOISE = fx('denoise'), BASS = fx('bass'), MID = fx('mid'), TREBLE = fx('treble'), COMPRESSOR = fx('compressor'), REVERB = fx('reverb'), ECHO = fx('echo'), PITCH = fx('pitch');
const PRESET = field('audioFx', 'preset', 'none');
const FX_LENSES = [VOICE, DENOISE, BASS, MID, TREBLE, COMPRESSOR, REVERB, ECHO, PITCH, PRESET];
const share = { min: 0, max: 1, step: 0.01, scale: 100, unit: '%' }, tone = { min: -12, max: 12, step: 0.5, precision: 1, origin: 0, snaps: [0], signed: true, unit: 'dB' };

export function PresetPart() {
  const { style } = useScope(), now = useShared((it) => presetOf((it as Clip).audioFx) ?? '');
  const pick = (id: string) => {
    const preset = SOUND_PRESETS.find((s) => s.id === id)!;
    commit(`Sound: ${preset.name}`, (p) => setProps(p, style, { audioFx: Object.keys(preset.fx).length ? preset.fx : undefined }));
  };
  return (
    <Part id="sound-preset" title="Sound style" lenses={FX_LENSES}>
      <Chips label="Sound style" choices={SOUND_PRESETS} value={orNull(now) || null} onPick={pick} />
    </Part>
  );
}

const VOICE_LENSES = [VOICE, DENOISE], TONE_LENSES = [BASS, MID, TREBLE, COMPRESSOR], SPACE_LENSES = [REVERB, ECHO, PITCH];
export function VoicePart() {
  return (
    <Part id="voice" title="Voice" lenses={VOICE_LENSES}>
      <NumberRow lens={VOICE} label="Clean up" what="voice clean-up" {...share} hint="Takes away rumble, brings words forward and evens out loud and quiet ones." />
      <NumberRow lens={DENOISE} label="Less noise" what="noise reduction" {...share} hint="Takes away steady noise such as fans, traffic and hiss. Too much makes voices sound hollow." />
    </Part>
  );
}
export function TonePart() {
  return (
    <Part id="sound-tone" title="Tone" lenses={TONE_LENSES} defaultOpen={false}>
      <NumberRow lens={BASS} label="Bass" {...tone} />
      <NumberRow lens={MID} label="Middle" {...tone} />
      <NumberRow lens={TREBLE} label="Treble" {...tone} />
      <NumberRow lens={COMPRESSOR} label="Even out" what="compressor" {...share} hint="A compressor: loud and quiet parts come closer together." />
    </Part>
  );
}
export function SpacePart() {
  return (
    <Part id="sound-space" title="Room and pitch" lenses={SPACE_LENSES} defaultOpen={false}>
      <NumberRow lens={REVERB} label="Reverb" {...share} />
      <NumberRow lens={ECHO} label="Echo" {...share} />
      <NumberRow lens={PITCH} label="Pitch" min={-12} max={12} step={1} precision={1} origin={0} snaps={[0]} signed unit="st" hint="In semitones: 12 is one octave." />
    </Part>
  );
}

/** Sound and picture of a video as two items, and back. */
export function DetachRow() {
  const detach = useCommand('detach-audio'), reattach = useCommand('reattach-audio');
  if (!detach.enabled && !reattach.enabled) return null;
  return (
    <Actions>
      {detach.enabled && <Button size="s" icon={detach.icon} onClick={detach.run}>{detach.title}</Button>}
      {reattach.enabled && <Button size="s" icon={reattach.icon} onClick={reattach.run}>{reattach.title}</Button>}
    </Actions>
  );
}
