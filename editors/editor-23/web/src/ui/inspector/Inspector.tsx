// The right-hand panel: shows whatever fits the current selection.
import { AudioLines, Blend, Captions, Copy, Film, Image, Layers, Lock, Music, Replace, Shapes, Trash2, Type } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import * as cmd from '../../timeline/commands.ts';
import { findItem, isLocked, isLockedKey, setTrackFlag, trackKey } from '../../state/ops.ts';
import type { Found, ItemKind } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { speedOf } from '../../../../shared/timeline.ts';
import type { Clip, Title } from '../../../../shared/types.ts';
import { openMenu } from '../common/Menu.tsx';
import { Section, Segmented } from '../common/fields.tsx';
import { percent } from '../common/Slider.tsx';
import { replaceClipMedia } from '../edit.ts';
import { plural } from '../format.ts';
import { useUi } from '../uiStore.ts';
import { syncBySound, syncChoice, useSync } from './actions.ts';
import { AnimSection } from './Anim.tsx';
import { AudioPanel, loopedBed } from './AudioPanel.tsx';
import { CaptionInspector } from './CaptionInspector.tsx';
import { AnimatePanel, ColorPanel, EffectsPanel, FreezeButton, SpeedSection, VideoPanel } from './ClipInspector.tsx';
import { ProjectInspector } from './ProjectInspector.tsx';
import { ShapeInspector } from './ShapeInspector.tsx';
import { TitleInspector } from './TitleInspector.tsx';
import { TransitionInspector } from './TransitionInspector.tsx';
import { KIND_LABELS, ItemSlider, PropSlider, idsOf } from './common.tsx';

type Tab = 'video' | 'audio' | 'speed' | 'color' | 'effects' | 'animate';
const TAB_LABELS: Record<Tab, string> = { video: 'Video', audio: 'Audio', speed: 'Speed', color: 'Colour', effects: 'Effects', animate: 'Animate' };
const ICONS: Record<ItemKind, typeof Film> = { clip: Film, overlay: Layers, audio: Music, title: Type, caption: Captions, shape: Shapes };

