// What is selected: its name, a line of facts, and what can be done with it as a whole.
import { AudioLines, Blend, Captions, Ellipsis, EyeOff, Eye, Film, Image, Layers, Layers2, LocateFixed, ScanEye, Shapes, Smile, Type, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { frameToTime } from '@shared/timing';
import type { AnyItem, Clip, MediaItem } from '@shared/types';
import { seekTo } from '../edit/actions';
import { commandTitle, getCommand, useCommand } from '../edit/commands';
import { itemDuration, itemName, setProps, type Placed } from '../edit/ops';
import { player } from '../engine/player';
import { usePlayer } from '../state/hooks';
import { commit, getMedia, useEditor } from '../state/store';
import { Button, IconButton, Menu, TextField, type MenuEntry } from '../ui';
import { countNames, nameOf, type Facts, type Family } from './model/facts';
import css from './Inspector.module.css';

const ICONS: Record<Family, LucideIcon> = { clip: Film, media: Layers2, shape: Shapes, area: ScanEye, layer: Blend, title: Type, audio: AudioLines };
const iconOf = (f: Facts): LucideIcon => (f.caption ? Captions : f.sticker ? Smile : f.family === 'clip' && f.photo ? Image : ICONS[f.family]);

const seconds = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${s.toFixed(1)} s`);
/** "Clip, 1920 × 1080, 30 fps, 12.4 s" */
function describe(f: Facts, item: AnyItem, m: MediaItem | undefined): string {
  const what = f.family === 'clip' && f.photo ? 'Picture' : nameOf(f)[0];
  return [what, m?.width && m.height && `${m.width} × ${m.height}`, m?.fps && !f.photo && `${Math.round(m.fps * 100) / 100} fps`, seconds(itemDuration(item))].filter(Boolean).join(', ');
}

const entry = (id: string): MenuEntry => { const c = getCommand(id); return c && { label: commandTitle(c), icon: c.icon, shortcut: c.keys, disabled: !c.enabled(), onSelect: c.run }; };

export function Header({ items, facts, media }: { items: readonly Placed[]; facts: readonly Facts[]; media: Record<string, MediaItem> }) {
  const [x] = items, one = items.length === 1, toggle = useCommand('toggle'), off = items.every((i) => i.item.disabled), upper = one && (x.kind === 'overlay' || x.kind === 'title');
  const Icon = one ? iconOf(facts[0]) : Layers, m = one ? media[(x.item as Clip).mediaId ?? ''] : undefined, own = itemName({ ...x.item, name: undefined } as AnyItem, getMedia);
  const total = Math.max(...items.map((i) => i.end)) - Math.min(...items.map((i) => i.start));
  return (
    <header className={css.header}>
      <Icon size={16} className={css.icon} aria-hidden />
      <div className={css.titles}>
        {one ? (
          <TextField
            label="Name" className={css.name} value={x.item.name ?? own} selectOnFocus maxLength={200} spellCheck={false}
            onCommit={(name) => { const next = name.trim(); commit('Rename', (p) => setProps(p, [x.id], { name: next && next !== own ? next : undefined })); }}
          />
        ) : <p className={css.count}>{countNames(facts)}</p>}
        <p className={css.facts} title={one ? describe(facts[0], x.item, m) : 'A dash stands for different values'}>{one ? describe(facts[0], x.item, m) : `Over ${seconds(total)}`}</p>
      </div>
      <IconButton icon={off ? EyeOff : Eye} size="s" label={toggle.title} shortcut={toggle.keys} pressed={off} onClick={toggle.run} />
      <Menu
        align="end" trigger={<IconButton icon={Ellipsis} size="s" label="More" />}
        items={[entry('copy'), entry('paste-attributes'), entry('duplicate'), 'separator', ...(upper ? [entry('bring-front'), entry('bring-forward'), entry('send-backward'), entry('send-back'), 'separator' as const] : []), entry('link'), entry('unlink'), 'separator', entry('delete')]}
      />
    </header>
  );
}

/** Where the playhead goes to look at an item: behind its entrance, or the transition before it. */
function goodPlace({ item, start, end }: Placed): number {
  const it = item as Clip, arrived = Math.max(it.animIn?.duration ?? 0, it.fadeIn ?? 0, it.transition?.duration ?? 0);
  return Math.min(start + arrived, (start + end) / 2);
}

/** Changes of things that are somewhere else in the video cannot be seen, so the way there is one click. */
export function Elsewhere({ items }: { items: readonly Placed[] }) {
  // While it plays, everything comes and goes; the line waits until the playhead rests.
  const [away, setAway] = useState(false), playing = usePlayer((s) => s.playing), fps = useEditor((s) => s.project?.fps ?? 30);
  const now = usePlayer((s) => { const t = frameToTime(s.frame, fps); return !items.some((x) => t > x.start - 0.5 / fps && t < x.end - 0.5 / fps); });
  useLayoutEffect(() => { if (!playing) setAway(now); }, [now, playing]);
  if (!away) return null;
  return (
    <div className={css.elsewhere}>
      <span>Not at the playhead</span>
      <Button size="s" variant="quiet" icon={LocateFixed} onClick={() => { player.pause(); seekTo(goodPlace(items[0])); }}>Go there</Button>
    </div>
  );
}
