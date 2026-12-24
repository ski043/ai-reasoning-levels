import { CircleCheck, Info, TriangleExclamationPoint } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { YOUTUBE_LOUDNESS } from '@shared/audio';
import type { Ctx2D } from '@shared/render';
import { seekTo } from '../../edit/actions';
import { closeGaps, setProps, setTrack, trackRows } from '../../edit/ops';
import { followPictures } from '../../edit/relayout';
import { musicOverSpeech, renewLowering } from '../../inspector/sound/following';
import { api } from '../../state/api';
import { useProject } from '../../state/hooks';
import { commit, getMedia, select, useEditor } from '../../state/store';
import { Button, cx } from '../../ui';
import { openDialog } from '../dialog-state';
import { changeFormat } from '../topbar/FormatMenu';
import { fileSize } from '../words';
import { ABOUT_PICTURE, findProblems, loudnessFinding, loweringFinding, shortsFindings, type Finding } from './checks';
import { endWithPicture } from './end';
import { GIF_PIECE, isSound, LONGEST_GIF, type ExportForm } from './form';
import css from './Export.module.css';

/** Titles can only be measured once their fonts are there. */
function useFontsReady(): boolean {
  const [ready, setReady] = useState(document.fonts.status === 'loaded');
  useEffect(() => { let on = true; void document.fonts.ready.then(() => { if (on) setReady(true); }); return () => { on = false; }; }, []);
  return ready;
}
/** Bytes left on the disk of the server. null as long as nobody knows. */
function useFree(): number | null {
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => { let on = true; api.storage().then((s) => { if (on) setFree(s.free); }, () => { /* the export says so itself */ }); return () => { on = false; }; }, []);
  return free;
}
/** Music that people asked to be lowered while somebody speaks, and that is not. The sound has to be loaded for this. */
function useLoudMusic(): readonly string[] {
  const p = useProject()!, media = useEditor((s) => s.media), [ids, setIds] = useState<readonly string[]>([]);
  useEffect(() => { let on = true; musicOverSpeech(p, media).then((found) => { if (on) setIds(found); }, () => { /* the sound cannot be read, which the check for files says */ }); return () => { on = false; }; }, [p, media]);
  return ids;
}

interface CheckListProps { form: ExportForm; bytes: number; lufs: number | null | undefined; onLeave(): void }

/** What someone would like to know before exporting. */
export function CheckList({ form, bytes, lufs, onLeave }: CheckListProps) {
  const p = useProject()!, media = useEditor((s) => s.media), fonts = useFontsReady(), free = useFree(), { range, format } = form, sound = isSound(format);
  const canvas = useRef<CanvasRenderingContext2D | null>(null);
  canvas.current ??= document.createElement('canvas').getContext('2d');
  // `media` and `fonts` are not used by name, but what they stand for is.
  const found = useMemo(() => findProblems({ project: p, media: getMedia, ctx: canvas.current as Ctx2D | null, range }), [p, media, fonts, range]);
  const loudMusic = useLoudMusic(), lowering = format === 'gif' ? null : loweringFinding(p, loudMusic, getMedia, range);
  const loud = lufs === undefined || form.loudness !== null || format === 'gif' ? null : loudnessFinding(lufs, YOUTUBE_LOUDNESS);
  const all: Finding[] = [
    ...(free !== null && bytes > free * 0.95 ? [{ id: 'room', tone: 'problem', title: 'There is not enough room for this file', detail: `It takes about ${fileSize(bytes)}, and ${fileSize(free)} are free.`, fix: { id: 'storage', label: 'Make room' } } as const] : []),
    ...(form.tooLong ? [{ id: 'gif-long', tone: 'problem', title: `A GIF can be ${LONGEST_GIF} seconds long at most`, detail: 'Choose a part of the video.', fix: { id: 'gif-part', label: `${GIF_PIECE} seconds from the playhead` } } as const] : []),
    ...(sound && lufs === null ? [{ id: 'silent', tone: 'problem', title: 'The video has no sound', detail: 'The file would be silent.' } as const] : []),
    ...(form.ready === 'shorts' ? shortsFindings(p, form.length) : []),
    ...found.filter((f) => !sound || !ABOUT_PICTURE.has(f.id)), ...(lowering ? [lowering] : []), ...(loud ? [loud] : []),
  ];
  all.sort((a, b) => Number(a.tone === 'note') - Number(b.tone === 'note'));
  const show = (f: Finding) => { onLeave(); if (f.at !== undefined) seekTo(f.at); if (f.ids) select(f.ids, { linked: false }); };
  return (
    <section className={css.checks} aria-label="Checks">
      <h3 className={css.checksTitle}>{all.length ? 'Before you export' : 'Checked'}</h3>
      {!all.length && <p className={css.fine}><CircleCheck size={16} aria-hidden />{lufs === undefined ? 'No problems so far. The sound is still being measured.' : 'No problems found.'}</p>}
      <ul>
        {all.map((f) => (
          <li key={f.id} className={cx(css.finding, f.tone === 'problem' && css.problem)}>
            {f.tone === 'problem' ? <TriangleExclamationPoint size={16} aria-label="Problem" /> : <Info size={16} aria-label="Note" />}
            <div className={css.findingWords}><p>{f.title}</p>{f.detail && <p className={css.quiet}>{f.detail}</p>}</div>
            <span className={css.findingActions}>
              {f.fix && <Button size="s" onClick={() => repair(f, form)}>{f.fix.label}</Button>}
              {f.at !== undefined && <Button size="s" aria-label={`Show: ${f.title}`} onClick={() => show(f)}>Show</Button>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function repair({ fix, ids = [] }: Finding, form: ExportForm): void {
  switch (fix?.id) {
    case 'fill': commit('Fill the picture', (p, ctx) => followPictures(p, setProps(p, ids, { fit: 'cover' }), ctx.media)); break;
    case 'lower': commit('Renew lowering', (p) => renewLowering(p, ids)); break;
    case 'close-gaps': commit('Close gaps', (p, ctx) => closeGaps(p, ctx)); break;
    case 'unsolo': commit('Turn solo off', (p) => trackRows(p).reduce((now, r) => (r.meta.solo ? setTrack(now, r.key, { solo: false }) : now), p)); break;
    case 'show-tracks': commit('Show hidden tracks', (p) => trackRows(p).reduce((now, r) => (r.meta.hidden ? setTrack(now, r.key, { hidden: false }) : now), p)); break;
    case 'end': commit('End with the video', endWithPicture); break;
    case 'tall': changeFormat(1080, 1920); break;
    case 'loudness': form.choose({ loudness: YOUTUBE_LOUDNESS }); break;
    case 'gif-part': form.startGif(); break;
    case 'storage': openDialog('storage'); break;
  }
}
