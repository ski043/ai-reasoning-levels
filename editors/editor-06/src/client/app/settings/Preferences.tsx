import type { ReactNode } from 'react';
import { KEY_SETS } from '../../edit/key-sets';
import { useKeySet } from '../../edit/keymap';
import { setUi, useEditor, type UiSettings } from '../../state/store';
import { skimming } from '../../timeline/skim';
import { Button, Dialog, NumberField, Segmented, Switch, toast } from '../../ui';
import { openDialog, type DialogPartProps } from '../dialog-state';
import { firstCut } from '../FirstCut';
import { shell } from '../Shell';
import { percentText } from '../words';
import { interfaceScale, SCALES } from './scale';
import css from './Settings.module.css';

const SIZES = SCALES.map((s) => ({ value: String(s), label: percentText(s) }));

function Setting({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return <div className={css.setting}><div className={css.words}>{title}{text && <span>{text}</span>}</div>{children}</div>;
}

function Toggle({ title, text, name }: { title: string; text: string; name: 'follow' | 'snapping' | 'magnet' | 'linked' }) {
  const on = useEditor((s) => s.ui[name]);
  return <Setting title={title} text={text}><Switch label={title} checked={on} onChange={(v) => setUi({ [name]: v } as Partial<UiSettings>)} /></Setting>;
}

function Length({ title, name }: { title: string; name: 'imageLength' | 'titleLength' }) {
  const value = useEditor((s) => s.ui[name]);
  return <Setting title={title}><NumberField label={title} unit="s" width={72} min={0.5} max={60} step={0.5} value={value} onChange={(v) => setUi({ [name]: v } as Partial<UiSettings>)} /></Setting>;
}

/** What people set once, for this browser. Everything takes effect at once. */
export function Preferences({ open, onClose }: DialogPartProps) {
  const scale = interfaceScale.use(), list = firstCut.use(), skim = skimming.use(), hasProject = useEditor((s) => !!s.project);
  const { set: chosen } = useKeySet(), set = KEY_SETS.find((x) => x.id === chosen) ?? KEY_SETS[0];
  return (
    <Dialog open={open} onOpenChange={onClose} title="Preferences" description="They hold for all projects in this browser." footer={<Button size="l" onClick={onClose}>Done</Button>}>
      <div className={css.groups}>
        <section className={css.group}>
          <h3>Interface</h3>
          <Setting title="Size of text and controls"><Segmented size="m" label="Size of text and controls" value={String(scale)} options={SIZES} onChange={(v) => interfaceScale.set(Number(v))} /></Setting>
          <Setting title="Layout" text="Panels go back to their first sizes and places."><Button onClick={() => { shell.resetLayout(); toast({ title: 'The layout is back to its first state' }); }}>Reset layout</Button></Setting>
          {(list.hidden || list.done.length > 0) && <Setting title="Your first video" text="The short list of steps below the inspector."><Button onClick={() => firstCut.set({ done: [], hidden: false })}>Show again</Button></Setting>}
        </section>
        <section className={css.group}>
          <h3>Timeline</h3>
          <Toggle name="follow" title="Follow the playhead" text="The timeline scrolls along while the video plays." />
          <Setting title="Preview under the pointer" text="Moving the mouse over the tracks shows the picture there, without a click."><Switch label="Preview under the pointer" checked={skim} onChange={(on) => skimming.set(on)} /></Setting>
          <Toggle name="magnet" title="Magnet" text="Clips on the main track close up by themselves." />
          <Toggle name="snapping" title="Snapping" text="Edges jump to cuts, markers and the playhead." />
          <Toggle name="linked" title="Select linked items together" text="A clip and its detached sound move as one." />
        </section>
        <section className={css.group}>
          <h3>New items</h3>
          <Length name="imageLength" title="Pictures last" />
          <Length name="titleLength" title="Titles and shapes last" />
        </section>
        <section className={css.group}>
          <h3>Keyboard</h3>
          <Setting title="Shortcuts" text={`The keys of ${set.label}. Every key can be changed.`}><Button onClick={() => openDialog('shortcuts')}>Change shortcuts</Button></Setting>
        </section>
        <section className={css.group}>
          <h3>Saving</h3>
          <Setting title="Every change is saved by itself" text="First in this browser, a moment later on the server. If the server is away nothing is lost: Rushes saves as soon as it is back.">
            <Button disabled={!hasProject} onClick={() => openDialog('versions')}>Earlier versions</Button>
          </Setting>
          <Setting title="Storage" text="How much room files and finished exports take, and what can go."><Button onClick={() => openDialog('storage')}>Open storage</Button></Setting>
        </section>
      </div>
    </Dialog>
  );
}
