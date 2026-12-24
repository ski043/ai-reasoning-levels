import { Camera, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { MediaItem } from '@shared/types';
import { matchesKey } from '../../../edit/keys';
import { api, messageOf } from '../../../state/api';
import { addMediaItem, notify, useEditor } from '../../../state/store';
import { Button, Dialog, focusFromKeys, IconButton, isTextEntry, Timecode, TimecodeField, toast, Tooltip } from '../../../ui';
import { frameCount, insideOf, rateOf } from '../frames';
import { keyFor, placeFiles, WAYS, type Way } from '../place';
import { markPart, openPreview, setPart, useMediaState } from '../state';
import { Facts } from './Facts';
import { FilePlayer } from './FilePlayer';
import { Marks, playPart } from './Marks';
import { positionOf, type Position } from './position';
import { ScrubBar } from './ScrubBar';
import type { Transport } from './transport';
import css from './FilePreview.module.css';

/** Sounds have only one place to go. */
const waysFor = (m: MediaItem): Way[] => (m.type === 'audio' ? ['append'] : ['connect', 'overwrite', 'insert', 'append']);
const put = (m: MediaItem, way: Way): void => { if (placeFiles([m.id], way)) openPreview(null); };

/** A file in large, with everything that is known about it, and the part of it that is wanted. */
export function FilePreview() {
  const id = useMediaState((s) => s.preview), media = useEditor((s) => (id ? s.media[id] : undefined)), part = useMediaState((s) => (id ? s.parts[id] : undefined)), at = useMediaState((s) => s.previewAt);
  // Stays while the dialog fades out.
  const [last, setLast] = useState<MediaItem | null>(null);
  useEffect(() => { if (media) setLast(media); }, [media]);
  const m = media ?? last, transport = useRef<Transport | null>(null), body = useRef<HTMLDivElement>(null), main = useRef<HTMLButtonElement>(null);
  const position = useMemo(() => (m ? positionOf(m, transport) : null), [m]);
  useKeys(!!media, body, m, position);
  if (!m || !position) return null;
  return (
    <Dialog
      open={!!media} onOpenChange={(open) => { if (!open) openPreview(null); }} title={m.name} size="l" bare
      // A picture has nothing to play, so adding it comes first.
      initialFocus={m.duration === null ? main : undefined}
      footer={waysFor(m).map((way) => (
        <Tooltip key={way} label={m.type === 'audio' ? 'Add at the playhead' : WAYS[way].title} shortcut={keyFor(way)} side="top">
          <Button ref={way === 'append' ? main : undefined} variant={way === 'append' ? 'primary' : 'secondary'} size="l" icon={WAYS[way].icon} onClick={() => put(m, way)}>{m.type === 'audio' ? 'Add at playhead' : WAYS[way].label}</Button>
        </Tooltip>
      ))}
    >
      <div ref={body} className={css.body}>
        <FilePlayer key={`${m.id} ${at}`} ref={transport} media={m} start={at ?? part?.in} />
        {m.duration !== null && <>
          <div className={css.transport}>
            <PlayButton position={position} />
            <span className={css.time}>
              <TimecodeField label="Place in the file" frame={0} fps={rateOf(m)} live={position} max={frameCount(m) - 1} onCommit={position.go} />
              <span className={css.length}><Timecode frame={frameCount(m)} fps={rateOf(m)} quiet /></span>
            </span>
            <div className={css.scrub}><ScrubBar media={m} position={position} /></div>
            {m.type === 'video' && <IconButton icon={Camera} label="Save this picture as a file" onClick={() => void saveStill(m, position.read())} />}
          </div>
          <Marks media={m} part={part} position={position} />
        </>}
        <Facts media={m} />
      </div>
    </Dialog>
  );
}

function PlayButton({ position }: { position: Position }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => position.subscribe(() => setPlaying(position.playing())), [position]);
  return <IconButton icon={playing ? Pause : Play} filled size="l" variant="solid" label={playing ? 'Pause' : 'Play'} shortcut="Space" tooltipSide="top" onClick={position.toggle} />;
}

/** The same keys as on the timeline, wherever in the window the focus is. */
function useKeys(open: boolean, body: RefObject<HTMLElement | null>, m: MediaItem | null, position: Position | null): void {
  useEffect(() => {
    if (!open || !m || !position) return;
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as Element, inside = body.current?.closest('[role="dialog"]')?.contains(at) || at === document.body;
      if (!inside || e.isComposing || isTextEntry(at) || (/^[ E]/.test(e.key) && focusFromKeys() && at.matches('button'))) return;
      const run = waysFor(m).filter((way) => matchesKey([keyFor(way) ?? ''], e)).map((way) => () => put(m, way))[0] ?? (m.duration ? forKey(e, m, position) : undefined);
      if (!run) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      run();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, body, m, position]);
}

function forKey(e: KeyboardEvent, m: MediaItem, p: Position): (() => void) | undefined {
  const is = (...keys: string[]) => matchesKey(keys, e), second = Math.round(rateOf(m));
  if (is('Space')) return p.toggle;
  if (is('Shift+Space')) return () => playPart(m, p);
  if (is('K')) return () => p.go(p.read());
  if (is('L')) return () => { if (!p.playing()) p.toggle(); };
  if (is('J')) return () => p.step(-5 * second);
  if (is('ArrowLeft')) return () => p.step(-1);
  if (is('ArrowRight')) return () => p.step(1);
  if (is('Shift+ArrowLeft')) return () => p.step(-second);
  if (is('Shift+ArrowRight')) return () => p.step(second);
  if (is('Home')) return () => p.go(0);
  if (is('End')) return () => p.go(frameCount(m) - 1);
  if (is('I')) return () => markPart(m, 'in', p.read());
  if (is('O')) return () => markPart(m, 'out', p.read());
  if (is('X')) return () => setPart(m, null);
  return undefined;
}

async function saveStill(m: MediaItem, frame: number): Promise<void> {
  try {
    const still = await api.makeStill(m.id, insideOf(m, frame));
    addMediaItem(still);
    toast({ title: `Saved ${still.name}`, detail: 'You find it in the library.', tone: 'success' });
  } catch (e) { notify({ kind: 'error', text: `The picture was not saved. ${messageOf(e)}` }); }
}
