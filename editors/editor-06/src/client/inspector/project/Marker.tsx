// A marker on the timeline, which can also be a chapter on YouTube.
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { frameToTime, timeToFrame } from '@shared/timing';
import type { Marker } from '@shared/types';
import { seekTo } from '../../edit/actions';
import { removeMarkers, updateMarker } from '../../edit/ops';
import { commit, selectMarker, useEditor } from '../../state/store';
import { Button, ColorField, IconButton, Row, Section, Switch, TextField, TimecodeField } from '../../ui';
import { tokenHex } from '../../timeline/colors';
import { gesture } from '../model/shared';
import { Actions } from '../parts/rows';
import { ChaptersPart } from './Chapters';

/** The colours of the timeline's own menu. Markers without one are grey. */
const palette = () => (['--danger', '--title', '--sound', '--clip', '--adjust'] as const).map(tokenHex);
const GREY = '#a5aca6';

export function MarkerPanel({ id }: { id: string }) {
  const project = useEditor((s) => s.project), visit = useRef(0), m = project?.markers?.find((x) => x.id === id);
  if (!project || !m) return null;
  const all = [...(project.markers ?? [])].sort((a, b) => a.t - b.t), at = all.indexOf(m), { fps } = project;
  const change = (label: string, patch: Partial<Omit<Marker, 'id'>>, coalesce?: string) => { commit(label, (p) => updateMarker(p, id, patch), coalesce ? { coalesce, within: Infinity } : {}); };
  const go = (to: Marker | undefined) => { if (to) { selectMarker(to.id); seekTo(to.t); } };
  return (
    <>
      <Section
        id="inspector.marker" title="Marker"
        action={<><IconButton icon={ChevronLeft} size="s" label="Marker before" disabled={!all[at - 1]} onClick={() => go(all[at - 1])} /><IconButton icon={ChevronRight} size="s" label="Marker after" disabled={!all[at + 1]} onClick={() => go(all[at + 1])} /></>}
      >
        <Row label="Name">
          <TextField value={m.name} maxLength={200} placeholder={m.chapter ? 'Chapter' : 'Marker'} onFocus={() => { visit.current++; }} onChange={(name) => change('Rename marker', { name }, `marker:${id}:${visit.current}`)} />
        </Row>
        <Row label="Time"><TimecodeField size="s" frame={timeToFrame(m.t, fps)} fps={fps} onCommit={(f) => change('Move marker', { t: frameToTime(f, fps) })} /></Row>
        <Row label="Colour" changed={!!m.color} onReset={() => change('Reset marker colour', { color: undefined })}>
          <ColorField value={m.color ?? GREY} swatches={palette()} {...gesture<string>('Change marker colour', (p, color) => updateMarker(p, id, { color }))} />
        </Row>
        <Row label="Chapter" hint="Chapters are listed for the description on YouTube."><Switch checked={!!m.chapter} onChange={(on) => change(on ? 'Make chapter' : 'Not a chapter', { chapter: on || undefined })} /></Row>
        <Actions><Button size="s" icon={Trash2} onClick={() => { commit('Delete marker', (p) => removeMarkers(p, [id])); }}>Delete marker</Button></Actions>
      </Section>
      {m.chapter && <ChaptersPart />}
    </>
  );
}
