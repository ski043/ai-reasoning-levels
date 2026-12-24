import { Ellipsis, Gauge, Maximize2, Rows3, ZoomIn, ZoomOut } from 'lucide-react';
import { NAMES } from '../app/words';
import { targets } from '../edit/actions';
import { useCommand } from '../edit/commands';
import { commit, getSelectedItems, MAX_ZOOM, useEditor, type Tool } from '../state/store';
import { cx, IconButton, isMac, Menu, Segmented, Slider, type MenuEntry } from '../ui';
import { isStill } from './facts';
import { entry, speedMenu } from './menus';
import { rowScale, type RowScale } from './layout';
import { followMode } from './playhead';
import { skimming } from './skim';
import { ALT } from './text';
import { lowestZoom, view } from './view';
import css from './Toolbar.module.css';

/** A button for a command. `short` is the tooltip when the title of the command is too long for one. */
function Do({ id, short, detail }: { id: string; short?: string; detail?: string }) {
  const c = useCommand(id);
  if (!c.icon) return null;
  return <IconButton icon={c.icon} label={short ?? c.title} detail={detail} shortcut={c.keys} disabled={!c.enabled} pressed={SWITCHES.has(id) ? c.checked : undefined} onClick={c.run} />;
}
const SWITCHES = new Set(['snapping', 'magnet', 'follow']);
const Gap = () => <span className={css.gap} role="separator" />;

export function Toolbar() {
  return (
    <div className={css.bar} role="toolbar" aria-label="Timeline tools">
      <div className={css.group}>
        <Tools />
        <Gap />
        <Do id="split" /><Do id="trim-start" /><Do id="trim-end" /><Do id="delete" />
        <Gap />
        <Do id="undo" /><Do id="redo" />
        <Gap />
        <Do id="add-marker" /><Do id="add-transition" /><Do id="freeze" /><Speed /><Link />
        <Gap />
        <Do id="snapping" detail={`Edges stick to cuts, the playhead, markers and beats. Hold ${isMac ? '⌘' : 'Ctrl'} while dragging to do the opposite.`} />
        <Magnet />
        <More />
      </div>
      <div className={cx(css.group, css.end)}>
        <Do id="follow" short="Follow the playhead" />
        <ViewMenu />
        <Gap />
        <Zoom />
      </div>
    </div>
  );
}

function Tools() {
  const tool = useEditor((s) => s.tool), tools = { select: useCommand('tool-select'), blade: useCommand('tool-blade'), slip: useCommand('tool-slip') };
  const option = (value: Tool, detail?: string) => ({ value, label: tools[value].title, detail, icon: tools[value].icon, shortcut: tools[value].keys });
  return (
    <Segmented
      label="Tool" size="m" value={tool} onChange={(t) => tools[t].run()}
      options={[option('select'), option('blade'), option('slip', `Drag a clip to show another part of its file in the same place. With ${ALT} it moves between its neighbours, which give way.`)]}
    />
  );
}

function Magnet() {
  const c = useCommand('magnet');
  const detail = c.checked
    ? 'On: clips on the main track always lie end to end. Others make room or close up, and what lies above them comes along.'
    : 'Off: clips stay where you put them, and gaps stay open.';
  return c.icon && <IconButton icon={c.icon} label="Magnet" detail={detail} shortcut={c.keys} pressed={c.checked} onClick={c.run} />;
}

function Speed() {
  const usable = useCommand('clip-speed').enabled;
  return <Menu trigger={<IconButton icon={Gauge} label="Speed" disabled={!usable} />} items={() => speedMenu(targets().filter((x) => !isStill(x.item)))} />;
}

/** One button for both ways: it unlinks what is linked. */
function Link() {
  const link = useCommand('link'), unlink = useCommand('unlink'), undo = unlink.enabled && !link.enabled;
  const both = link.enabled && unlink.enabled, c = undo || (both && allLinked()) ? unlink : link;
  return c.icon && <IconButton icon={c.icon} label={c.title} detail={c === link ? 'Linked items are selected and moved together' : undefined} shortcut={c.keys} disabled={!c.enabled} onClick={c.run} />;
}
const allLinked = () => { const groups = new Set(getSelectedItems().map((x) => x.item.group)); return groups.size === 1 && !groups.has(undefined); };

