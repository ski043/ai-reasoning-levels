import {
  AlignCenter, AlignLeft, AlignRight, ArrowUpFromLine, AudioLines, Bold, Clapperboard, Copy, Film, FolderOpen, Image, Italic, Magnet,
  MousePointer2, Music, Pause, Pencil, Play, Plus, Redo2, Repeat, Scissors, Settings2, Shapes, SkipBack, SkipForward, Sparkles, SquareSplitHorizontal,
  Trash2, Type, Underline, Undo2, Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AngleField, Button, Checkbox, ColorField, Combobox, confirm, ContextMenu, cx, Dialog, EmptyState, Field, FontSelect, formatDuration, Hint, IconButton, Kbd,
  KeyframeNav, Logo, Menu, Meter, NumberField, openMenu, Panel, Popover, ProgressBar, ProgressRing, Rail, ResizablePanels, Row, SearchField, Section, Segmented,
  Select, Skeleton, Slider, SliderField, Spinner, Switch, SwitchRow, Tabs, TextArea, TextField, Tile, TileGrid, Timecode, TimecodeField, toast, ToggleGroup, Tooltip,
  VirtualGrid, VirtualList, type ComboOption, type FontOption, type Levels, type MenuEntry,
} from '../ui';
import css from './Gallery.module.css';

// Every component in every state, for building and checking the design system: open /?gallery.

const PARTS: [string, string, () => ReactNode][] = [
  ['tokens', 'Colours and type', Tokens],
  ['buttons', 'Buttons', Buttons],
  ['values', 'Values', Values],
  ['choices', 'Choices', Choices],
  ['text', 'Text', TextParts],
  ['inspector', 'Inspector', InspectorParts],
  ['layers', 'Menus and layers', Layers],
  ['library', 'Library', LibraryParts],
  ['time', 'Time and level', TimeParts],
  ['status', 'Status', StatusParts],
  ['frames', 'Frames', Frames],
];

export function Gallery() {
  const [at, setAt] = useState(PARTS[0][0]);
  const main = useRef<HTMLElement>(null);
  const show = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });
  /** The part at the top of the window; at the end of the page the last one. */
  const follow = () => {
    const el = main.current;
    if (!el) return;
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    const parts = [...el.children].filter((part) => part.getBoundingClientRect().top < el.clientHeight / 3);
    setAt((atEnd ? el.lastElementChild : parts.at(-1))?.id ?? PARTS[0][0]);
  };
  return (
    <div className={css.page}>
      <nav className={css.nav} aria-label="Parts">
        <div className={css.brand}><Logo /><strong>Rushes</strong></div>
        {PARTS.map(([id, title]) => <a key={id} href={`#${id}`} aria-current={at === id || undefined} onClick={(e) => { e.preventDefault(); show(id); }}>{title}</a>)}
      </nav>
      <main ref={main} className={css.main} onScroll={follow}>
        {PARTS.map(([id, title, Content]) => (
          <section key={id} id={id} className={css.part} data-part={id}>
            <h2 className={css.partTitle}>{title}</h2>
            <div className={css.specimens}><Content /></div>
          </section>
        ))}
      </main>
    </div>
  );
}

function Specimen({ title, wide, bare, children }: { title: string; wide?: boolean; bare?: boolean; children: ReactNode }) {
  return (
    <div className={cx(css.specimen, wide && css.wide)}>
      <h3 className={css.specimenTitle}>{title}</h3>
      <div className={cx(css.stage, bare && css.bare)}>{children}</div>
    </div>
  );
}
const Line = ({ children }: { children: ReactNode }) => <div className={css.line}>{children}</div>;
const say = (title: string) => () => { toast({ title }); };

// ---------------------------------------------------------------- colours and type

