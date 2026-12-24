import { Captions, Copy, Download, ImageDown, LocateFixed, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExportJob } from '@shared/types';
import { seekTo } from '../../edit/actions';
import { api, messageOf, urls } from '../../state/api';
import { getMedia, getProject, isExportOver, notify, putExport, select } from '../../state/store';
import { Button, formatDuration, IconButton, Menu, ProgressBar, toast } from '../../ui';
import { download } from '../notices';
import { fileSize, fpsText, percentText, plural, sizeText, timeLeft } from '../words';
import { culpritOf } from './culprit';
import { secondsLeft } from './estimate';
import { isSound } from './form';
import { chaptersOf, exportName, formatOf, safeName, saveBlob, videoPicture } from './start';
import css from './Export.module.css';

const factsOf = (j: ExportJob) => [
  ...(isSound(formatOf(j)) ? [] : [sizeText(j.width, j.height), ...(formatOf(j) === 'mp4' ? [fpsText(j.fps)] : [])]), formatDuration(j.duration), ...(j.options.range ? ['part of the video'] : []),
  ...(j.options.loudness !== undefined ? [`sound at ${j.options.loudness} LUFS`.replace('-', '−')] : []),
].join(', ');

interface DetailProps { job: ExportJob; onAgain(): void; onRemove(): void; onLeave(): void; busy: boolean }

/** One export: how far it is, what went wrong, or the finished file and what goes with it. */
export function Detail({ job: j, onAgain, onRemove, onLeave, busy }: DetailProps) {
  const again = <Button size="l" busy={busy} onClick={onAgain}>{j.status === 'failed' ? 'Try again' : 'Export again'}</Button>;
  return (
    <section className={css.detail} aria-label={exportName(j)}>
      {!isExportOver(j) && <Running job={j} />}
      {j.status === 'done' && <Finished job={j} onRemove={onRemove} />}
      {j.status === 'failed' && (
        <div className={css.ended}>
          <h3 className={css.big}>The {isSound(formatOf(j)) ? 'sound' : 'video'} could not be made</h3>
          <p className={css.selectable}>{j.error ?? 'Something went wrong.'}</p>
          <div className={css.actions}><Culprit job={j} onLeave={onLeave} />{again}<Button size="l" variant="quiet" onClick={onRemove}>Remove from the list</Button></div>
        </div>
      )}
      {j.status === 'cancelled' && (
        <div className={css.ended}>
          <h3 className={css.big}>This export was cancelled</h3>
          <p>Nothing was kept of it. Your project is unchanged.</p>
          <div className={css.actions}>{again}<Button size="l" variant="quiet" onClick={onRemove}>Remove from the list</Button></div>
        </div>
      )}
    </section>
  );
}

/** Leads to the clip whose file made the export fail. */
function Culprit({ job, onLeave }: { job: ExportJob; onLeave(): void }) {
  const p = getProject(), place = p && culpritOf(job, p, getMedia);
  if (!place) return null;
  return <Button size="l" variant="primary" icon={LocateFixed} onClick={() => { onLeave(); seekTo(place.at); select([place.id], { linked: false }); }}>Go to the clip</Button>;
}

function Running({ job: j }: { job: ExportJob }) {
  const [stopping, setStopping] = useState(false), left = useTimeLeft(j);
  const cancel = async () => {
    setStopping(true);
    try { putExport(await api.cancelExport(j.id)); } catch (e) { notify({ kind: 'error', text: messageOf(e) }); setStopping(false); }
  };
  return (
    <div className={css.running}>
      <h3 className={css.big}>{j.status === 'queued' ? 'Waiting' : percentText(j.progress)}</h3>
      <ProgressBar value={j.status === 'queued' ? null : j.progress} label={`Exporting ${exportName(j)}`} />
      <p aria-live="off">{j.status === 'queued' ? 'It starts as soon as the export before it is ready.' : left === null ? 'Working out how long it takes' : timeLeft(left)}</p>
      <p className={css.quiet}>{exportName(j)}.{formatOf(j)}, {factsOf(j)}</p>
      <p className={css.quiet}>It is made from the project as it was when you started. You can go on editing.</p>
      <Button size="l" busy={stopping} onClick={() => void cancel()}>Cancel export</Button>
    </div>
  );
}

