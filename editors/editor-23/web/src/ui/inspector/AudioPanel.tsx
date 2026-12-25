// Volume, fades, clean-up and silence cutting for sounds and for the sound of videos.
import { Repeat, Unlink, Volume2 } from 'lucide-react';
import * as cmd from '../../timeline/commands.ts';
import * as ops from '../../state/ops.ts';
import { setMuted } from '../../state/ops.ts';
import type { Found } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { clipDuration } from '../../../../shared/timeline.ts';
import type { AudioClip, AudioFx, Clip } from '../../../../shared/types.ts';
import { Field, Section, Segmented, Toggle } from '../common/fields.tsx';
import { decibels, percent, secs } from '../common/Slider.tsx';
import { removeKeys } from '../props.ts';
import { SilencePanel } from './Silence.tsx';
import { normalizeSounds } from '../common/clipActions.ts';
import { ItemSlider, PropSlider, editEach, editItems, idsOf, shared } from './common.tsx';
import { DuckSection, SoundSourceSection, UseOn } from './extras.tsx';

const clipOf = (f: Found) => f.item as Clip;

/** the pieces of one looped bed, first to last, when that is exactly what is selected */
export function loopedBed(items: Found[]): Found[] | null {
  const id = (items[0]?.item as AudioClip | undefined)?.fill?.id;
  const all = useEditor.getState().project?.audio.filter((a: AudioClip) => a.fill?.id === id).length;
  if (!id || all !== items.length || !items.every((f) => (f.item as AudioClip).fill?.id === id)) return null;
  return [...items].sort((a, b) => a.item.start - b.item.start);
}
const fx = (c: Clip): AudioFx => (c.audioFx ??= {});

/** the further sound tracks of the selected clips' files, each at its own level */
function ExtraSoundSection({ items }: { items: Found[] }) {
  const media = useEditor((s) => s.media);
  const tracks = [...new Set(items.flatMap((f) => clipOf(f).extraSound?.map((x) => x.mediaId) ?? []))];
  if (!tracks.length) return null;
  const entry = (c: Clip, id: string) => c.extraSound?.find((x) => x.mediaId === id);
  return (
    <Section title="More sound tracks" id="extra-sound">
      {tracks.map((id) => {
        const having = items.filter((f) => entry(clipOf(f), id));
        // "take - Desktop.flac" reads as "Desktop"
        const name = media[id]?.name.replace(/\.flac$/i, '').split(' - ').pop() ?? 'Missing file';
        const label = name.charAt(0).toUpperCase() + name.slice(1);
        return (
          <div key={id}>
            <ItemSlider<Clip> items={having} label={label} min={0} max={2} step={0.01} def={1} get={(c) => entry(c, id)?.volume ?? 1} set={(c, v) => void (entry(c, id)!.volume = v)} {...percent} />
            <button className="btn wide-button" aria-label={`Remove ${label}`} onClick={() => useEditor.getState().apply('Remove sound track', (d) => ops.removeExtraSound(d, idsOf(having), id))}>
              Remove {label}
            </button>
          </div>
        );
      })}
      <p className="hint">The volume above is the first track’s. Fades, speed, cuts and Mute apply to all of them.</p>
    </Section>
  );
}