function Tokens() {
  const swatch = (names: string[]) => names.map((n) => <div key={n} className={css.token}><span style={{ background: `var(--${n})` }} /><code>{n}</code></div>);
  return (
    <>
      <Specimen title="Surfaces"><div className={css.tokens}>{swatch(['bench', 'well', 'panel', 'raised', 'control', 'control-hover', 'line', 'line-strong'])}</div></Specimen>
      <Specimen title="Text and accent"><div className={css.tokens}>{swatch(['ink', 'ink-2', 'ink-3', 'ink-off', 'signal', 'ok', 'warn', 'danger'])}</div></Specimen>
      <Specimen title="Items on the timeline"><div className={css.tokens}>{swatch(['clip', 'over', 'title', 'caption', 'sound', 'adjust'])}</div></Specimen>
      <Specimen title="Type">
        <p style={{ font: 'var(--type-heading)' }}>Heading, 18 px</p>
        <p style={{ font: 'var(--type-dialog)' }}>Dialog text, 13 px. Your file is ready.</p>
        <p style={{ font: 'var(--type-strong)' }}>Panel title, 12 px</p>
        <p>Body, 12 px. Größe, naïve, œuvre, żółty.</p>
        <p style={{ font: 'var(--type-label)', color: 'var(--ink-2)' }}>Label, 11 px</p>
        <p style={{ font: 'var(--type-number)' }}>0123456789 −12.5 dB 100%</p>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- buttons

function Buttons() {
  const [tool, setTool] = useState<'select' | 'cut'>('select');
  const [magnet, setMagnet] = useState(true);
  const [busy, setBusy] = useState(false);
  const work = () => { setBusy(true); setTimeout(() => setBusy(false), 1500); };
  const row = (disabled?: boolean) => (
    <Line>
      <Button variant="primary" disabled={disabled}>Export</Button>
      <Button disabled={disabled}>Save version</Button>
      <Button variant="quiet" disabled={disabled}>Cancel</Button>
      <Button variant="danger" disabled={disabled}>Delete project</Button>
    </Line>
  );
  return (
    <>
      <Specimen title="Kinds">{row()}{row(true)}</Specimen>
      <Specimen title="Sizes and icons">
        <Line><Button size="s" icon={Plus}>Add track</Button><Button icon={Upload}>Import</Button><Button size="l" variant="primary" icon={ArrowUpFromLine}>Export</Button></Line>
        <Line><Button data-test="busy" busy={busy} onClick={work}>Normalise sound</Button><Button variant="primary" busy>Export</Button><Button variant="quiet" size="s" icon={FolderOpen}>Open</Button></Line>
      </Specimen>
      <Specimen title="Icon buttons">
        <Line>
          <IconButton icon={MousePointer2} label="Select" shortcut="V" pressed={tool === 'select'} onClick={() => setTool('select')} />
          <IconButton icon={Scissors} label="Cut" shortcut="C" pressed={tool === 'cut'} onClick={() => setTool('cut')} />
          <IconButton icon={Magnet} label="Magnet" shortcut="N" detail="Clips close up by themselves" pressed={magnet} onClick={() => setMagnet(!magnet)} />
          <span className={css.gap} />
          <IconButton icon={Undo2} label="Undo" shortcut="Mod+Z" onClick={say('Undo')} />
          <IconButton icon={Redo2} label="Redo" shortcut="Shift+Mod+Z" detail="Nothing to redo" disabled />
          <IconButton icon={Trash2} label="Delete" shortcut="Backspace" variant="danger" />
        </Line>
        <Line>
          <IconButton size="s" icon={Copy} label="Duplicate" variant="solid" />
          <IconButton icon={Copy} label="Duplicate" variant="solid" />
          <IconButton size="l" icon={Play} filled label="Play" shortcut="Space" variant="solid" />
          <IconButton icon={Copy} label="Duplicate" variant="solid" disabled />
        </Line>
      </Specimen>
      <Specimen title="Shortcuts and tooltip">
        <Line><Kbd keys="Mod+K" /><Kbd keys="Shift+Mod+Z" /><Kbd keys="Alt+ArrowLeft" /><Kbd keys="Space" /></Line>
        <Line><Kbd look="keys" keys="Mod+K" /><Kbd look="keys" keys="Shift+Mod+Z" /><Kbd look="keys" keys="Alt+ArrowLeft" /><Kbd look="keys" keys="Space" /></Line>
        <Line><Tooltip label="Split at the playhead" shortcut="S" detail="Select a clip first"><Button icon={SquareSplitHorizontal}>Rest here</Button></Tooltip><span>Help next to a word</span><Hint title="Voice clean-up"><p>Removes rumble, evens out loud and quiet words, and makes speech easier to follow.</p><p>Around 50 % is right for most microphones.</p></Hint></Line>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- values

/** Counts gestures, so a test can check that one drag is one undo step. */
function useLog() {
  const [log, setLog] = useState({ starts: 0, changes: 0, ends: 0 });
  const add = (k: keyof typeof log) => () => setLog((l) => ({ ...l, [k]: l[k] + 1 }));
  return { log, onStart: add('starts'), onEnd: add('ends'), count: add('changes') };
}

function Values() {
  const [a, setA] = useState(40);
  const [b, setB] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [x, setX] = useState<number | null>(120);
  const [mixed, setMixed] = useState<number | null>(null);
  const [angle, setAngle] = useState(30);
  const [opacity, setOpacity] = useState(0.8);
  const [color, setColor] = useState('#ff6b35');
  const [none, setNone] = useState<string | null>(null);
  const { log, count, ...gesture } = useLog();
  return (
    <>
      <Specimen title="Slider">
        <div data-test="slider"><Slider label="Volume" value={a} min={0} max={100} defaultValue={50} onChange={(v) => { count(); setA(v); }} {...gesture} /></div>
        <div data-test="slider-zero"><Slider label="Balance" value={b} min={-100} max={100} origin={0} onChange={setB} /></div>
        <div data-test="slider-log"><Slider label="Speed" value={speed} min={0.1} max={16} step={0.05} origin={1} curve="log" snaps={[0.5, 1, 2, 4]} format={(v) => `${v.toFixed(2)}×`} onChange={setSpeed} /></div>
        <Slider label="Off" value={30} min={0} max={100} disabled onChange={() => {}} />
        <Slider label="Mixed" value={null} min={0} max={100} onChange={() => {}} />
        <output className={css.log} data-test="log">{`${a} · ${log.starts} started · ${log.changes} changes · ${log.ends} ended`}</output>
      </Specimen>
      <Specimen title="Number">
        <Line>
          <span data-test="number"><NumberField label="X" prefix="X" unit="px" value={x} step={1} precision={1} width={84} defaultValue={0} onChange={setX} /></span>
          <NumberField label="Mixed" unit="px" value={mixed} width={64} onChange={setMixed} />
          <NumberField label="Off" unit="px" value={12} width={64} disabled onChange={() => {}} />
        </Line>
        <Line>
          <span data-test="opacity"><NumberField label="Opacity" unit="%" value={opacity} min={0} max={1} step={0.01} scale={100} onChange={setOpacity} /></span>
          <NumberField label="Gain" unit="dB" signed value={4.5} min={-24} max={24} step={0.5} width={68} onChange={() => {}} />
        </Line>
        <output className={css.log} data-test="number-log">{`x ${x} · opacity ${opacity}`}</output>
      </Specimen>
      <Specimen title="Angle">
        <Line><span data-test="angle"><AngleField label="Rotation" value={angle} onChange={setAngle} /></span><AngleField label="Off" value={90} disabled onChange={() => {}} /><AngleField label="Mixed" value={null} onChange={() => {}} /></Line>
      </Specimen>
      <Specimen title="Colour">
        <Line>
          <span data-test="color"><ColorField label="Text colour" value={color} swatches={['#ff6b35', '#ffffff', '#0f1110', '#ffd23f', '#3d8bff', '#22c7d6']} onChange={setColor} /></span>
          <ColorField label="Box" value={none} onChange={setNone} />
          <ColorField label="Off" value="#3d8bff" disabled onChange={() => {}} />
          <ColorField label="Outline" compact value={color} onChange={setColor} />
        </Line>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- choices

const FONTS: FontOption[] = [
  ['Instrument Sans', 'Sans'], ['Helvetica Neue', 'Sans'], ['Avenir Next', 'Sans'], ['Futura', 'Sans'], ['Impact', 'Sans'],
  ['Georgia', 'Serif'], ['Baskerville', 'Serif'], ['Didot', 'Serif'], ['American Typewriter', 'Serif'],
  ['Bradley Hand', 'Handwriting'], ['Noteworthy', 'Handwriting'], ['Snell Roundhand', 'Handwriting'], ['Geist Mono', 'Fixed width'], ['Menlo', 'Fixed width'],
].map(([name, category]) => ({ id: name.toLowerCase().replace(/ /g, '-'), name, category }));

const COUNTRIES: ComboOption[] = ['Deutsch', 'English', 'Español', 'Français', 'Italiano', 'Nederlands', 'Polski', 'Português', 'Svenska', 'Türkçe', 'Čeština', '日本語'].map((label) => ({ value: label, label }));

function Choices() {
  const [fps, setFps] = useState(30);
  const [size, setSize] = useState<string | null>('1080');
  const [font, setFont] = useState('georgia');
  const [preview, setPreview] = useState<string | null>(null);
  const [lang, setLang] = useState<string | null>(null);
  const [align, setAlign] = useState<'left' | 'center' | 'right' | null>('center');
  const [style, setStyle] = useState<('bold' | 'italic' | 'underline')[]>(['bold']);
  const [fit, setFit] = useState<'contain' | 'cover' | 'stretch' | null>('contain');
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const shown = FONTS.find((f) => f.id === (preview ?? font));
  return (
    <>
      <Specimen title="Select">
        <Line>
          <span data-test="select" className={css.w120}><Select label="Frame rate" value={fps} options={[24, 25, 30, 50, 60].map((v) => ({ value: v, label: `${v} fps` }))} onChange={setFps} /></span>
          <span className={css.w120}><Select label="Mixed" value={null} options={[{ value: 'a', label: 'One' }]} onChange={() => {}} /></span>
        </Line>
        <Line>
          <span className={css.w120}><Select label="Off" disabled value="a" options={[{ value: 'a', label: 'One' }]} onChange={() => {}} /></span>
          <Select
            label="Size" size="l" width={190} value={size} onChange={setSize}
            options={[
              { label: 'Landscape', options: [{ value: '2160', label: '4K', detail: '3840 × 2160' }, { value: '1080', label: 'Full HD', detail: '1920 × 1080' }] },
              { label: 'Upright', options: [{ value: 'short', label: 'Short', detail: '1080 × 1920' }, { value: 'post', label: 'Post', detail: '1080 × 1350', disabled: true }] },
            ]}
          />
        </Line>
      </Specimen>
      <Specimen title="Search and choose">
        <Line><span data-test="font" className={css.w180}><FontSelect fonts={FONTS} value={font} onChange={setFont} onPreview={setPreview} /></span></Line>
        <p className={css.sample} style={{ fontFamily: `"${shown?.name}"` }}>The first cut is the longest</p>
        <Line><span data-test="combo" className={css.w180}><Combobox label="Language" placeholder="Language" value={lang} options={COUNTRIES} onChange={setLang} /></span></Line>
      </Specimen>
      <Specimen title="One of a few">
        <Line><span data-test="segmented"><Segmented label="Fit" value={fit} onChange={setFit} options={[{ value: 'contain', label: 'Fit' }, { value: 'cover', label: 'Fill' }, { value: 'stretch', label: 'Stretch' }]} /></span></Line>
        <Line>
          <Segmented label="Align" value={align} onChange={setAlign} options={[{ value: 'left', label: 'Left', icon: AlignLeft }, { value: 'center', label: 'Centre', icon: AlignCenter }, { value: 'right', label: 'Right', icon: AlignRight }]} />
          <ToggleGroup label="Style" value={style} onChange={setStyle} options={[{ value: 'bold', label: 'Bold', icon: Bold, shortcut: 'Mod+B' }, { value: 'italic', label: 'Italic', icon: Italic, shortcut: 'Mod+I' }, { value: 'underline', label: 'Underline', icon: Underline }]} />
        </Line>
        <Line><Segmented size="m" label="Quality" value="standard" onChange={() => {}} options={[{ value: 'draft', label: 'Draft' }, { value: 'standard', label: 'Standard' }, { value: 'high', label: 'High', disabled: true }]} /></Line>
        <Line><Segmented label="Off" disabled value="a" onChange={() => {}} options={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }]} /></Line>
      </Specimen>
      <Specimen title="On and off">
        <Line><Switch label="On" checked={on} onChange={setOn} /><Switch label="Off" checked={off} onChange={setOff} /><Switch label="Locked on" checked disabled onChange={() => {}} /><Switch label="Locked off" checked={false} disabled onChange={() => {}} /></Line>
        <Checkbox checked={on} onChange={setOn}>Keep the pitch</Checkbox>
        <Checkbox checked={off} onChange={setOff} detail="Up to 60 seconds, upright">Export a Short as well</Checkbox>
        <Checkbox checked="mixed" onChange={() => {}}>Some of them</Checkbox>
        <Checkbox checked disabled onChange={() => {}}>Always on</Checkbox>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- text

function TextParts() {
  const [name, setName] = useState('Holiday');
  const [title, setTitle] = useState('Three days in the mountains\nand not a single cloud');
  const [query, setQuery] = useState('');
  return (
    <>
      <Specimen title="Field">
        <Field label="Project name" help="Also the name of the exported file."><span data-test="text"><TextField size="m" value={name} onCommit={setName} selectOnFocus /></span></Field>
        <Field label="Chapter" error="Two chapters start at the same time.">{(ids) => <TextField {...ids} size="m" value="Intro" invalid onChange={() => {}} />}</Field>
        <Field label="Locked"><TextField size="m" value="holiday.mp4" disabled /></Field>
      </Specimen>
      <Specimen title="Grows with the text">
        <Field label="Text"><TextArea value={title} onChange={setTitle} placeholder="Type your title" /></Field>
        <Field label="Empty"><TextArea value="" onChange={() => {}} placeholder="Type your title" minRows={1} /></Field>
      </Specimen>
      <Specimen title="Search">
        <span data-test="search"><SearchField value={query} onChange={setQuery} placeholder="Search effects" shortcut="Mod+F" /></span>
        <SearchField size="s" value="glow" onChange={() => {}} placeholder="Search titles" />
        <SearchField size="l" value="" onChange={() => {}} placeholder="Search everything" />
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- inspector

function InspectorParts() {
  const [tab, setTab] = useState<'picture' | 'sound' | 'speed' | 'animate'>('picture');
  const [v, setV] = useState<Record<string, number>>({ x: 0, y: 0, scale: 1.25, rotation: 0, opacity: 1, exposure: 12, contrast: 0, temperature: -18, radius: 0.1, blur: 0.3 });
  const [key, setKey] = useState<'off' | 'on' | 'here'>('here');
  const [shadow, setShadow] = useState(true);
  const [glow, setGlow] = useState(false);
  const [flip, setFlip] = useState(false);
  const [fit, setFit] = useState<'contain' | 'cover' | 'stretch'>('contain');
  const [color, setColor] = useState('#101211');
  const set = (k: string) => (n: number) => setV((all) => ({ ...all, [k]: n }));
  const menu: MenuEntry[] = [{ label: 'Previous keyframe', onSelect() {} }, { label: 'Next keyframe', onSelect() {} }, 'separator', { label: 'Remove all keyframes', danger: true, onSelect: () => setKey('off') }];
  const keyframe = { state: key, menu, onToggle: () => setKey(key === 'here' ? 'on' : 'here') };
  const off = { state: 'off' as const, onToggle() {} };
  const picture = (
    <>
      <Section id="gallery.place" title="Placement" action={<KeyframeNav onPrevious={() => {}} />} changed onReset={() => setV((all) => ({ ...all, x: 0, y: 0, scale: 1, rotation: 0 }))}>
        <Row label="Position" keyframe={off}>
          <NumberField label="Position X" prefix="X" value={v.x} wide onChange={set('x')} />
          <NumberField label="Position Y" prefix="Y" value={v.y} wide onChange={set('y')} />
        </Row>
        <SliderField label="Size" value={v.scale} min={0.1} max={4} step={0.01} scale={100} unit="%" origin={1} curve="log" typedMax={10} keyframe={keyframe} onChange={set('scale')} />
        <Row label="Rotation" changed={v.rotation !== 0} onReset={() => set('rotation')(0)} keyframe={off}><AngleField value={v.rotation} onChange={set('rotation')} /></Row>
        <SliderField label="Opacity" value={v.opacity} min={0} max={1} step={0.01} scale={100} unit="%" defaultValue={1} keyframe={{ state: 'on', onToggle() {} }} onChange={set('opacity')} />
        <Row label="Fit" keyframe={null}><Segmented wide value={fit} onChange={setFit} options={[{ value: 'contain', label: 'Fit' }, { value: 'cover', label: 'Fill' }, { value: 'stretch', label: 'Stretch' }]} /></Row>
        <SwitchRow label="Mirror" checked={flip} onChange={setFlip} keyframe={null} />
      </Section>
      <Section id="gallery.color" title="Colour" hint={<p>Corrects the picture itself. Looks and effects come on top of it.</p>} changed onReset={() => setV((all) => ({ ...all, exposure: 0, contrast: 0, temperature: 0 }))}>
        <SliderField label="Exposure" value={v.exposure} min={-100} max={100} origin={0} signed onChange={set('exposure')} />
        <SliderField label="Contrast" value={v.contrast} min={-100} max={100} origin={0} signed onChange={set('contrast')} />
        <SliderField label="Temperature" value={v.temperature} min={-100} max={100} origin={0} signed onChange={set('temperature')} hint={<p>Left is cooler, right is warmer.</p>} />
        <SliderField label="Saturation" value={null} min={-100} max={100} origin={0} signed onChange={() => {}} />
        <SliderField label="Hue" value={0} min={-180} max={180} origin={0} unit="°" disabled onChange={() => {}} />
      </Section>
      <Section id="gallery.shadow" title="Shadow" enabled={shadow} onEnabledChange={setShadow}>
        <Row label="Colour"><ColorField value={color} onChange={setColor} /></Row>
        <SliderField label="Softness" value={v.blur} min={0} max={1} step={0.01} scale={100} unit="%" onChange={set('blur')} />
      </Section>
      <Section id="gallery.glow" title="Glow" enabled={glow} onEnabledChange={setGlow}>
        <SliderField label="Amount" value={v.radius} min={0} max={1} step={0.01} scale={100} unit="%" onChange={set('radius')} />
      </Section>
      <Section id="gallery.more" title="Crop and mask" defaultOpen={false}><Row label="Nothing yet">-</Row></Section>
    </>
  );
  const empty = (title: string) => <EmptyState icon={Settings2} title={title} />;
  return (
    <>
      <Specimen title="A clip, 300 px wide" bare>
        <div className={css.inspector} data-test="inspector">
          <Tabs
            label="Clip" value={tab} onChange={setTab}
            items={[
              { value: 'picture', label: 'Picture', content: picture },
              { value: 'sound', label: 'Sound', content: empty('This clip has no sound') },
              { value: 'speed', label: 'Speed', content: empty('Speed') },
              { value: 'animate', label: 'Animate', count: 2, content: empty('Animate') },
            ]}
          />
        </div>
      </Specimen>
      <Specimen title="The smallest width, 280 px" bare>
        <div className={css.inspector} style={{ width: 280 }}>{picture}</div>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- menus and layers

const CLIP_MENU: MenuEntry[] = [
  { label: 'Split', icon: SquareSplitHorizontal, shortcut: 'S', onSelect: say('Split') },
  { label: 'Duplicate', icon: Copy, shortcut: 'Mod+D', onSelect: say('Duplicated') },
  { label: 'Rename', icon: Pencil, onSelect: say('Rename') },
  'separator',
  { kind: 'check', label: 'Clip is visible', checked: true, shortcut: 'V', onSelect: say('Visible') },
  {
    kind: 'sub', label: 'Speed', icon: Settings2,
    items: [{ kind: 'radio', label: 'Speed', value: '1', options: [{ value: '0.5', label: 'Half' }, { value: '1', label: 'Normal' }, { value: '2', label: 'Double' }], onChange: (s) => { toast({ title: `Speed ${s}` }); } }],
  },
  { label: 'Paste look', detail: 'Copy one first', disabled: true, onSelect() {} },
  'separator',
  { label: 'Delete', icon: Trash2, shortcut: 'Backspace', danger: true, onSelect: say('Deleted') },
];

function Layers() {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const [name, setName] = useState('Holiday');
  const [quality, setQuality] = useState<'draft' | 'standard' | 'high'>('standard');
  const [answer, setAnswer] = useState('');
  const ask = async () => {
    const yes = await confirm({ title: 'Delete “Holiday”?', detail: 'The project is removed. Its videos and sounds stay in the library.', action: 'Delete project', tone: 'danger' });
    setAnswer(yes ? 'Deleted' : 'Kept');
  };
  return (
    <>
      <Specimen title="Menus">
        <Line>
          <Menu trigger={<Button data-test="menu">Clip</Button>} items={CLIP_MENU} />
          <Menu trigger={<IconButton icon={Settings2} label="View" />} items={[{ kind: 'heading', label: 'Preview quality' }, { kind: 'radio', label: 'Preview quality', value: 'auto', options: [{ value: 'auto', label: 'Automatic' }, { value: 'full', label: 'Full' }, { value: 'half', label: 'Half' }], onChange() {} }]} />
        </Line>
        <ContextMenu items={CLIP_MENU}><div className={css.target} data-test="context">Right-click here</div></ContextMenu>
        <div className={css.target} data-test="point" onContextMenu={(e) => openMenu(e, CLIP_MENU, 'Clip')}>Or here (openMenu)</div>
      </Specimen>
      <Specimen title="Popover">
        <Line>
          <Popover title="Snapping" heading trigger={<Button data-test="popover">Snapping</Button>}>
            {(close) => <div className={css.stack}><Checkbox checked onChange={() => {}}>Clip edges</Checkbox><Checkbox checked={false} onChange={() => {}}>Beats</Checkbox><NumberField label="Distance" unit="px" value={8} onChange={() => {}} /><Button size="s" onClick={close}>Close</Button></div>}
          </Popover>
        </Line>
      </Specimen>
      <Specimen title="Dialogs">
        <Line>
          <Button data-test="dialog" onClick={() => setOpen(true)}>Export</Button>
          <Button data-test="long" onClick={() => setLong(true)}>Long dialog</Button>
          <Button data-test="confirm" onClick={() => void ask()}>Delete</Button>
          <span data-test="answer">{answer}</span>
        </Line>
        <Dialog
          open={open} onOpenChange={setOpen} title="Export video" description="An MP4 for YouTube, 1920 × 1080 with 30 frames per second."
          footerStart={<span className={css.quiet}>About 240 MB</span>}
          footer={<><Button size="l" onClick={() => setOpen(false)}>Cancel</Button><Button size="l" variant="primary" onClick={() => { setOpen(false); toast({ title: 'Export started', detail: name, progress: 0.35 }); }}>Export</Button></>}
        >
          <div className={css.stack}>
            <Field label="Name"><TextField size="l" value={name} onChange={setName} /></Field>
            <Field label="Quality"><Segmented size="m" wide value={quality} onChange={setQuality} options={[{ value: 'draft', label: 'Draft' }, { value: 'standard', label: 'Standard' }, { value: 'high', label: 'High' }]} /></Field>
            <Field label="Size"><Select size="l" value="1080" options={[{ value: '1080', label: '1920 × 1080' }, { value: '720', label: '1280 × 720' }]} onChange={() => {}} /></Field>
            <Checkbox checked onChange={() => {}} detail="Your markers, ready for the description">Copy chapters</Checkbox>
          </div>
        </Dialog>
        <Dialog open={long} onOpenChange={setLong} title="Keyboard shortcuts" size="l" footer={<Button size="l" onClick={() => setLong(false)}>Done</Button>}>
          <div className={css.keys}>{Array.from({ length: 60 }, (_, i) => <div key={i}><span>Action {i + 1}</span><Kbd look="keys" keys={i % 2 ? 'Mod+K' : 'Shift+Alt+L'} /></div>)}</div>
        </Dialog>
      </Specimen>
      <Specimen title="Messages">
        <Line>
          <Button data-test="toast" onClick={() => toast({ title: 'Clip deleted', action: { label: 'Undo', onClick: say('Clip is back') } })}>With undo</Button>
          <Button data-test="toast-ok" onClick={() => toast({ tone: 'success', title: 'Export finished', detail: 'Holiday.mp4, 214 MB', action: { label: 'Show', onClick() {} } })}>Success</Button>
          <Button data-test="toast-error" onClick={() => toast({ tone: 'error', title: 'This file cannot be used', detail: 'notes.txt is not a video, sound or image.' })}>Error</Button>
          <Button data-test="toast-warning" onClick={() => toast({ tone: 'warning', title: 'Not much space left', detail: 'Export may need 2 GB.' })}>Warning</Button>
        </Line>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- library

const NAMES = ['holiday-morning.mp4', 'IMG_2041.MOV', 'interview wide.mp4', 'logo.png', 'drone over the lake, second flight.mp4', 'music.mp3'];
interface Fake { id: string; name: string; length: number }
const MANY: Fake[] = Array.from({ length: 5000 }, (_, i) => ({ id: `f${i}`, name: `Clip ${i + 1}`, length: 3 + ((i * 37) % 240) }));

/** A flat stand-in for a thumbnail. */
const Shot = ({ hue }: { hue: number }) => (
  <svg viewBox="0 0 160 90" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden>
    <rect width="160" height="90" fill={`hsl(${hue} 22% 62%)`} /><circle cx={40 + (hue % 90)} cy="30" r="11" fill={`hsl(${hue} 40% 84%)`} />
    <path d="M0 70 45 38l34 26 28-18 53 36v8H0z" fill={`hsl(${hue + 20} 24% 34%)`} />
  </svg>
);

function LibraryParts() {
  const [selected, setSelected] = useState(0);
  const [tool, setTool] = useState<'media' | 'audio' | 'titles' | 'shapes' | 'effects' | null>('media');
  const [skim, setSkim] = useState<number | null>(null);
  const add = { label: 'Add to timeline', onClick: say('Added') };
  return (
    <>
      <Specimen title="Tiles">
        <TileGrid label="Media" minWidth={120}>
          <Tile title={NAMES[0]} thumb={<Shot hue={200} />} meta="0:12" selected={selected === 0} onSelect={() => setSelected(0)} onOpen={say('Open')} action={add} draggable onSkim={setSkim} detail={skim === null ? undefined : `${Math.round(skim * 12)} s`} />
          <Tile title={NAMES[1]} thumb={<Shot hue={20} />} meta="1:04:10" selected={selected === 1} onSelect={() => setSelected(1)} action={add} />
          <Tile title={NAMES[2]} thumb={<Shot hue={130} />} meta="2:31" busy={0.4} selected={selected === 2} onSelect={() => setSelected(2)} action={add} />
          <Tile title={NAMES[3]} icon={Image} busy selected={selected === 3} onSelect={() => setSelected(3)} />
          <Tile title={NAMES[4]} icon={Film} error="The file is damaged" selected={selected === 4} onSelect={() => setSelected(4)} />
          <Tile title="Not for sounds" icon={Sparkles} disabled />
        </TileGrid>
      </Specimen>
      <Specimen title="In a list">
        <TileGrid label="Sounds" minWidth={400} gap={0}>
          <Tile layout="row" title={NAMES[5]} icon={Music} aspect={1} meta="3:20" selected onSelect={() => {}} action={add} />
          <Tile layout="row" title={NAMES[0]} thumb={<Shot hue={200} />} meta="0:12, 1920 × 1080" onSelect={() => {}} action={add} />
          <Tile layout="row" title={NAMES[4]} icon={Film} error="The file is damaged" onSelect={() => {}} />
        </TileGrid>
      </Specimen>
      <Specimen title="5000 items in a grid" bare>
        <div className={css.box} data-test="grid">
          <VirtualGrid label="Clips" items={MANY} keyOf={(c) => c.id} minWidth={92} itemHeight={(w) => Math.round((w * 9) / 16) + 22} render={(c, i) => <Tile title={c.name} thumb={<Shot hue={(i * 47) % 360} />} meta={formatDuration(c.length)} onSelect={() => {}} action={add} />} />
        </div>
      </Specimen>
      <Specimen title="5000 lines" bare>
        <div className={css.box} data-test="list">
          <VirtualList label="Words" items={MANY} keyOf={(c) => c.id} itemHeight={40} render={(c) => <Tile layout="row" title={c.name} icon={AudioLines} aspect={1} meta={formatDuration(c.length)} onSelect={() => {}} />} />
        </div>
      </Specimen>
      <Specimen title="Tool rail" bare>
        <div className={css.rail} data-test="rail">
          <div className={css.railBar}><Rail label="Tools" value={tool} onSelect={(t) => setTool(t === tool ? null : t)} items={[{ value: 'media', label: 'Media', icon: Clapperboard }, { value: 'audio', label: 'Audio', icon: AudioLines }, { value: 'titles', label: 'Titles', icon: Type }, { value: 'shapes', label: 'Shapes', icon: Shapes }, { value: 'effects', label: 'Effects', icon: Sparkles }]} /></div>
          {tool && <div className={css.railPanel}><Panel title={tool[0].toUpperCase() + tool.slice(1)} actions={<IconButton icon={Upload} label="Import" />} bar={<SearchField value="" onChange={() => {}} placeholder="Search" />}><EmptyState icon={Clapperboard} title="Drop your footage here" detail="Videos, sounds and images up to 2 GB" action={<Button size="s">Choose files</Button>} /></Panel></div>}
        </div>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- time and level

function TimeParts() {
  const [frame, setFrame] = useState(2517);
  const [playing, setPlaying] = useState(false);
  const loud = useRef(0);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setFrame((f) => f + 1), 1000 / 30);
    return () => clearInterval(timer);
  }, [playing]);
  const read = (): Levels => {
    const t = performance.now() / 1000;
    loud.current = 0.25 + 0.2 * Math.sin(t * 5) + 0.25 * Math.abs(Math.sin(t * 1.3)) + (Math.sin(t * 0.8) > 0.97 ? 0.5 : 0);
    return { peakL: Math.min(1, loud.current), peakR: Math.min(1, loud.current * 0.85), rmsL: loud.current * 0.5, rmsR: loud.current * 0.42 };
  };
  const still = (): Levels => ({ peakL: 0.8, peakR: 0.62, rmsL: 0.34, rmsR: 0.28 });
  return (
    <>
      <Specimen title="Timecode">
        <Line><span data-test="timecode"><TimecodeField label="Playhead" frame={frame} fps={30} onCommit={setFrame} /></span><span className={css.quiet}>/</span><Timecode frame={108000} fps={30} quiet /></Line>
        <Line><Timecode size="s" frame={95} fps={30} /><Timecode size="s" frame={2517} fps={29.97} /><Timecode size="s" frame={0} fps={30} quiet /></Line>
      </Specimen>
      <Specimen title="Transport">
        <Line>
          <IconButton icon={SkipBack} label="To the start" shortcut="Home" />
          <IconButton size="l" icon={playing ? Pause : Play} filled label={playing ? 'Pause' : 'Play'} shortcut="Space" onClick={() => setPlaying(!playing)} />
          <IconButton icon={SkipForward} label="To the end" shortcut="End" />
          <IconButton icon={Repeat} label="Loop" pressed={false} />
        </Line>
      </Specimen>
      <Specimen title="Level">
        <div className={css.meters}><Meter read={read} active={playing} scale /><Meter read={still} active /><Meter read={still} active={false} scale /></div>
      </Specimen>
    </>
  );
}

// ---------------------------------------------------------------- status

function StatusParts() {
  const [value, setValue] = useState(0.6);
  return (
    <>
      <Specimen title="Progress">
        <ProgressBar label="Export" value={value} />
        <ProgressBar label="Preparing" value={null} />
        <Line><ProgressRing label="Export" value={value} /><ProgressRing label="Waiting" value={null} /><ProgressRing label="Export" value={0.8} size={32} /><Spinner /><Button size="s" onClick={() => setValue((v) => (v >= 1 ? 0 : v + 0.2))}>Go on</Button></Line>
      </Specimen>
      <Specimen title="Loading"><Skeleton height={60} /><Skeleton width="70%" /><Skeleton width="40%" /></Specimen>
      <Specimen title="Nothing yet"><EmptyState icon={Clapperboard} title="Drop your footage here" detail="Videos, sounds and images up to 2 GB" action={<Button size="s" icon={Upload}>Choose files</Button>} /></Specimen>
      <Specimen title="Went wrong"><EmptyState tone="error" icon={Film} title="The project could not be loaded" detail="The server does not answer. Is it still running?" action={<Button size="s">Try again</Button>} /></Specimen>
    </>
  );
}

// ---------------------------------------------------------------- frames

function Frames() {
  const [open, setOpen] = useState(true);
  const pane = (text: string) => <div className={css.pane}>{text}</div>;
  return (
    <Specimen title="Panels with splitters" wide bare>
      <div className={css.panes} data-test="panes">
        <ResizablePanels
          id="gallery" direction="row"
          panels={[
            { id: 'left', label: 'Library', start: () => 180, min: 120, max: 400, collapsed: !open, onCollapsedChange: (c) => setOpen(!c), content: pane('Drag me small to fold me away') },
            { id: 'middle', label: 'Viewer', min: 160, content: pane('I take the rest') },
            { id: 'right', label: 'Inspector', start: (w) => w * 0.25, share: true, min: 120, content: pane('I keep my share') },
          ]}
        />
      </div>
    </Specimen>
  );
}