function Header({ icon, title, detail, tabs, tab, children, actions }: {
  icon: ReactNode; title: string; detail?: string; tabs?: Tab[]; tab?: Tab; children?: ReactNode; actions?: boolean;
}) {
  return (
    <header className="insp-header">
      <div className="insp-title">
        <span className="insp-icon">{icon}</span>
        <div>
          <h2 title={title}>{title}</h2>
          {detail && <small>{detail}</small>}
        </div>
        {children}
        {actions && (
          <>
            <button className="btn ghost icon small" aria-label="Duplicate" data-tip="Duplicate" data-keys="⌘D" onClick={() => cmd.duplicateSelection()}>
              <Copy size={13} />
            </button>
            <button className="btn ghost icon small" aria-label="Delete" data-tip="Delete" data-keys="⌫" onClick={() => cmd.deleteSelection(true)}>
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>
      {tabs && tabs.length > 1 && (
        <Segmented
          className="wide insp-tabs"
          label="Inspector page"
          value={tab!}
          onChange={(inspectorTab) => useUi.getState().set({ inspectorTab })}
          options={tabs.map((t) => ({ value: t, label: TAB_LABELS[t] }))}
        />
      )}
    </header>
  );
}

/** videos and pictures: tabs, depending on what all of them can do */
function Visuals({ items }: { items: Found[] }) {
  const media = useEditor((s) => s.media);
  const wanted = useUi((s) => s.inspectorTab) as Tab;
  const clips = items.map((f) => f.item as Clip);
  const first = media[clips[0].mediaId];
  const sound = clips.every((c) => media[c.mediaId]?.hasAudio || c.soundFrom);
  const moving = clips.every((c) => media[c.mediaId]?.type === 'video');
  const tabs: Tab[] = ['video', ...(sound ? ['audio' as const] : []), ...(moving ? ['speed' as const] : []), 'color', 'effects', 'animate'];
  const tab = tabs.includes(wanted) ? wanted : 'video';
  const one = items.length === 1 ? items[0] : null;
  const replace = (button: HTMLElement) => {
    // a file whose previews failed is fine to use: the original is what gets exported
    const options = Object.values(media).filter((m) => m.type !== 'audio' && m.status !== 'processing' && (m.type === 'image' || !!m.duration) && m.id !== clips[0].mediaId);
    openMenu(
      button,
      options.length
        ? [{ heading: 'Keep the edit, swap the footage' }, ...options.slice(0, 30).map((m) => ({ label: m.name, onClick: () => replaceClipMedia(clips[0].id, m.id) }))]
        : [{ heading: 'Import another video or picture first' }],
      'right',
    );
  };

  return (
    <>
      <Header
        icon={first?.type === 'image' ? <Image size={15} /> : items[0].kind === 'overlay' ? <Layers size={15} /> : <Film size={15} />}
        title={one ? (first?.name ?? 'Missing file') : `${items.length} clips`}
        detail={one ? (items[0].kind === 'overlay' ? 'Overlay' : first?.type === 'image' ? 'Picture' : `Video${speedOf(clips[0]) !== 1 ? ` · ${speedOf(clips[0])}×` : ''}`) : 'Changes apply to all'}
        tabs={tabs}
        tab={tab}
        actions
      >
        {one && (
          <button className="btn ghost icon small" aria-label="Replace the file" data-tip="Replace the file, keep the edit" onClick={(e) => replace(e.currentTarget)}>
            <Replace size={13} />
          </button>
        )}
      </Header>
      <div className="insp-scroll" key={tab}>
        {tab === 'video' && <VideoPanel items={items} />}
        {tab === 'audio' && <AudioPanel items={items} />}
        {tab === 'speed' && (
          <>
            <SpeedSection items={items} />
            {one && (
              <div className="insp-footer">
                <FreezeButton id={one.item.id} />
              </div>
            )}
          </>
        )}
        {tab === 'color' && <ColorPanel items={items} />}
        {tab === 'effects' && <EffectsPanel items={items} />}
        {tab === 'animate' && <AnimatePanel items={items} />}
      </div>
    </>
  );
}

function Sounds({ items }: { items: Found[] }) {
  const media = useEditor((s) => s.media);
  const bed = loopedBed(items);
  const one = items.length === 1 || bed ? (items[0].item as Clip) : null;
  return (
    <>
      <Header
        icon={<AudioLines size={15} />}
        title={one ? (one.label || media[one.mediaId]?.name || 'Sound') : `${items.length} sounds`}
        detail={bed && bed.length > 1 ? `Repeats ${bed.length} times to the end of the video` : one ? 'Sound' : 'Changes apply to all'}
        actions
      />
      <div className="insp-scroll">
        <AudioPanel items={items} />
        <SpeedSection items={items} />
      </div>
    </>
  );
}

/** a selection of different things: what they have in common */
function Mixed({ items }: { items: Found[] }) {
  const media = useEditor((s) => s.media);
  const counts = new Map<ItemKind, number>();
  for (const f of items) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  const sounding = items.filter((f) => (f.kind === 'clip' || f.kind === 'overlay' || f.kind === 'audio') && media[(f.item as Clip).mediaId]?.hasAudio);
  const project = useEditor((s) => s.project)!;
  const sync = syncChoice(project, items.map((f) => f.item.id));
  const comparing = useSync((s) => s.busy);
  const fading = items.filter((f) => f.kind !== 'audio' && f.kind !== 'caption');
  const animated = fading;
  return (
    <>
      <Header
        icon={<Blend size={15} />}
        title={`${items.length} items`}
        detail={[...counts].map(([k, n]) => `${n} ${KIND_LABELS[k][n === 1 ? 0 : 1].toLowerCase()}`).join(', ')}
        actions
      />
      <div className="insp-scroll">
        {sync && (
          <Section title="Separate microphone" id="mixed-sync">
            <p className="hint">Line the sound up with the video by listening to both. It then replaces the camera sound and stays in step through cuts.</p>
            <button className="btn wide-button" disabled={comparing} onClick={() => void syncBySound(sync.videos, sync.soundId, sync.soundItem)}>
              <AudioLines size={13} /> {comparing ? 'Comparing the sound…' : 'Sync by sound'}
            </button>
          </Section>
        )}
        {fading.length > 0 && (
          <Section title={`Opacity · ${plural(fading.length, 'item')}`} id="mixed-opacity">
            <PropSlider items={fading} prop="opacity" label="Opacity" min={0} max={1} def={1} {...percent} />
          </Section>
        )}
        {sounding.length > 0 && (
          <Section title={`Volume · ${plural(sounding.length, 'item')}`} id="mixed-volume">
            <ItemSlider<Clip> items={sounding} label="Volume" min={0} max={2} def={1} get={(c) => c.volume} set={(c, v) => void (c.volume = v)} {...percent} />
          </Section>
        )}
        {animated.length > 0 && <AnimSection items={animated} />}
        <p className="hint pad">Select items of one kind to change all their settings together.</p>
      </div>
    </>
  );
}

export function Inspector({ width }: { width: number }) {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const transition = useEditor((s) => s.selectedTransition);
  const scroller = useRef<HTMLElement>(null);
  const items = project ? (selection.map((id) => findItem(project, id)).filter(Boolean) as Found[]) : [];
  const cut = project && transition ? project.clips.find((c) => c.id === transition && c.transition) : null;
  const key = cut ? `cut:${cut.id}` : items.length ? items.map((f) => f.item.id).join() : 'project';

  useEffect(() => {
    scroller.current?.querySelector('.insp-scroll')?.scrollTo(0, 0);
  }, [key]);

  let body: ReactNode = null;
  if (!project) body = null;
  else if (cut) {
    body = (
      <>
        <Header icon={<Blend size={15} />} title="Transition" detail="Between two clips" />
        <div className="insp-scroll">
          <TransitionInspector clip={cut} />
        </div>
      </>
    );
  } else if (!items.length) {
    body = (
      <>
        <Header icon={<Film size={15} />} title="Project" detail={`${project.width}×${project.height} · ${project.fps} fps`} />
        <div className="insp-scroll">
          <ProjectInspector />
        </div>
      </>
    );
  } else {
    const kinds = new Set(items.map((f) => f.kind));
    const only = (...list: ItemKind[]) => [...kinds].every((k) => list.includes(k));
    if (only('clip', 'overlay')) body = <Visuals items={items} />;
    else if (only('audio')) body = <Sounds items={items} />;
    else if (only('title', 'shape', 'caption') && kinds.size === 1) {
      const kind = items[0].kind;
      const Icon = ICONS[kind];
      const name = items.length === 1 ? (kind === 'title' ? (items[0].item as Title).text.split('\n')[0] || 'Empty title' : KIND_LABELS[kind][0]) : `${items.length} ${KIND_LABELS[kind][1]}`;
      body = (
        <>
          <Header icon={<Icon size={15} />} title={name} detail={items.length === 1 ? KIND_LABELS[kind][0] : 'Changes apply to all'} actions />
          <div className="insp-scroll">
            {kind === 'title' ? <TitleInspector items={items} /> : kind === 'shape' ? <ShapeInspector items={items} /> : <CaptionInspector items={items} />}
          </div>
        </>
      );
    } else body = <Mixed items={items} />;
  }

  // a locked track shows its settings but takes no changes
  const lockedItems = project ? items.filter((f) => isLocked(project, f)) : [];
  const lockedKeys = cut && project ? (isLockedKey(project, 'main') ? ['main'] : []) : [...new Set(lockedItems.map(trackKey))];
  const frozen = cut ? lockedKeys.length > 0 : items.length > 0 && lockedItems.length === items.length;
  const unlock = () =>
    useEditor.getState().apply('Unlock track', (d) => {
      for (const k of lockedKeys) setTrackFlag(d, k, 'locked', false);
    });

  return (
    <aside className="inspector" style={{ width }} ref={scroller} aria-label="Inspector" data-count={idsOf(items).length}>
      {lockedKeys.length > 0 && (
        <p className="locked-note">
          <Lock size={13} />
          <span>{frozen ? 'This track is locked.' : `${plural(lockedItems.length, 'item')} on a locked track will not change.`}</span>
          <button className="btn" onClick={unlock}>Unlock</button>
        </p>
      )}
      <div className="insp-body" inert={frozen}>
        {body}
      </div>
    </aside>
  );
}
