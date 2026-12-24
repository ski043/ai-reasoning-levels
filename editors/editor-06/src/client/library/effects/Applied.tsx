import { Eye, EyeOff, X } from 'lucide-react';
import { EFFECTS } from '@shared/render';
import type { Clip, Effect, Project } from '@shared/types';
import * as ops from '../../edit/ops';
import { useProject } from '../../state/hooks';
import { begin, cancel, commit, end, update } from '../../state/store';
import { IconButton, SliderField } from '../../ui';
import { applyLook } from '../add';
import { findLook } from '../catalogue/looks';
import css from './Applied.module.css';

type Styled = Pick<Clip, 'effects' | 'look' | 'lut'>;

const styled = (p: Project | null, id: string | undefined) => (p && id ? (ops.findItem(p, id)?.item as Styled | undefined) : undefined);

/** Strength of the look on the pictures that a click would change. */
export function AppliedLook({ ids }: { ids: string[] }) {
  const p = useProject(), item = styled(p, ids[0]), look = item?.look ?? item?.lut;
  if (!look) return null;
  const name = findLook(item?.look ? look.id : `lut:${look.id}`, p)?.name ?? 'Look', key = item?.look ? 'look' : 'lut';
  return (
    <div className={css.row}>
      <SliderField
        label={name} min={0} max={1} step={0.01} scale={100} unit="%" value={look.amount} defaultValue={1}
        onStart={() => begin(`Change strength of ${name}`)}
        onChange={(amount) => update((now) => ops.setProps(now, ids, (x) => { const own = (x as Styled)[key]; return own ? { [key]: { ...own, amount } } : {}; }))}
        onEnd={end} onCancel={cancel}
      />
      <IconButton icon={X} size="s" label={`Remove ${name}`} onClick={() => applyLook('none')} />
    </div>
  );
}

/** Changes the effect of the same kind on each of the items; every item has its own copy. */
const onEach = (p: Project, ids: string[], effect: Effect, nth: number, change: (p: Project, id: string, own: Effect) => Project) =>
  ids.reduce((q, id) => { const own = styled(q, id)?.effects?.filter((e) => e.type === effect.type)[nth]; return own ? change(q, id, own) : q; }, p);

/** The effects on the pictures that a click would change, with their main setting. All settings are in the inspector. */
export function AppliedEffects({ ids }: { ids: string[] }) {
  const list = styled(useProject(), ids[0])?.effects ?? [];
  return list.map((e, i) => <AppliedEffect key={e.id} ids={ids} effect={e} nth={list.slice(0, i).filter((x) => x.type === e.type).length} />);
}

function AppliedEffect({ ids, effect, nth }: { ids: string[]; effect: Effect; nth: number }) {
  const info = EFFECTS.find((f) => f.id === effect.type), main = info?.params.find((x) => x.type === 'number'), name = info?.name ?? effect.type;
  const on = effect.enabled !== false, value = Number((main && effect.params?.[main.key]) ?? main?.default ?? 0);
  const set = (label: string, patch: Pick<Effect, 'enabled' | 'params'>) => commit(label, (p) => onEach(p, ids, effect, nth, (q, id, own) => ops.updateEffect(q, [id], own.id, patch)));
  return (
    <div className={css.row}>
      {main ? (
        <SliderField
          label={name} disabled={!on} min={main.min ?? 0} max={main.max ?? 100} step={main.step ?? 1} unit={main.unit} value={value} defaultValue={Number(main.default)}
          onStart={() => begin(`Change ${name}`)}
          onChange={(v) => update((p) => onEach(p, ids, effect, nth, (q, id, own) => ops.updateEffect(q, [id], own.id, { params: { [main.key]: v } })))}
          onEnd={end} onCancel={cancel}
        />
      ) : <span className={css.name}>{name}</span>}
      <IconButton icon={on ? Eye : EyeOff} size="s" label={on ? `Turn off ${name}` : `Turn on ${name}`} pressed={!on} onClick={() => set(on ? `Turn off ${name}` : `Turn on ${name}`, { enabled: !on })} />
      <IconButton icon={X} size="s" label={`Remove ${name}`} onClick={() => commit(`Remove ${name}`, (p) => onEach(p, ids, effect, nth, (q, id, own) => ops.removeEffect(q, [id], own.id)))} />
    </div>
  );
}
