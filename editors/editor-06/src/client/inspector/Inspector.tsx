// The right side of the editor: everything about what is selected, or about the whole video when nothing is.
import { Settings2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MediaItem } from '@shared/types';
import { itemEnd } from '@shared/timing';
import { runCommand } from '../edit/commands';
import { captionsOf, isTrackLocked, itemName, setTrack, type Placed } from '../edit/ops';
import { useSelectedItems } from '../state/hooks';
import { clearSelection, commit, getMedia, getProject, useEditor } from '../state/store';
import { Button, IconButton, Panel, stored, Switch, Tabs } from '../ui';
import { Elsewhere, Header } from './Header';
import { factsOf, type Facts } from './model/facts';
import { ScopeContext, type Scope } from './model/shared';
import { Note } from './parts/rows';
import { MarkerPanel } from './project/Marker';
import { ProjectPanel } from './project/Project';
import { tabsFor, type TabId } from './sections';
import { TransitionPanel } from './sections/Transition';
import css from './Inspector.module.css';

export function Inspector() {
  const transition = useEditor((s) => s.selection.transition), marker = useEditor((s) => s.selection.marker), items = useSelectedItems();
  if (items.length) return <Items items={items} />;
  if (transition) return <Simple title="Transition" detail={betweenClips(transition)}><TransitionPanel key={transition} clipId={transition} /></Simple>;
  if (marker) return <Simple title="Marker"><MarkerPanel key={marker} id={marker} /></Simple>;
  return (
    <Panel title="Project" actions={<IconButton icon={Settings2} size="s" label="All project settings" onClick={() => runCommand('project-settings')} />}>
      <div className={css.sections}><ProjectPanel /></div>
    </Panel>
  );
}

const Simple = ({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) => (
  <Panel title={title} actions={<Button size="s" variant="quiet" onClick={clearSelection}>Done</Button>}>
    {detail && <p className={css.detail}>{detail}</p>}
    <div className={css.sections}>{children}</div>
  </Panel>
);

function betweenClips(id: string): string {
  const p = getProject(), to = p?.clips.find((c) => c.id === id), from = p && to && p.clips.find((c) => c.id !== id && Math.abs(itemEnd(c) - to.start) < 0.5 / p.fps);
  return to ? (from ? `From ${itemName(from, getMedia)} to ${itemName(to, getMedia)}` : `Into ${itemName(to, getMedia)}, from black`) : '';
}

// ---------------------------------------------------------------- items

/** The tab that was open last, for each kind of thing. */
const lastTabs = stored<Record<string, TabId>>('inspector.tabs', {});
const allCaptions = stored('inspector.all-captions', true);

/** Stays the same object while the facts are the same, so values that change do not build the sections again. */
function useFacts(items: readonly Placed[], media: Record<string, MediaItem>): Facts[] {
  const now = items.map((x) => factsOf(x, media)), [kept, keep] = useState(now), same = JSON.stringify(kept) === JSON.stringify(now);
  useEffect(() => { if (!same) keep(now); });
  return same ? kept : now;
}

function Items({ items }: { items: Placed[] }) {
  const ids = useEditor((s) => s.selection.ids), media = useEditor((s) => s.media), facts = useFacts(items, media);
  const tabs = useMemo(() => tabsFor(facts), [facts]), kind = [...new Set(facts.map((f) => f.family))].join('+'), memory = lastTabs.use();
  const open = tabs.find((t) => t.id === memory[kind])?.id ?? tabs[0]?.id;
  const captions = facts.every((f) => f.caption), together = allCaptions.use();
  const everyCaption = useEditor((s) => (captions && s.project ? captionsOf(s.project).map((c) => c.id).join() : ''));
  const scope = useMemo<Scope>(() => ({ ids, style: captions && together ? everyCaption.split(',') : ids }), [ids, captions, together, everyCaption]);
  const count = everyCaption ? everyCaption.split(',').length : 0;
  return (
    <ScopeContext value={scope}>
      <section className={css.panel} aria-label="Selected">
        <Header items={items} facts={facts} media={media} />
        <Elsewhere items={items} />
        <Problems items={items} media={media} />
        {captions && count > 1 && (
          <label className={css.together}>
            <span>{together ? `Look of all ${count} captions together` : 'Look of this caption alone'}</span>
            <Switch label="Change the look of all captions together" checked={together} onChange={(on) => allCaptions.set(on)} />
          </label>
        )}
        {open && (
          <Tabs<TabId>
            wide label="Settings" value={open} onChange={(id) => lastTabs.set((all) => ({ ...all, [kind]: id }))}
            items={tabs.map((t) => ({
              value: t.id, label: t.label,
              content: (
                <div key={`${ids.join()}/${t.id}`} className={css.sections}>
                  {t.note && <Note>{t.note}</Note>}
                  {t.sections.map((s) => <div key={s.id} data-section={s.id}>{s.only ? <Among ids={s.only.map((i) => items[i].id)}>{s.view}</Among> : s.view}</div>)}
                </div>
              ),
            }))}
          />
        )}
      </section>
    </ScopeContext>
  );
}

/** For a section that only fits some of what is selected. */
function Among({ ids, children }: { ids: string[]; children: ReactNode }) {
  const key = ids.join(), scope = useMemo<Scope>(() => { const own = key.split(','); return { ids: own, style: own }; }, [key]);
  return <ScopeContext value={scope}>{children}</ScopeContext>;
}

/** What keeps the settings from working. */
function Problems({ items, media }: { items: readonly Placed[]; media: Record<string, MediaItem> }) {
  const loaded = useEditor((s) => s.mediaLoaded), locked = useEditor((s) => [...new Set(items.map((x) => x.track))].filter((t) => s.project && isTrackLocked(s.project, t)).join());
  const missing = loaded && items.some((x) => { const id = (x.item as { mediaId?: string }).mediaId; return id && !media[id]; });
  if (!locked && !missing) return null;
  return (
    <div className={css.problem} role="status">
      {missing && <p>The file is missing. Drag another one from your media onto the clip to replace it.</p>}
      {locked && <><p>This track is locked.</p><Button size="s" onClick={() => { commit('Unlock track', (p) => locked.split(',').reduce((q, t) => setTrack(q, t, { locked: undefined }), p)); }}>Unlock</Button></>}
    </div>
  );
}
