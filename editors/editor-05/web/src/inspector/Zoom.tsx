import { ScanSearch } from 'lucide-react';
import { LARGEST_ZOOM } from '../../../shared/model/schema.ts';
import type { Adjustment, Zoom } from '../../../shared/model/types.ts';
import { finderOf } from '../engine/finder.ts';
import { useEditor } from '../state/editor.ts';
import { showFrame } from '../state/zooming.ts';
import { Button, Row, Section, Segmented } from '../ui/kit.tsx';
import { FollowBox } from './Follow.tsx';
import { KeyList } from './Motion.tsx';
import { Num, useEntries, useFirst, usePatch } from './parts.tsx';
import { Timing } from './Things.tsx';

/** How close the camera gets, to which part of the picture, and how it moves there. */
export function ZoomTab() {
  const entries = useEntries();
  const { zoom } = useFirst<Adjustment>();
  const patch = usePatch<Adjustment>();
  const p = useEditor((s) => s.doc);
  const shown = useEditor((s) => s.handles === 'zoom');
  const [e] = entries;
  const one = entries.length === 1;
  const { before, next } = one ? finderOf(p).chain(e.id) : { before: false, next: false };
  const most = Math.max(0.1, Math.min(10, ...entries.map((x) => x.end - x.start)));
  return (
    <>
      <section className="section open">
        <div className="inside top">
          <Num prop="zoom:by" label="Closer" base={2} min={1} max={LARGEST_ZOOM} log step={0.1} digits={1} unit="×" />
          <Num prop="zoom:x" label="Sideways" base={0.5} zero={0.5} min={-0.5} max={0.5} scale={100} unit="%" />
          <Num prop="zoom:y" label="Up, down" base={0.5} zero={0.5} min={-0.5} max={0.5} scale={100} unit="%" />
          {one && <Button small className={shown ? 'on' : ''} aria-pressed={shown} onClick={() => showFrame(e.id, !shown)}><ScanSearch size={14} />{shown ? 'Done' : 'Choose the part in the picture'}</Button>}
        </div>
      </section>
      <Section title="Movement" id="camera">
        <Row label="Pace"><Segmented<NonNullable<Zoom['move']>> label="Pace" value={zoom?.move ?? 'soft'} options={[{ id: 'soft', label: 'Soft' }, { id: 'quick', label: 'Quick' }, { id: 'even', label: 'Even' }]} onChange={(move) => patch('Change zoom', 'move', (x) => (x.zoom ? { ...x, zoom: { ...x.zoom, move } } : x))} /></Row>
        <Num prop="fadeIn" keyed={false} label={before ? 'Goes over in' : 'Gets close in'} tip={before ? 'The zoom before it ends here, so the camera goes straight from one part to the other' : 'With 0 it is close at once'} base={0.7} max={most} digits={2} step={0.05} unit="s" />
        {next ? <p className="hint">The next zoom begins right after this one, so the camera goes straight on to it.</p> : <Num prop="fadeOut" keyed={false} label="Goes back in" tip="With 0 the whole picture is there at once" base={0.7} max={most} digits={2} step={0.05} unit="s" />}
      </Section>
      <FollowBox camera hint="The camera goes along with something in the picture, for example a face or a ball." />
      {one && <KeyList />}
      {one && <Timing entry={e} />}
    </>
  );
}
