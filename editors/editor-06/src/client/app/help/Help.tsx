import type { ReactNode } from 'react';
import { getCommand, keysLabel } from '../../edit/commands';
import { Button, Dialog } from '../../ui';
import { openDialog, type DialogPartProps } from '../dialog-state';
import css from './Help.module.css';

/** The shortcut of a command, in the notation of this computer. */
const Key = ({ of }: { of: string }) => <kbd className={css.key}>{keysLabel(getCommand(of)?.keys ?? [])}</kbd>;
const Alt = () => <kbd className={css.key}>{keysLabel('Alt')}</kbd>;

interface Topic { title: string; drawing: ReactNode; text: ReactNode }

/** x, y, width and colour of a drawn item; the drawings are 120 × 64. */
const Item = ({ x, y, w, kind, faint }: { x: number; y: number; w: number; kind: string; faint?: boolean }) => <rect x={x} y={y} width={w} height={12} rx={2} fill={`var(--${kind})`} opacity={faint ? 0.35 : 1} />;
const Head = ({ x }: { x: number }) => <path d={`M${x} 4v56`} stroke="var(--signal)" strokeWidth={2} />;
const Arrow = ({ d }: { d: string }) => <path d={d} fill="none" stroke="var(--ink-2)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />;

const TOPICS: Topic[] = [
  {
    title: 'The main track is your video',
    drawing: <><Item x={8} y={26} w={34} kind="clip" /><Item x={44} y={26} w={22} kind="clip" /><Item x={68} y={26} w={44} kind="clip" /><Head x={54} /></>,
    text: <>Clips lie one behind another on the main track. Put the playhead where something should end, press <Key of="split" /> to split, select what you do not need and press <Key of="delete" />. <Key of="trim-start" /> and <Key of="trim-end" /> cut away everything up to the playhead, or after it, in one step.</>,
  },
  {
    title: 'The magnet keeps clips together',
    drawing: <><Item x={8} y={14} w={34} kind="clip" /><Item x={44} y={14} w={22} kind="clip" faint /><Item x={68} y={14} w={44} kind="clip" /><Arrow d="M84 32H56m5-4-5 4 5 4" /><Item x={8} y={42} w={34} kind="clip" /><Item x={44} y={42} w={44} kind="clip" /></>,
    text: <>Take a clip away and the ones behind it move up. Drag one between two others and they make room. Titles, sounds and pictures on other tracks travel with the clip below them. Turn the magnet off with <Key of="magnet" /> when you want gaps to stay.</>,
  },
  {
    title: 'Every edge moves exactly',
    drawing: <><Item x={8} y={26} w={46} kind="clip" /><Item x={56} y={26} w={56} kind="clip" /><path d="M52 20h-5v24h5" fill="none" stroke="var(--ink)" strokeWidth={2} /><Arrow d="M40 12H22m5-4-5 4 5 4M70 12h18m-5-4 5 4-5 4" /></>,
    text: <>Click the edge of a clip, or the cut between two. <Key of="nudge-back" /> and <Key of="nudge-forward" /> move it by one frame, <Key of="nudge-back-10" /> and <Key of="nudge-forward-10" /> by ten, and <Key of="extend-edge" /> takes it to the playhead. Or type how far: +12f for twelve frames, -2 for two seconds back. <Key of="previous-edge" /> and <Key of="next-edge" /> go from edge to edge.</>,
  },
  {
    title: 'Another part of the same clip',
    drawing: <><Item x={8} y={26} w={30} kind="clip" faint /><Item x={40} y={26} w={40} kind="clip" /><Item x={82} y={26} w={30} kind="clip" faint /><path d="M20 48h80" stroke="var(--ink-off)" strokeWidth={1.5} strokeLinecap="round" /><Arrow d="M52 14h-8m4-4-4 4 4 4M68 14h8m-4-4 4 4-4 4" /></>,
    text: <>Press <Key of="tool-slip" /> for the slip and slide tool. Drag a clip and it shows an earlier or later part of its file, while its place and length stay. Drag it with <Alt /> and it moves between its neighbours: one gets longer, the other shorter. <Key of="tool-select" /> brings back the normal tool.</>,
  },
  {
    title: 'Layers lie on top',
    drawing: <><Item x={50} y={10} w={34} kind="title" /><Item x={24} y={24} w={40} kind="over" /><Item x={8} y={38} w={104} kind="clip" /></>,
    text: <>What is higher on the timeline is in front in the picture: a second camera, a picture, a shape, a title. It only covers what is below it for as long as it lasts. An adjustment layer changes the colours of everything underneath.</>,
  },
  {
    title: 'Sound lies below',
    drawing: <><Item x={8} y={14} w={104} kind="clip" /><Item x={8} y={30} w={104} kind="sound" /><Item x={30} y={44} w={26} kind="sound" /></>,
    text: <>Music, effects and your voice have tracks of their own. Drag the line on an item to change its volume, and its corners to fade. <Key of="detach-audio" /> takes the sound out of a clip. Its own edges then move only the sound, so a voice can begin before its picture. An edge of the picture takes the sound along; hold <Alt /> to move only the picture.</>,
  },
  {
    title: 'Two recordings of one moment',
    drawing: <><Item x={8} y={18} w={104} kind="clip" /><Item x={24} y={34} w={72} kind="sound" /><Arrow d="M16 50h12m-4-4 4 4-4 4" /><path d="M60 12v40" stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="3 3" /></>,
    text: <>A microphone of its own, or a second camera? Put its recording over or under the clip it belongs to, and choose “Line up by sound” in its menu. Rushes listens to both and moves the recording to the right place. It can also mute the camera at the same time and link the two.</>,
  },
  {
    title: 'Keyframes make things move',
    drawing: <><path d="M14 46 46 46 84 18 108 18" fill="none" stroke="var(--ink-off)" strokeWidth={1.5} />{[[46, 46], [84, 18]].map(([x, y]) => <path key={x} d={`M${x} ${y - 5}l5 5-5 5-5-5z`} fill="var(--ink)" />)}</>,
    text: <>A keyframe says: at this moment, this value. Set one with the diamond next to a value in the inspector, move the playhead, change the value, and Rushes fills in everything between the two. That works for position, size, opacity, volume and more.</>,
  },
  {
    title: 'In and out points mark a part',
    drawing: <><rect x={36} y={8} width={44} height={48} fill="var(--ink)" opacity={0.08} /><path d="M40 8h-4v48h4M76 8h4v48h-4" fill="none" stroke="var(--ink)" strokeWidth={1.5} /><Item x={8} y={26} w={104} kind="clip" /></>,
    text: <>Press <Key of="range-in" /> and <Key of="range-out" /> to mark a stretch. You can play only that, cut it out of all tracks with <Key of="range-delete" />, or export nothing but it, for a teaser. “Keep only this part” in the menu of the timeline removes everything else. <Key of="range-clear" /> removes the marks.</>,
  },
  {
    title: 'It all works without a mouse',
    drawing: <>{[[16, 10], [38, 10], [60, 10], [82, 10], [16, 38], [82, 38]].map(([x, y]) => <rect key={`${x} ${y}`} x={x} y={y} width={18} height={16} rx={2} fill="var(--control)" />)}<rect x={38} y={38} width={40} height={16} rx={2} fill="var(--control)" /></>,
    text: <><Key of="next-region" /> goes to the next part of the editor and <Key of="previous-region" /> to the one before. The arrows move inside it, and <Key of="messages" /> goes to the messages. <Key of="commands" /> finds every command, effect and setting by its name.</>,
  },
  {
    title: 'You cannot break anything',
    drawing: <><Arrow d="M44 24h24a12 12 0 0 1 0 24H48M52 16l-8 8 8 8" /></>,
    text: <>Your files are never changed, only the plan of how they are shown. Every step can be undone with <Key of="undo" />, every change is saved by itself, and the version history keeps earlier states even after you have closed the page. Projects and files that you delete can be brought back for 24 hours, in Storage.</>,
  },
];

/** The few ideas that make everything else easy to guess. */
export function Help({ open, onClose }: DialogPartProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      title="How Rushes works"
      size="l"
      bare
      footer={<><Button size="l" onClick={() => openDialog('shortcuts')}>Keyboard shortcuts</Button><Button size="l" onClick={() => openDialog('commands')}>Search commands</Button><Button size="l" onClick={onClose}>Close</Button></>}
    >
      <div className={css.topics} tabIndex={0} role="region" aria-label="The main ideas">
        {TOPICS.map((t) => (
          <section key={t.title} className={css.topic}>
            <svg viewBox="0 0 120 64" className={css.drawing} aria-hidden>{t.drawing}</svg>
            <div><h3>{t.title}</h3><p>{t.text}</p></div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
