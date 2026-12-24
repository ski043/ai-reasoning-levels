// Nothing is selected: the video as a whole.
import { Ear, X } from 'lucide-react';
import { useState } from 'react';
import { dbToGain, gainToDb, YOUTUBE_LOUDNESS } from '@shared/audio';
import { projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import { allItems, captionsOf, cutClipIds, FIT_MODES, fitClips, fitMode, FORMATS, FRAME_RATES, isEmptyProject, reframe, setFps, setProject, setProjectSize, usedMedia, type ReframeMode } from '../../edit/ops';
import { toTranscript } from '../../edit/srt';
import { commit, getMedia, useEditor } from '../../state/store';
import { Button, ColorField, IconButton, NumberField, ProgressBar, Row, Section, Select, SliderField, stored, TextField, type SelectOption } from '../../ui';
import { useProjectColors } from '../model/colors';
import { gesture } from '../model/shared';
import { Actions, Note } from '../parts/rows';
import { aspectName, fpsText, NAMES } from '../../app/words';
import { ChaptersPart } from './Chapters';
import { checkLoudness, stopCheck, useLoudness } from './loudness';
import css from './Project.module.css';

export function ProjectPanel() {
  return <><FormatPart /><SoundPart /><ChaptersPart /><FactsPart /></>;
}

// ---------------------------------------------------------------- format

const BLACK = '#000000', CUSTOM = 'custom';
/** The way that was chosen last, here or in the format menu. It counts when the clips themselves do not say. */
const lastFit = stored<ReframeMode>('reframe', 'fill');
const RATIO: Record<string, string> = { youtube: '16:9', shorts: '9:16', 'youtube-4k': '16:9', 'youtube-1440': '16:9', square: '1:1', portrait: '4:5', cinema: '21:9' };
const setVolume = (p: Project, v: number) => setProject(p, { master: Math.abs(v - 1) < 1e-4 ? undefined : { ...p.master, volume: Math.round(v * 1e4) / 1e4 } });

function FormatPart() {
  const p = useEditor((s) => s.project), swatches = useProjectColors(), last = lastFit.use(), [own, setOwn] = useState(false);
  const fits = useEditor((s) => { void s.media; return s.project && fitMode(s.project, getMedia); }), mode = fits === 'mixed' || !fits ? last : fits;
  if (!p) return null;
  const empty = isEmptyProject(p), known = FORMATS.find((f) => f.width === p.width && f.height === p.height);
  const resize = (label: string, w: number, h: number) => { commit(label, (now, ctx) => (empty || w / h === now.width / now.height ? setProjectSize(now, w, h, ctx.media) : reframe(now, w, h, ctx.media, mode))); };
  const refit = (to: ReframeMode) => {
    lastFit.set(to);
    if (fits) commit(`Fit clips: ${FIT_MODES.find((f) => f.value === to)!.label.toLowerCase()}`, (now, ctx) => fitClips(now, to, ctx.media));
  };
  const formats: SelectOption[] = [...FORMATS.map((f) => ({ value: f.id, label: f.label, detail: `${RATIO[f.id]}, ${Math.min(f.width, f.height)}p` })), { value: CUSTOM, label: 'Another size' }];
  const rates = [...new Set([...FRAME_RATES, p.fps])].sort((a, b) => a - b).map((v) => ({ value: v, label: fpsText(v) }));
  return (
    <Section id="inspector.format" title="Video">
      <Row label="Name"><TextField value={p.name} maxLength={200} selectOnFocus onCommit={(name) => { if (name.trim()) commit('Rename project', (now) => setProject(now, { name: name.trim() })); }} /></Row>
      <Row label={NAMES.size}>
        <Select width="100%" value={own ? CUSTOM : known?.id ?? CUSTOM} options={formats} onChange={(id) => { const f = FORMATS.find((x) => x.id === id); setOwn(!f); if (f) resize(`Change size to ${aspectName(f.width, f.height)}`, f.width, f.height); }} />
      </Row>
      {(own || !known) && (
        <Row label="Pixels">
          <NumberField wide prefix="W" label="Width" unit="px" min={16} max={7680} step={2} value={p.width} onChange={(w) => { if (w !== p.width) resize('Change width', w, p.height); }} />
          <NumberField wide prefix="H" label="Height" unit="px" min={16} max={7680} step={2} value={p.height} onChange={(h) => { if (h !== p.height) resize('Change height', p.width, h); }} />
        </Row>
      )}
      {!empty && (
        <Row label="Clips" hint={<>{FIT_MODES.map((f) => <p key={f.value}><strong>{f.label}</strong>: {f.help}</p>)}<p>It counts at once and for every size you choose later.</p></>}>
          <Select<ReframeMode> width="100%" value={fits === 'mixed' ? null : mode} placeholder="Different" options={FIT_MODES.map((f) => ({ value: f.value, label: f.label }))} onChange={refit} />
        </Row>
      )}
      <Row label="Frame rate"><Select<number> width="100%" value={p.fps} options={rates} onChange={(fps) => { commit('Change frame rate', (now, ctx) => setFps(now, ctx, fps)); }} /></Row>
      <Row label="Background" changed={!!p.background && p.background !== BLACK} onReset={() => { commit('Reset background', (now) => setProject(now, { background: undefined })); }} hint="Behind clips that do not fill the picture, and in gaps.">
        <ColorField value={p.background ?? BLACK} swatches={swatches} {...gesture<string>('Change background', (now, c) => setProject(now, { background: c === BLACK ? undefined : c }))} />
      </Row>
    </Section>
  );
}

// ---------------------------------------------------------------- sound

const near = (lufs: number) => Math.abs(lufs - YOUTUBE_LOUDNESS) < 0.75;
/** Numbers for the ear are mostly below zero, with a real minus: "−14 LUFS". */
const lufsText = (v: number | string) => `${String(v).replace('-', '−')} LUFS`;
const shown = (gain: number) => (gain > 0 ? `${gainToDb(gain).toFixed(1).replace('-', '−')} dB` : 'silent');

function SoundPart() {
  const volume = useEditor((s) => s.project?.master?.volume ?? 1), quiet = useEditor((s) => !s.project || !allItems(s.project).some((x) => 'volume' in x.item && s.media[(x.item as { mediaId?: string }).mediaId ?? '']?.hasAudio));
  const check = useLoudness(), { result } = check, lufs = result?.integrated ?? null;
  const fix = lufs === null ? null : Math.min(2, volume * dbToGain(YOUTUBE_LOUDNESS - lufs));
  return (
    <Section id="inspector.master" title="Sound of the whole video">
      <SliderField label="Volume" value={volume} min={0} max={2} step={0.01} scale={100} unit="%" snaps={[1]} defaultValue={1} {...gesture<number>('Change main volume', setVolume)} />
      {check.state === 'running' && (
        <>
          <Note>{`Listening to the video, ${Math.round(check.progress * 100)} %`}</Note>
          <div className={css.running}><ProgressBar value={check.progress} label="Listening to the video" /><IconButton icon={X} size="s" label="Stop listening" onClick={stopCheck} /></div>
        </>
      )}
      {result && (
        <div className={css.loudness} data-stale={check.stale || undefined}>
          <Scale lufs={lufs} />
          <dl className={css.facts}>
            <dt>Loudness</dt><dd>{lufs === null ? 'Silent' : lufsText(lufs.toFixed(1))}</dd>
            <dt>Highest peak</dt><dd>{shown(result.truePeak)}</dd>
          </dl>
        </div>
      )}
      {result && <Note tone={check.stale || (lufs !== null && !near(lufs)) ? 'warn' : undefined}>{verdict(lufs, check.stale)}</Note>}
      {check.state === 'failed' && <Note tone="warn">The sound could not be read. Check that Rushes is still running, then try again.</Note>}
      {check.state === 'none' && <Note>{quiet ? 'Nothing in this video has sound yet.' : `YouTube plays videos at ${lufsText(YOUTUBE_LOUDNESS)}. Louder ones are turned down, quiet ones stay quiet.`}</Note>}
      <Actions>
        <Button size="s" icon={Ear} disabled={quiet || check.state === 'running'} onClick={checkLoudness}>{result || check.state === 'failed' ? 'Check again' : 'Check loudness'}</Button>
        {fix !== null && lufs !== null && !near(lufs) && !check.stale && check.state === 'done' && Math.abs(fix - volume) > 0.005 && (
          <Button size="s" variant="primary" onClick={() => { commit('Match YouTube loudness', (p) => setVolume(p, fix)); checkLoudness(); }}>{`Set volume to ${Math.round(fix * 100)} %`}</Button>
        )}
      </Actions>
    </Section>
  );
}

function verdict(lufs: number | null, stale: boolean): string {
  if (stale) return 'The sound has changed since this check.';
  if (lufs === null) return 'There is nothing to hear in this video.';
  if (near(lufs)) return 'Just right for YouTube.';
  const by = Math.abs(lufs - YOUTUBE_LOUDNESS).toFixed(1);
  return lufs > YOUTUBE_LOUDNESS ? `${by} dB louder than YouTube plays videos. It would be turned down.` : `${by} dB quieter than other videos on YouTube.`;
}

const LOW = -30, HIGH = -6, share = (v: number) => `${Math.min(1, Math.max(0, (v - LOW) / (HIGH - LOW))) * 100}%`;
/** Where the video lies between quiet and loud, with a mark at what YouTube plays. */
const Scale = ({ lufs }: { lufs: number | null }) => (
  <div className={css.scale} aria-hidden>
    <span className={css.target} style={{ left: share(YOUTUBE_LOUDNESS) }} />
    {lufs !== null && <span className={css.needle} style={{ left: share(lufs) }} />}
  </div>
);

// ---------------------------------------------------------------- facts

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
function length(seconds: number): string {
  const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return [h && `${h} h`, (h || m) && `${m} min`, `${s % 60} s`].filter(Boolean).join(' ');
}

function FactsPart() {
  const p = useEditor((s) => s.gesture?.start ?? s.project);
  if (!p) return null;
  const cuts = cutClipIds(p).length, duration = projectDuration(p), captions = captionsOf(p), words = toTranscript(captions).split(/\s+/).filter(Boolean).length;
  const own = p.titles.length - captions.length, main = p.clips.reduce((a, c) => Math.max(a, c.start), 0);
  const facts: [string, string][] = [
    ['Length', length(duration)], ['Clips', count(p.clips.length, 'clip', 'clips')],
    ...(cuts ? [['Pace', `a cut every ${(main / cuts).toFixed(1)} s`] as [string, string]] : []),
    ...(p.overlays?.length ? [['On top', count(p.overlays.length, 'item', 'items')] as [string, string]] : []),
    ...(own ? [['Titles', String(own)] as [string, string]] : []),
    ...(p.audio.length ? [['Sounds', String(p.audio.length)] as [string, string]] : []),
    ...(captions.length ? [['Captions', `${captions.length}, ${count(words, 'word', 'words')}`] as [string, string]] : []),
    ['Files used', String(usedMedia(p).size)],
  ];
  return (
    <Section id="inspector.facts" title="Facts">
      <dl className={css.facts}>{facts.flatMap(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}-v`}>{v}</dd>])}</dl>
    </Section>
  );
}