export function AudioPanel({ items }: { items: Found[] }) {
  const media = useEditor((s) => s.media);
  const ids = idsOf(items);
  const muted = shared(items, (f) => !!clipOf(f).muted);
  const voice = shared(items, (f) => !!clipOf(f).audioFx?.voice);
  const role = shared(items, (f) => (f.item as AudioClip).role ?? 'sfx');
  const sounds = items.every((f) => f.kind === 'audio');
  const detachable = items.filter((f) => f.kind !== 'audio' && !clipOf(f).muted && (clipOf(f).soundFrom || media[clipOf(f).mediaId]?.hasAudio));
  // a looped bed fades at its two ends, not at every repeat
  const bed = loopedBed(items);
  const fade = (key: 'fadeIn' | 'fadeOut', label: string) => {
    const project = useEditor.getState().project!;
    const targets = ops.fadeTargets(project, ids, key === 'fadeIn' ? 'in' : 'out');
    const ends = targets.map((id) => ops.findItem(project, id)!);
    const longest = Math.min(...ends.map((f) => clipDuration(clipOf(f))));
    return <ItemSlider<Clip> items={ends} label={label} min={0} max={Math.min(10, longest)} step={0.05} def={0} get={(c) => c[key] ?? 0} set={(c, v) => void (c[key] = Math.min(v, clipDuration(c)))} {...secs} />;
  };
  const eq = (band: 'low' | 'mid' | 'high', label: string) => (
    <ItemSlider<Clip>
      items={items}
      label={label}
      min={-18}
      max={18}
      step={0.5}
      def={0}
      origin={0}
      get={(c) => c.audioFx?.eq?.[band] ?? 0}
      set={(c, v) => void (fx(c).eq = { ...c.audioFx?.eq, [band]: v })}
      {...decibels}
    />
  );
  return (
    <>
      <Section
        title="Volume"
        modified={items.some((f) => clipOf(f).volume !== 1 || clipOf(f).muted || clipOf(f).fadeIn || clipOf(f).fadeOut || clipOf(f).keyframes?.volume)}
        onReset={() =>
          editEach('Reset volume', ids, (f, d) => {
            removeKeys(f, 'volume');
            Object.assign(clipOf(f), { volume: 1, fadeIn: 0, fadeOut: 0 });
            setMuted(d, ids, false);
          })
        }
      >
        <PropSlider items={items} prop="volume" label="Volume" min={0} max={2} step={0.01} def={1} {...percent} />
        <Toggle label="Mute" checked={muted.value && !muted.mixed} onChange={(on) => useEditor.getState().apply(on ? 'Mute' : 'Unmute', (d) => setMuted(d, ids, on))} />
        {fade('fadeIn', 'Fade in')}
        {fade('fadeOut', 'Fade out')}
        <div className="btn-row">
          <button className="btn" onClick={() => void normalizeSounds(ids)} data-tip="Raise or lower so that the loudest moment is just below full scale">
            <Volume2 size={13} /> Normalize
          </button>
          {detachable.length > 0 && (
            <button className="btn" onClick={() => cmd.detachSelectedAudio(idsOf(detachable))} data-tip="Put the sound on its own track">
              <Unlink size={13} /> Detach
            </button>
          )}
        </div>
        {sounds && (
          <Field label="Role" tip="Music is turned down under speech when ducking is on">
            <Segmented
              className="wide"
              label="Role of the sound"
              value={role.mixed ? null : role.value}
              onChange={(v) => editItems<AudioClip>('Sound role', ids, (c) => void (c.role = v))}
              options={[
                { value: 'music', label: 'Music' },
                { value: 'voice', label: 'Voice' },
                { value: 'sfx', label: 'Effect' },
              ]}
            />
          </Field>
        )}
        {sounds && role.value !== 'voice' && (bed ? (
          <p className="hint">This music repeats until the video ends and follows when the video gets longer or shorter.</p>
        ) : items.length === 1 && (
          <button className="btn wide-button" onClick={() => cmd.fillVideoWithMusic(ids[0])} data-tip="Repeat it back to back to the end of the video, with a fade at the end">
            <Repeat size={13} /> Fill the video with this music
          </button>
        ))}
      </Section>
      {!sounds && <ExtraSoundSection items={items} />}
      {sounds && items.some((f) => (f.item as AudioClip).role === 'music') && <DuckSection />}
      {!sounds && <SoundSourceSection items={items} />}
      <Section
        title="Clean up"
        id="audiofx"
        modified={items.some((f) => clipOf(f).audioFx && (clipOf(f).audioFx!.denoise || clipOf(f).audioFx!.voice || Object.values(clipOf(f).audioFx!.eq ?? {}).some(Boolean)))}
        onReset={() => editItems<Clip>('Reset sound clean-up', ids, (c) => void delete c.audioFx)}
      >
        <ItemSlider<Clip> items={items} label="Denoise" tip="Removes steady background noise such as hiss and hum" min={0} max={1} def={0} get={(c) => c.audioFx?.denoise ?? 0} set={(c, v) => void (fx(c).denoise = v)} {...percent} />
        <Toggle label="Enhance voice" checked={voice.value && !voice.mixed} onChange={(on) => editItems<Clip>('Enhance voice', ids, (c) => void (fx(c).voice = on))} tip="Cuts rumble, adds presence and evens out the loudness" />
      </Section>
      <Section title="Equalizer" id="eq" closed modified={items.some((f) => Object.values(clipOf(f).audioFx?.eq ?? {}).some(Boolean))} onReset={() => editItems<Clip>('Reset equalizer', ids, (c) => void delete c.audioFx?.eq)}>
        {eq('low', 'Bass')}
        {eq('mid', 'Mids')}
        {eq('high', 'Treble')}
      </Section>
      <Section title="Cut silences" id="silence" closed>
        <SilencePanel ids={ids} />
      </Section>
      <UseOn items={items} groups={['sound']} what="Sound settings" />
    </>
  );
}
