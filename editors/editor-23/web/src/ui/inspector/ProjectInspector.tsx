// Nothing is selected: the settings of the whole video.
import { Captions, ClipboardCopy, MousePointerClick, Trash2 } from 'lucide-react';
import { closeGaps, removeMarker } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { projectDuration } from '../../../../shared/timeline.ts';
import { ColorField } from '../common/ColorField.tsx';
import { CommitInput, Section, Toggle } from '../common/fields.tsx';
import { LoudnessPanel } from '../common/LoudnessPanel.tsx';
import { WatermarkPanel } from '../common/WatermarkPanel.tsx';
import { Slider, percent } from '../common/Slider.tsx';
import { FormatPicker } from '../top/FormatMenu.tsx';
import { chapterProblem, clock, plural } from '../format.ts';
import { openTab } from '../uiStore.ts';
import { autoCaption } from '../library/captions.ts';
import { loadPref } from '../prefs.ts';
import { SilencePanel } from './Silence.tsx';
import { endGesture } from './common.tsx';

/** the old way of copying, which works on any page */
function copyBySelecting(text: string): void {
  const box = document.createElement('textarea');
  box.value = text;
  document.body.append(box);
  box.select();
  const copied = document.execCommand('copy');
  box.remove();
  if (!copied) throw new Error('not copied');
}

function Markers() {
  const project = useEditor((s) => s.project)!;
  const markers = [...(project.markers ?? [])].sort((a, b) => a.t - b.t);
  if (!markers.length) {
    return (
      <p className="hint">
        Press <kbd>M</kbd> to drop a marker at the playhead. Named markers become YouTube chapters you can copy here.
      </p>
    );
  }
  const apply = useEditor.getState().apply;
  const chapters = markers.map((m, i) => ({ t: m.t, label: m.label || `Chapter ${i + 1}` }));
  // YouTube requires the first chapter to start at 0:00
  if (chapters[0].t >= 1) chapters.unshift({ t: 0, label: 'Intro' });
  else chapters[0].t = 0;
  const problem = chapterProblem(chapters.map((c) => c.t), projectDuration(project));
  const copy = async () => {
    const text = chapters.map((m) => `${clock(m.t)} ${m.label}`).join('\n');
    try {
      // a page opened over plain http from another computer has no clipboard object
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      else copyBySelecting(text);
      useEditor.getState().toast(problem ? `Chapters copied. ${problem}` : 'Chapters copied. Paste them into the video description.', problem ? 'info' : 'success');
    } catch {
      useEditor.getState().toast('The browser did not allow copying.', 'error');
    }
  };
  return (
    <>
      <ul className="marker-list">
        {markers.map((m, i) => (
          <li key={m.id}>
            <button className="btn ghost marker-time mono" onClick={() => useEditor.getState().seek(m.t)} data-tip="Jump there">
              {clock(m.t)}
            </button>
            <CommitInput
              label={`Name of marker ${i + 1}`}
              placeholder={`Chapter ${i + 1}`}
              value={m.label ?? ''}
              onCommit={(v) =>
                apply('Rename marker', (d) => {
                  const marker = d.markers?.find((x) => x.id === m.id);
                  if (marker) marker.label = v.trim() || undefined;
                })
              }
            />
            <button className="btn ghost icon small" aria-label="Delete marker" data-tip="Delete marker" onClick={() => apply('Delete marker', (d) => removeMarker(d, m.id))}>
              <Trash2 size={12} />
            </button>
          </li>
        ))}
      </ul>
      <button className="btn wide-button" onClick={() => void copy()}>
        <ClipboardCopy size={13} /> Copy as YouTube chapters
      </button>
      {problem && <p className="hint" role="status">{problem}</p>}
    </>
  );
}

export function ProjectInspector() {
  const project = useEditor((s) => s.project)!;
  const apply = useEditor((s) => s.apply);
  const duration = projectDuration(project);
  const ducking = project.ducking ?? { enabled: false, amount: 0.7 };
  const empty = !project.clips.length && !project.audio.length && !project.titles.length;
  const gaps = project.clips.length > 0 && (() => {
    const sorted = [...project.clips].sort((a, b) => a.start - b.start);
    let end = 0;
    for (const c of sorted) {
      if (c.start > end + 1.5 / project.fps) return true;
      end = c.start + (c.out - c.in) / (c.speed || 1);
    }
    return false;
  })();

  return (
    <>
      <div className="insp-hint">
        <MousePointerClick size={15} />
        <p>Select something on the timeline or the picture to change it. These are the settings of the whole video.</p>
      </div>
      <Section title="Video">
        <div className="field">
          <span className="field-label">Name</span>
          <div className="field-control">
            <CommitInput label="Project name" value={project.name} onCommit={(v) => v.trim() && apply('Rename project', (d) => void (d.name = v.trim()))} />
          </div>
        </div>
        {!empty && (
          <p className="hint">
            {clock(duration)} long · {plural(project.clips.length, 'clip')} · {plural(project.titles.length, 'title')}
            {project.captions?.length ? ` · ${plural(project.captions.length, 'caption')}` : ''}
          </p>
        )}
        <ColorField
          label="Background"
          value={project.background ?? '#000000'}
          onChange={(v) => apply('Background colour', (d) => void (d.background = v), 'background')}
          onEnd={endGesture}
        />
      </Section>
      <Section title="Format" id="format" closed>
        <FormatPicker />
      </Section>
      <Section title="Sound" id="mix">
        <Slider
          label="Master"
          tip="Loudness of the whole video"
          value={project.masterVolume ?? 1}
          min={0}
          max={2}
          step={0.01}
          def={1}
          onChange={(v) => apply('Master volume', (d) => void (d.masterVolume = v), 'master')}
          onEnd={endGesture}
          {...percent}
        />
        <Toggle
          label="Lower the music while someone speaks"
          checked={ducking.enabled}
          onChange={(enabled) => apply(enabled ? 'Duck music' : 'Stop ducking', (d) => void (d.ducking = { amount: ducking.amount, enabled }))}
          tip="Applies to everything marked as music in this video"
        />
        {ducking.enabled && (
          <Slider
            label="Lower by"
            value={ducking.amount}
            min={0.1}
            max={1}
            step={0.01}
            def={0.7}
            onChange={(v) => apply('Ducking amount', (d) => void (d.ducking = { enabled: true, amount: v }), 'ducking')}
            onEnd={endGesture}
            {...percent}
          />
        )}
        <LoudnessPanel />
      </Section>
      <Section title="Watermark" id="watermark" closed={!project.watermark}>
        <WatermarkPanel />
      </Section>
      {project.clips.length > 0 && (
        <Section title="Tighten the edit" id="tighten" closed>
          <p className="hint">Remove the pauses from the whole main track in one step.</p>
          <SilencePanel ids={project.clips.map((c) => c.id)} />
          {gaps && (
            <button className="btn wide-button" onClick={() => apply('Close gaps', closeGaps)}>
              Close the gaps between clips
            </button>
          )}
        </Section>
      )}
      <Section title="Markers and chapters" id="markers">
        <Markers />
      </Section>
      {!project.captions?.length && project.clips.length > 0 && (
        <div className="insp-footer">
          <button className="btn wide-button" onClick={() => (openTab('captions'), void autoCaption(loadPref('captionLanguage', 'auto')))}>
            <Captions size={13} /> Add captions automatically
          </button>
        </div>
      )}
    </>
  );
}
