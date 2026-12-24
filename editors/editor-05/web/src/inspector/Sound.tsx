import { useState } from 'react';
import { AudioLines, Captions, Gauge, Scissors, UnfoldHorizontal, Unlink } from 'lucide-react';
import type { SoundAnalysis } from '../../../shared/audio/analysis.ts';
import { SOUND_EFFECTS } from '../../../shared/audio/dsp.ts';
import type { AudioItem, AudioProps } from '../../../shared/model/types.ts';
import { heardOf } from '../../../shared/timeline/clip.ts';
import { mapItems, tidy } from '../edit/model.ts';
import { api } from '../lib/api.ts';
import { detachAudio, fitMusic } from '../state/actions.ts';
import { edit, openDialog, toast, useEditor } from '../state/editor.ts';
import { live } from '../state/live.ts';
import { decibels } from '../timeline/gestures.ts';
import { Button, Param, Section, Segmented } from '../ui/kit.tsx';
import { RecordingBox } from './Cameras.tsx';
import { Num, Select, Toggle, useCursor, useEntries, useFirst, usePatch } from './parts.tsx';
import { framesOf, valueAt } from '../state/keys.ts';

/** Volume, cleaning, tone and effects of sound. */

/** Loudness most video sites play at. */
const TARGET = -14;

