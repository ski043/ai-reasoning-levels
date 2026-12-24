// Rows for the settings of effects and transitions, made from their descriptions in the catalogue.
import type { ParamDef } from '@shared/render';
import { ColorField, Row, Segmented, Select, SliderField, type Gesture } from '../../ui';
import { useProjectColors } from '../model/colors';

export type Params = Record<string, number | string>;

interface ParamRowsProps {
  defs: readonly ParamDef[];
  params: Params | undefined;
  /** Handlers for changing one setting. */
  bind(def: ParamDef): Required<Gesture<number | string>>;
}

export function ParamRows({ defs, params, bind }: ParamRowsProps) {
  return defs.map((d) => <ParamRow key={d.key} def={d} value={params?.[d.key] ?? d.default} on={bind(d)} />);
}

function ParamRow({ def: d, value, on }: { def: ParamDef; value: number | string; on: Required<Gesture<number | string>> }) {
  const swatches = useProjectColors(), changed = value !== d.default;
  const once = (v: number | string) => { on.onStart(); on.onChange(v); on.onEnd(); };
  if (d.type === 'color') return <Row label={d.label} changed={changed} onReset={() => once(d.default)}><ColorField value={String(value)} swatches={swatches} {...on} /></Row>;
  if (d.type === 'choice') {
    const options = (d.choices ?? []).map((c) => ({ value: c.value, label: c.label })), short = options.length <= 3 && options.every((o) => o.label.length <= 9);
    return (
      <Row label={d.label} changed={changed} onReset={() => once(d.default)}>
        {short ? <Segmented wide value={String(value)} options={options} onChange={once} /> : <Select width="100%" value={String(value)} options={options} onChange={once} />}
      </Row>
    );
  }
  const min = d.min ?? 0, max = d.max ?? 100;
  return <SliderField label={d.label} value={Number(value)} min={min} max={max} step={d.step ?? 1} origin={min < 0 ? 0 : min} defaultValue={Number(d.default)} unit={d.unit} {...on} />;
}
