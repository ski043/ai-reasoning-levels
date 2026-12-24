// Beats of music: the timeline shows them and cuts snap to them.
import { AudioWaveform, BookmarkPlus, X } from 'lucide-react';
import { useState } from 'react';
import type { AudioItem } from '@shared/types';
import { NAMES } from '../../app/words';
import { addMarkers, beatTimes, findItem, setProps } from '../../edit/ops';
import { commit, getProject, useEditor } from '../../state/store';
import { Button, IconButton, Menu, Section } from '../../ui';
import { detectBeatsOf } from '../../timeline/sound-tools';
import { useOnlyItem } from '../model/only';
import { Actions, Note } from '../parts/rows';

/** From the middle distance between beats, so a few that were missed do not matter. */
function tempo(beats: readonly number[]): number {
  const gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b);
  return gaps.length ? Math.round(60 / gaps[gaps.length >> 1]) : 0;
}

export function BeatsPart() {
  const only = useOnlyItem<AudioItem>(), media = useEditor((s) => (only ? s.media[only.item.mediaId] : undefined)), [busy, setBusy] = useState<string | null>(null);
  if (!only) return null;
  const beats = only.item.beats ?? [], used = beatTimes(only.item);
  const find = () => {
    const placed = findItem(getProject()!, only.id);
    if (!placed) return;
    setBusy(only.id);
    void detectBeatsOf(placed).finally(() => setBusy(null));
  };
  const mark = (every: number) => { commit('Add markers on beats', (p) => addMarkers(p, used.filter((_, i) => i % every === 0))); };
  return (
    <Section id="inspector.beats" title="Beats" hint="Shows the beats on the timeline. Cuts and clips snap to them.">
      {beats.length > 0 && <Note>{`${tempo(beats)} beats per minute, ${used.length} in this part.`}</Note>}
      <Actions>
        <Button size="s" icon={AudioWaveform} busy={busy === only.id} disabled={media?.derived.audio !== 'ready'} onClick={find}>{beats.length ? 'Detect again' : NAMES.beats}</Button>
        {used.length > 0 && (
          <Menu
            trigger={<Button size="s" icon={BookmarkPlus}>Add markers</Button>}
            items={[{ label: 'On every beat', onSelect: () => mark(1) }, { label: 'On every second beat', onSelect: () => mark(2) }, { label: 'On every fourth beat', onSelect: () => mark(4) }]}
          />
        )}
        {beats.length > 0 && <IconButton icon={X} size="s" label="Remove beats" onClick={() => { commit('Remove beats', (p) => setProps(p, [only.id], { beats: undefined })); }} />}
      </Actions>
    </Section>
  );
}