function useTimeLeft(j: ExportJob): number | null {
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(timer); }, []);
  return j.status === 'running' ? secondsLeft(j) : null;
}

// ---------------------------------------------------------------- finished

function Finished({ job: j, onRemove }: { job: ExportJob; onRemove(): void }) {
  const video = useRef<HTMLVideoElement>(null), format = formatOf(j), [broken, setBroken] = useState(false), file = safeName(exportName(j));
  const savePicture = () => { if (video.current) videoPicture(video.current).then((b) => saveBlob(b, `${file}.png`), (e: unknown) => notify({ kind: 'error', text: messageOf(e) })); };
  const captions = (kind: 'srt' | 'vtt') => download(urls.exportCaptions(j.id, kind), `${file}.${kind}`);
  return (
    <div className={css.finished}>
      <Player job={j} broken={broken} onBroken={() => setBroken(true)} video={video} />
      <div className={css.actions}>
        <Button size="l" variant="primary" icon={Download} onClick={() => download(urls.exportFile(j.id, true), `${file}.${format}`)}>Download{j.size ? `, ${fileSize(j.size)}` : ''}</Button>
        {format === 'mp4' && <Button size="l" icon={ImageDown} disabled={broken} title="Saves the picture that the player shows right now, for example as a thumbnail" onClick={savePicture}>Save this picture</Button>}
        {j.captionCount > 0 && (
          <Menu
            trigger={<Button size="l" icon={Captions} title={`${plural(j.captionCount, 'caption')} as they were when the export began`}>Captions</Button>}
            items={[{ label: 'For YouTube and most players (SRT)', onSelect: () => captions('srt') }, { label: 'For websites (VTT)', onSelect: () => captions('vtt') }]}
          />
        )}
        <IconButton icon={Trash2} size="l" label="Remove this export" onClick={onRemove} />
      </div>
      <p className={css.quiet}>{file}.{format}, {factsOf(j)}</p>
      {format !== 'gif' && <ChapterList job={j} />}
    </div>
  );
}

interface PlayerProps { job: ExportJob; broken: boolean; onBroken(): void; video: React.RefObject<HTMLVideoElement | null> }

function Player({ job: j, broken, onBroken, video }: PlayerProps) {
  const src = urls.exportFile(j.id), format = formatOf(j), ratio = j.width / j.height, label = `${exportName(j)}, finished`;
  if (broken) return <div className={css.screen} style={{ aspectRatio: '16 / 9' }}><p className={css.quiet}>This file cannot be played here. Download it to {isSound(format) ? 'hear' : 'watch'} it.</p></div>;
  if (isSound(format)) return <audio className={css.sound} src={src} controls preload="metadata" aria-label={label} onError={onBroken} />;
  if (format === 'gif') return <div className={css.screen} style={shapeOf(ratio)}><img src={src} alt={label} onError={onBroken} /></div>;
  return <div className={css.screen} style={shapeOf(ratio)}><video ref={video} src={src} controls playsInline preload="metadata" aria-label={label} onError={onBroken} /></div>;
}
/** The box has the shape of the video. Tall ones stand on a wider stage, because the controls need the room. */
const shapeOf = (ratio: number) => (ratio < 1.2 ? { aspectRatio: '1.6' } : { aspectRatio: String(ratio), width: `min(100%, calc(var(--screen-height) * ${ratio}))` });

function ChapterList({ job: j }: { job: ExportJob }) {
  const { text, list, problems } = useMemo(() => chaptersOf(j), [j]);
  const copy = () => navigator.clipboard.writeText(text).then(
    () => toast({ title: 'Chapters copied', detail: 'Paste them into the description on YouTube.', tone: 'success' }),
    () => toast({ title: 'The browser did not allow copying', detail: 'Select the text and copy it yourself.', tone: 'error' }),
  );
  return (
    <div className={css.chapters}>
      <header><h4>Chapters for the description</h4>{list.length > 0 && <IconButton icon={Copy} size="s" label="Copy chapters" onClick={() => void copy()} />}</header>
      {list.length > 0 && <pre className={css.selectable} tabIndex={0} aria-label="Chapters">{text}</pre>}
      {problems.map((x) => <p key={x} className={css.quiet}>{x}</p>)}
    </div>
  );
}
