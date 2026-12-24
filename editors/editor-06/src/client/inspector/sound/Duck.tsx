// Music that gets quieter while people speak.
import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AudioItem } from '@shared/types';
import { findItem } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { Button, Menu, Row, Section, SliderField, toast } from '../../ui';
import { gesture, MIXED, useScope, useShared } from '../model/shared';
import { Actions, Note } from '../parts/rows';
import { chooseTracks, loadVoices, tracksFor } from './following';
import { applyDuck, DUCK, isSpokenOver, isStale, removeDuck, sourcesOf, useSpeech, type Duck } from './speech';

export function DuckPart() {
  const { ids } = useScope(), key = ids.join();
  const project = useEditor((s) => s.gesture?.start ?? s.project), media = useEditor((s) => s.media);
  const sources = useMemo(() => (project ? sourcesOf(project, media, ids) : []), [project, media, ids]);
  // Which tracks a curve was made from can only be seen once all of them have been heard.
  const [loaded, setLoaded] = useState<typeof project>(null);
  useEffect(() => { let on = true; if (project) void loadVoices(project, media).then(() => { if (on) setLoaded(project); }); return () => { on = false; }; }, [project, media]);
  const [picked, setPicked] = useState<{ key: string; tracks: readonly string[] } | null>(null);
  const tracks = useMemo(() => {
    if (picked?.key === key) return picked.tracks;
    return project ? tracksFor(project, media, ids) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, key, project, media, ids, loaded]);
  const speech = useSpeech(ids, tracks), shared = useShared((it) => (it as AudioItem).duck ?? null);
  const on = shared !== null, now: Duck = shared === MIXED || !shared ? DUCK : shared;
  const stale = useMemo(() => on && !!speech && !!project && ids.some((id) => { const x = findItem(project, id); return !!x && isStale(x.item as AudioItem, speech); }), [on, speech, project, ids]);

  const make = (label: string, d: Duck) => {
    if (!speech || !project) return;
    if (!ids.some((id) => { const x = findItem(project, id); return !!x && isSpokenOver(x.item as AudioItem, speech); })) {
      toast({ id: 'duck', title: 'Nobody speaks while this music plays', detail: 'Check under "Listens to" which tracks the voices are on.' });
      return;
    }
    commit(label, (p) => applyDuck(p, ids, speech, d));
  };
  const listen = (track: string) => {
    const next = tracks.includes(track) ? tracks.filter((t) => t !== track) : [...tracks, track];
    chooseTracks(ids, next);
    setPicked({ key, tracks: next });
  };
  const row = (name: keyof Duck, more: { label: string; min: number; max: number; step: number; unit: string; hint?: string }) => (
    <SliderField {...more} value={shared === MIXED ? null : now[name]} defaultValue={DUCK[name]} disabled={!speech} {...gesture<number>('Change lowering', (p, v) => (speech ? applyDuck(p, ids, speech, { ...now, [name]: v }) : p))} />
  );
  const names = sources.filter((s) => tracks.includes(s.key)).map((s) => s.name);
  return (
    <Section
      id="inspector.duck" title="Lower while people speak" enabled={on} changed={shared === MIXED || JSON.stringify(now) !== JSON.stringify(DUCK)} onReset={() => make('Reset lowering', DUCK)}
      onEnabledChange={(next) => { if (next) make('Lower music while people speak', DUCK); else commit('Stop lowering music', (p) => removeDuck(p, ids)); }}
    >
      {row('amount', { label: 'By', min: 3, max: 30, step: 0.5, unit: 'dB' })}
      {row('attack', { label: 'Goes down in', min: 0.05, max: 2, step: 0.05, unit: 's' })}
      {row('release', { label: 'Comes back in', min: 0.1, max: 4, step: 0.05, unit: 's' })}
      <Row label="Listens to">
        <Menu
          trigger={<Button size="s" iconEnd={ChevronDown}>{names.length === 0 ? 'Nothing' : names.length === 1 ? names[0] : `${names.length} tracks`}</Button>}
          items={sources.length ? sources.map((s) => ({ kind: 'check', label: s.name, checked: tracks.includes(s.key), onSelect: () => listen(s.key) })) : [{ kind: 'heading', label: 'No other track has sound' }]}
        />
      </Row>
      {stale && <Note tone="warn">The volume curve is not the one these settings give. It stays as it is until you update it.</Note>}
      {stale && <Actions><Button size="s" onClick={() => make('Renew lowering', now)}>Update</Button></Actions>}
      {!speech && <Note>Listening for voices</Note>}
    </Section>
  );
}
