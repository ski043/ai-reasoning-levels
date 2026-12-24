import { Grid3x3 } from 'lucide-react';
import { useState } from 'react';
import type { Project } from '@shared/types';
import { useCommand } from '../edit/commands';
import { useProject } from '../state/hooks';
import { IconButton, Popover, Row, Select, SwitchRow, TextField, type MenuEntry } from '../ui';
import { anyGuide, APPS, guides, isVertical, parseRatio, RATIOS, type AppId, type Guides } from './guides';
import css from './Transport.module.css';

/** Choosing lines that help to place things. */
export function GuidesButton() {
  const g = guides.use(), p = useProject(), c = useCommand('guides');
  if (!p) return null;
  return (
    <Popover title="Guides over the picture" heading side="top" align="end" width={272} trigger={<IconButton icon={Grid3x3} label="Guides" shortcut={c.keys} pressed={g.shown && anyGuide(g, p)} />}>
      <GuidesPanel g={g} p={p} />
    </Popover>
  );
}

const put = (patch: Partial<Guides>) => guides.set((now) => ({ ...now, ...patch, shown: true }));
const NONE = 'none', OWN = 'own', APP_IDS = Object.keys(APPS) as AppId[];

/** The same choices for a menu, where there is no room for the button. */
export function guideItems(p: Project): MenuEntry[] {
  const g = guides.get(), check = (label: string, now: boolean, patch: Partial<Guides>): MenuEntry => ({ kind: 'check', label, checked: g.shown && now, onSelect: () => put(patch) });
  return [
    check('Safe areas', g.safe, { safe: !(g.shown && g.safe) }), check('Thirds', g.thirds, { thirds: !(g.shown && g.thirds) }), check('Centre cross', g.centre, { centre: !(g.shown && g.centre) }),
    ...(isVertical(p) ? ['separator' as const, ...APP_IDS.map((app) => check(`Buttons of ${APPS[app].name}`, g.app === app, { app: g.shown && g.app === app ? 'none' : app }))] : []),
  ];
}

function GuidesPanel({ g, p }: { g: Guides; p: Project }) {
  const known = !g.ratio || (RATIOS as readonly string[]).includes(g.ratio), [own, setOwn] = useState(!known);
  const on = (value: boolean) => g.shown && value, others = RATIOS.filter((r) => Math.abs((parseRatio(r) ?? 0) / (p.width / p.height) - 1) > 0.005);
  return (
    <div className={css.guides}>
      <SwitchRow label="Safe areas" hint="Inner line: text is readable on every screen. Outer line: nothing important gets cut off." checked={on(g.safe)} onChange={(safe) => put({ safe })} />
      <SwitchRow label="Thirds" checked={on(g.thirds)} onChange={(thirds) => put({ thirds })} />
      <SwitchRow label="Centre cross" checked={on(g.centre)} onChange={(centre) => put({ centre })} />
      {isVertical(p) && (
        <Row label="App buttons" hint="Shades the parts that the app covers with its buttons and texts.">
          <Select<AppId | 'none'> width="100%" value={g.shown ? g.app : NONE} options={[{ value: NONE, label: 'Off' }, ...APP_IDS.map((value) => ({ value, label: APPS[value].name }))]} onChange={(app) => put({ app })} />
        </Row>
      )}
      <Row label="Other size" hint="Shows what is left when the video is cut to another size.">
        <Select
          width="100%" value={own ? OWN : (g.shown && g.ratio) || NONE}
          options={[{ value: NONE, label: 'Off' }, ...others.map((r) => ({ value: r as string, label: r })), { value: OWN, label: 'Your own' }]}
          onChange={(v) => { setOwn(v === OWN); if (v !== OWN) put({ ratio: v === NONE ? '' : v }); }}
        />
      </Row>
      {own && <Row label="Width : height"><TextField value={g.ratio} placeholder="3:2" onCommit={(text) => { if (!text.trim() || parseRatio(text)) put({ ratio: text.trim() }); }} /></Row>}
    </div>
  );
}
