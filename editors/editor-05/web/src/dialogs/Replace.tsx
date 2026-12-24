import { useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Upload as UploadIcon } from 'lucide-react';
import type { Clip, MediaItem } from '../../../shared/model/types.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { entryOf } from '../edit/model.ts';
import { canReplace } from '../edit/ops.ts';
import { SoundBrowser } from '../panels/Audio.tsx';
import { Peek, Uploads } from '../panels/Media.tsx';
import { replaceWith } from '../state/actions.ts';
import { closeDialog, toast, useEditorShallow } from '../state/editor.ts';
import { chooseFiles, importFiles } from '../state/library.ts';
import { nameOf } from '../timeline/gestures.ts';
import { Button, SearchField, Sheet } from '../ui/kit.tsx';

/** Chooses another file for clips. Everything that was done to them stays. */
export function ReplaceSheet({ items }: { items: readonly string[] }) {
  const s = useEditorShallow((x) => ({ doc: x.doc, media: x.media, uploads: x.uploads }));
  const [find, setFind] = useState('');
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  const mine = items.flatMap((id) => entryOf(s.doc, id) ?? []);
  const sound = mine[0]?.list === 'audio';
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const files = useMemo(() => [...s.media.values()].reverse(), [s.media]);
  const shown = files.filter((m) => mine.some((e) => canReplace(e, m)) && words.every((w) => m.name.toLowerCase().includes(w)));
  const put = (m: MediaItem) => {
    if (!mine.some((e) => canReplace(e, m))) { toast(mine.some((e) => (e.item as Clip).mediaId === m.id) ? 'This is the file that is there already.' : sound ? 'This file has no sound.' : 'This file has no picture.'); return; }
    closeDialog();
    replaceWith(m, items);
  };
  const bring = async () => {
    const chosen = await chooseFiles(undefined, false);
    const [m] = await importFiles(chosen);
    if (m && open.current) put(m);
  };
  const files1 = new Set(mine.map((e) => (e.item as Clip).mediaId));
  const what = mine.length === 1 ? `“${nameOf(mine[0])}”` : files1.size === 1 ? `“${s.media.get([...files1][0])?.name ?? ''}” in ${mine.length} clips` : `the files of ${mine.length} clips`;
  return (
    <Sheet title={`Replace ${what}`} width={sound ? 520 : 760} className="replace" onClose={closeDialog} extra={<Button small onClick={() => void bring()}><UploadIcon size={14} />Import a file</Button>}>
      <p className="quiet lead">Place, length, effects, animations and sound settings stay as they are.</p>
      <Uploads uploads={s.uploads} />
      {sound ? <SoundBrowser pick={put} /> : (
        <>
          <div className="tools"><SearchField value={find} onChange={setFind} placeholder="Search files" autoFocus /></div>
          <div className="scroll">
            {shown.length === 0 && <div className="empty">{words.length > 0 ? 'No file matches.' : 'There is no other file yet. Import the one that should take its place.'}</div>}
            <div className="cards">
              {shown.map((m) => (
                <button key={m.id} type="button" className="card media" aria-label={`Use ${m.name}`} onClick={() => put(m)}>
                  <span className="pic"><Peek media={m} />{m.duration !== null ? <span className="badge">{formatDuration(m.duration, 0)}</span> : <span className="badge"><ImageIcon size={11} /></span>}</span>
                  <span className="name">{m.name}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}