export function SoundTab({ own }: { own: boolean }) {
  const entries = useEntries();
  const c = useFirst<AudioItem>();
  const patch = usePatch<AudioItem>();
  const speech = useEditor((s) => s.speech);
  const duckAmount = useEditor((s) => s.doc.master?.duckAmount ?? 0.7);
  const [busy, setBusy] = useState<'loud' | 'beats' | 'fit' | null>(null);
  const time = useCursor(framesOf(entries[0], ['volume']).length > 0);
  const sound = c.audio ?? {};
  const setSound = (label: string, key: string, change: (a: AudioProps) => AudioProps) => patch(label, `audio:${key}`, (x) => {
    const next = tidy(change(x.audio ?? {}));
    return { ...x, audio: Object.keys(next).length ? next : undefined };
  });

  const measure = async (): Promise<Map<string, SoundAnalysis>> => {
    const found = new Map<string, SoundAnalysis>();
    for (const id of new Set(entries.map((e) => heardOf(e.item as AudioItem).mediaId))) found.set(id, await api.analysis(id));
    return found;
  };
  const level = async () => {
    setBusy('loud');
    try {
      const all = await measure();
      let short = false;
      const done = edit('Set loudness', (p) => mapItems(p, new Set(entries.map((e) => e.id)), (e) => {
        const item = e.item as AudioItem;
        const lufs = all.get(heardOf(item).mediaId)?.lufs;
        if (lufs === null || lufs === undefined) return item;
        const wanted = 10 ** ((TARGET - lufs) / 20);
        if (wanted > 2) short = true;
        return { ...item, volume: Math.round(Math.min(2, wanted) * 1000) / 1000 };
      }));
      if (done) toast(short ? 'As loud as possible now. “Even out speech” makes quiet voices louder still.' : 'Loudness is −14 LUFS now, right for YouTube.', 'good');
    } catch (error) { toast((error as Error).message, 'bad'); }
    setBusy(null);
  };
  const beats = async () => {
    setBusy('beats');
    try {
      const all = await measure();
      const first = all.get(c.mediaId);
      if (!first || first.beats.length < 4) toast('No clear beat was found in this sound.');
      else {
        patch('Find beats', 'beats', (x) => ({ ...x, beats: all.get(x.mediaId)?.beats }));
        toast(`${first.bpm ? `${Math.round(first.bpm)} beats per minute. ` : ''}Clips snap to the beats now.`, 'good');
      }
    } catch (error) { toast((error as Error).message, 'bad'); }
    setBusy(null);
  };
  const role = sound.role ?? (own ? 'voice' : null);
  return (
    <>
      {own && <RecordingBox />}
      <Section title="Volume" id="volume" extra={<span className="aside mono">{decibels(valueAt(entries[0], 'volume', 1, time))}</span>}>
        <Num prop="volume" label="Volume" base={1} max={2} scale={100} unit="%" />
        <Toggle label="Muted" value={!!c.muted} onChange={(on) => patch(on ? 'Mute' : 'Unmute', 'muted', (x) => ({ ...x, muted: on || undefined }))} />
        <Button small wide disabled={!!busy} data-tip="Measures the sound and sets it to −14 LUFS" onClick={() => void level()}><Gauge size={14} />{busy === 'loud' ? 'Measuring…' : 'Set to YouTube loudness'}</Button>
      </Section>
      {!own && role === 'music' && (
        <Section title="Length" id="fit">
          <p className="hint">Repeats or shortens the music on the beat, so it ends with your video. After more cutting, press it again.</p>
          <Button small wide disabled={!!busy} onClick={() => { setBusy('fit'); void fitMusic(c.id).finally(() => setBusy(null)); }}><UnfoldHorizontal size={14} />{busy === 'fit' ? 'Listening…' : 'Make it as long as the video'}</Button>
        </Section>
      )}
      <Section title="Voice" id="voice">
        <Toggle label="Remove noise" tip="Takes away hiss, hum and fans" value={!!sound.denoise} onChange={(on) => setSound('Remove noise', 'denoise', (a) => ({ ...a, denoise: on || undefined }))} />
        <Toggle label="Even out speech" tip="Makes quiet words louder and loud ones softer" value={!!sound.enhance} onChange={(on) => setSound('Even out speech', 'enhance', (a) => ({ ...a, enhance: on || undefined }))} />
      </Section>
      <Section title="Role" id="role">
        <Segmented label="Role" value={role} options={[{ id: 'voice', label: 'Voice' }, { id: 'music', label: 'Music' }, { id: 'effect', label: 'Effect' }]} onChange={(next) => setSound('Change role', 'role', (a) => ({ ...a, role: next, duck: next === 'music' ? true : next === 'voice' ? undefined : a.duck }))} />
        <Toggle label="Make room for voices" tip="Gets quieter while someone speaks" value={!!sound.duck} onChange={(on) => setSound('Make room for voices', 'duck', (a) => ({ ...a, duck: on || undefined }))} />
        {sound.duck && <Param label="By how much" value={duckAmount} base={0.7} scale={100} unit="%" onChange={(v) => live('Change ducking', 'duck', (p) => ({ ...p, master: { ...p.master, duckAmount: v } }))} />}
      </Section>
      <Section title="Tone" id="tone" onReset={() => setSound('Reset tone', 'tone', (a) => ({ ...a, low: undefined, mid: undefined, high: undefined, pan: undefined, pitch: undefined }))}>
        <Num prop="audio:low" keyed={false} label="Bass" base={0} min={-1} max={1} step={0.01} scale={100} />
        <Num prop="audio:mid" keyed={false} label="Middle" base={0} min={-1} max={1} step={0.01} scale={100} />
        <Num prop="audio:high" keyed={false} label="Treble" base={0} min={-1} max={1} step={0.01} scale={100} />
        <Num prop="audio:pan" keyed={false} label="Left, right" base={0} min={-1} max={1} step={0.01} scale={100} />
        <Num prop="audio:pitch" keyed={false} label="Pitch" base={0} min={-12} max={12} step={0.5} digits={1} unit="st" />
      </Section>
      <Section title="Sound effect" id="soundfx">
        <Select label="Effect" value={sound.effect ?? ''} options={[{ id: '', label: 'None' }, ...SOUND_EFFECTS.map((e) => ({ id: e.id, label: e.label }))]} onChange={(id) => setSound('Change sound effect', 'effect', (a) => ({ ...a, effect: id || undefined, effectAmount: id ? a.effectAmount ?? 0.6 : undefined }))} />
        {sound.effect && <Num prop="audio:effectAmount" keyed={false} label="Strength" base={0.6} scale={100} unit="%" />}
      </Section>
      {!own && (
        <Section title="Beats" id="beats" onReset={c.beats ? () => patch('Remove beats', 'beats', (x) => ({ ...x, beats: undefined })) : undefined}>
          <p className="hint">{c.beats ? `${c.beats.length} beats are marked. Cuts snap to them.` : 'Marks every beat of the music, so cuts can land on it.'}</p>
          {!c.beats && <Button small wide disabled={!!busy} onClick={() => void beats()}><AudioLines size={14} />{busy === 'beats' ? 'Listening…' : 'Find the beats'}</Button>}
        </Section>
      )}
      {(entries.length === 1 || speech || own) && <Section title="Tools" id="soundtools">
        {entries.length === 1 && <Button small wide onClick={() => openDialog({ kind: 'silence', id: entries[0].id })}><Scissors size={14} />Cut out silent parts…</Button>}
        {speech && <Button small wide onClick={() => openDialog({ kind: 'transcribe' })}><Captions size={14} />Write captions from the speech…</Button>}
        {own && <Button small wide onClick={detachAudio}><Unlink size={14} />Detach the sound</Button>}
      </Section>}
    </>
  );
}