function More() {
  const items = (): MenuEntry[] => [
    entry('split-all'), entry('close-gaps'), entry('delete-other'), entry('select-forward'),
    'separator',
    entry('detach-audio'), entry('reattach-audio'), entry('line-up'), entry('line-up-link'), entry('blend-sound'), entry('normalise-volume'), entry('remove-silences', { label: `${NAMES.pauses}…` }), entry('detect-beats'),
    'separator',
    entry('add-title'), entry('add-chapter'), entry('replace-media', { label: 'Replace file…' }), entry('reverse'),
    'separator',
    entry('move-by'), 'separator',
    entry('range-in'), entry('range-out'), entry('range-selection'), entry('range-delete'), entry('range-keep'), entry('range-clear'),
    'separator',
    entry('linked'),
  ];
  return <Menu trigger={<IconButton icon={Ellipsis} label="More tools" />} items={items} />;
}

function ViewMenu() {
  const items = (): MenuEntry[] => [
    { kind: 'heading', label: 'Track heights' },
    { kind: 'radio', label: 'Track heights', value: rowScale.get(), options: [{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }], onChange: (v) => { rowScale.set(v as RowScale); evenOut(); } },
    'separator',
    { kind: 'heading', label: 'While playing' },
    { kind: 'radio', label: 'While playing', value: followMode.get(), options: [{ value: 'page', label: 'Turn the page at the end' }, { value: 'smooth', label: 'Keep the playhead in the middle' }], onChange: (v) => followMode.set(v as 'page' | 'smooth') },
    'separator',
    entry('skim'),
    'separator',
    entry('zoom-selection'),
  ];
  return <Menu align="end" trigger={<IconButton icon={Rows3} label="Track heights and view" />} items={items} />;
}
/** Heights that were dragged give way to the chosen size. */
function evenOut(): void {
  commit('Change track heights', (p) => {
    if (!Object.values(p.tracks ?? {}).some((t) => t.height !== undefined)) return p;
    return { ...p, tracks: Object.fromEntries(Object.entries(p.tracks!).map(([k, { height: _, ...rest }]) => [k, rest])) };
  });
}

/** Every step on the way from the lowest zoom of this video to the highest one makes it larger by the same factor. */
const zoomAt = (percent: number) => { const low = lowestZoom(); return low * (MAX_ZOOM / low) ** (percent / 100); };
const percentOf = (zoom: number) => { const low = lowestZoom(); return (100 * Math.log(zoom / low)) / Math.log(MAX_ZOOM / low); };
/** "40 pixels per second", "18 pixels per minute" */
function zoomText(z: number): string {
  const [n, unit] = z >= 1 ? [z, 'second'] : z * 60 >= 5 ? [z * 60, 'minute'] : [z * 3600, 'hour'];
  return `${Math.round(n)} pixels per ${unit}`;
}
function Zoom() {
  const at = useEditor((s) => percentOf(s.ui.zoom)), out = useCommand('zoom-out'), more = useCommand('zoom-in'), fit = useCommand('zoom-fit');
  return (
    <>
      <IconButton icon={ZoomOut} label={out.title} shortcut={out.keys} disabled={!out.enabled} onClick={out.run} />
      <Slider className={css.zoom} label="Zoom" min={0} max={100} step={0.5} value={at} defaultValue={percentOf(40)} snaps={[]} bubble={false} format={(percent) => zoomText(zoomAt(percent))} onChange={(percent) => view.zoomTo(zoomAt(percent))} />
      <IconButton icon={ZoomIn} label={more.title} shortcut={more.keys} disabled={!more.enabled} onClick={more.run} />
      <IconButton icon={Maximize2} label={fit.title} shortcut={fit.keys} disabled={!fit.enabled} onClick={fit.run} />
    </>
  );
}
