import { AlignHorizontalJustifyEnd } from 'lucide-react';
import { findItem } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { Button } from '../../ui';
import { useOnlyItem } from '../model/only';
import { Actions, Note } from '../parts/rows';
import { endWithVideo, videoEnd } from './video-end';

/** "End with the video" for music. */
export function LengthMatch() {
  const only = useOnlyItem(), id = only?.id ?? '';
  const off = useEditor((s) => { const x = s.project && findItem(s.project, id); return x ? Math.round((x.end - videoEnd(s.project!)) * 10) / 10 : 0; });
  const possible = useEditor((s) => { const x = s.project && findItem(s.project, id); return !!x && videoEnd(s.project!) > x.start + 0.1; });
  if (!only || !possible) return null;
  return (
    <>
      <Actions><Button size="s" icon={AlignHorizontalJustifyEnd} disabled={Math.abs(off) < 0.1} onClick={() => { commit('End with the video', (p, ctx) => endWithVideo(p, ctx, id)); }}>End with the video</Button></Actions>
      <Note>{Math.abs(off) < 0.1 ? 'Ends together with the video.' : off > 0 ? `Goes on ${off} s after the video. It will be cut with a fade.` : `Stops ${-off} s before the video ends. It will go on or repeat.`}</Note>
    </>
  );
}
