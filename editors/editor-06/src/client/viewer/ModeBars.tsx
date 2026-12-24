// The row below the picture while it is being cut, or while a colour is picked from it.
import { Pipette } from 'lucide-react';
import { Button, Select } from '../ui';
import { applyCrop, leaveCrop, resetCrop, setCropRatio } from './crop';
import { endPick } from './pick';
import { useViewer, type CropState } from './view';
import css from './Bars.module.css';

const FREE = 'free', ORIGINAL = 'original';
const RATIOS: Record<string, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '4:3': 4 / 3, '21:9': 21 / 9 };
const same = (a: number, b: number) => Math.abs(a / b - 1) < 1e-3;

export function CropBar({ mode }: { mode: CropState }) {
  const { full, area, ratio } = mode, own = full.w / full.h;
  const value = ratio === null ? FREE : same(ratio, own) ? ORIGINAL : Object.keys(RATIOS).find((k) => same(RATIOS[k], ratio)) ?? FREE;
  const whole = area.x0 === 0 && area.y0 === 0 && area.x1 === 1 && area.y1 === 1;
  return (
    <div className={css.mode} role="group" aria-label="Crop">
      <span className={css.ratio}>
        <Select
          label="Shape of the crop" value={value}
          options={[{ value: FREE, label: 'Free' }, { value: ORIGINAL, label: 'As filmed' }, ...Object.keys(RATIOS).map((k) => ({ value: k, label: k }))]}
          onChange={(v) => setCropRatio(v === FREE ? null : v === ORIGINAL ? own : RATIOS[v])}
        />
      </span>
      <span className={css.share}>{Math.round((area.x1 - area.x0) * 100)} × {Math.round((area.y1 - area.y0) * 100)} %</span>
      <span className={css.space} />
      <Button variant="quiet" disabled={whole} onClick={resetCrop}>Whole picture</Button>
      <Button variant="secondary" onClick={leaveCrop}>Cancel</Button>
      <Button variant="primary" onClick={applyCrop}>Crop</Button>
    </div>
  );
}

export function PickBar() {
  const label = useViewer((s) => (s.mode.type === 'pick' ? s.mode.label : ''));
  return (
    <div className={css.mode} role="group" aria-label="Pick a colour">
      <Pipette size={16} aria-hidden />
      <span className={css.label} role="status">{label}</span>
      <span className={css.space} />
      <Button variant="secondary" onClick={() => endPick()}>Cancel</Button>
    </div>
  );
}
