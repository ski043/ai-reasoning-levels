// Chapters as text for the description on YouTube.
import { Copy, FlagTriangleRight } from 'lucide-react';
import { projectDuration } from '@shared/timing';
import { useCommand } from '../../edit/commands';
import { chapterTime, youtubeChapters } from '../../edit/srt';
import { seekTo } from '../../edit/actions';
import { clearSelection, selectMarker, useEditor } from '../../state/store';
import { Button, cx, Section, toast } from '../../ui';
import { Actions, Note } from '../parts/rows';
import css from './Project.module.css';

async function copyText(text: string, done: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast({ id: 'copied', title: done, tone: 'success' }); } catch {
    toast({ id: 'copied', title: 'The browser did not allow copying', detail: 'Select the text and copy it with the keyboard.', tone: 'error' });
  }
}

export function ChaptersPart() {
  const project = useEditor((s) => s.gesture?.start ?? s.project), add = useCommand('add-chapter'), chosen = useEditor((s) => s.selection.marker);
  if (!project) return null;
  const { list, text, problems } = youtubeChapters(project, projectDuration(project)), none = !list.length;
  /** The panel above then shows this chapter, so that its name can be changed there. */
  const open = (c: (typeof list)[number]) => { if (c.id) selectMarker(c.id); else clearSelection(); seekTo(c.t); };
  return (
    <Section id="inspector.chapters" title="Chapters" defaultOpen={!none}>
      {none ? <Note>Chapters let people jump to a part of your video on YouTube. Move the playhead to where one begins and add it.</Note> : (
        <ol className={css.chapters}>
          {list.map((c) => (
            <li key={c.id ?? 'intro'}>
              <button type="button" className={cx(css.chapter, !!c.id && c.id === chosen && css.chosen)} aria-current={(!!c.id && c.id === chosen) || undefined} onClick={() => open(c)}>
                <span className={css.time}>{chapterTime(c.t)}</span><span className={css.words}>{c.name}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {!none && problems.map((x) => <Note key={x} tone="warn">{x}</Note>)}
      <Actions>
        <Button size="s" icon={FlagTriangleRight} disabled={!add.enabled} onClick={add.run}>Add at playhead</Button>
        {!none && <Button size="s" icon={Copy} onClick={() => void copyText(text, 'Chapters copied')}>Copy for YouTube</Button>}
      </Actions>
    </Section>
  );
}
