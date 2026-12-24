import { coefficients, flatEQ, presets, responseDb, type Equalizer } from '../shared/equalizer'
import { clamp, type Clip } from '../shared/model'
import { patch } from './actions'
import { Field, Section, Select, Slider, Toggle } from './ui'

const bands = [
  ['low', 'Bass'],
  ['mid', 'Presence'],
  ['high', 'Treble'],
] as const
const cutoffs = [
  ['lowCut', 'Low cut', [0, 40, 50, 65, 80, 100, 120, 150, 200, 250, 350, 500, 800]],
  ['highCut', 'High cut', [0, 2000, 3200, 5000, 6500, 8000, 9000, 12000, 15000, 18000]],
  ['hum', 'De-hum', [0, 50, 60]],
] as const
function Response({ eq }: { eq: Equalizer }) {
  const filters = coefficients({ ...eq, bypass: false })
  const x = (hz: number) => Math.log10(hz / 20) * 80
  const grid = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
  const frequencies = Array.from({ length: 321 }, (_, i) => 20 * 10 ** ((3 * i) / 320))
  if (eq.hum) frequencies.push(eq.hum, eq.hum * 2)
  const path = frequencies
    .sort((a, b) => a - b)
    .map(hz => x(hz).toFixed(2) + ',' + (38 - clamp(responseDb(filters, hz), -15, 15) * 2.4).toFixed(2))
    .join(' ')
  return (
    <svg
      className={'tone-chart' + (eq.bypass ? ' bypass' : '')}
      viewBox="0 0 240 94"
      role="img"
      aria-label="Equalizer frequency response"
    >
      <path d="M0 14H240 M0 38H240 M0 62H240" stroke="var(--border)" fill="none" strokeDasharray="2 3" />
      {grid.map(hz => (
        <path key={hz} d={'M' + x(hz) + ' 0v75'} stroke="var(--line)" />
      ))}
      <polygon points={'0,76 ' + path + ' 240,76'} fill="currentColor" opacity=".09" />
      <polyline stroke="currentColor" strokeWidth="1.6" points={path} fill="none" strokeLinejoin="round" />
      {[50, 200, 1000, 5000, 10000].map(hz => (
        <text x={x(hz)} key={hz} y="88" textAnchor="middle" fill="var(--muted)">
          {hz >= 1000 ? hz / 1000 + 'k' : hz}
        </text>
      ))}
    </svg>
  )
}
export function TonePanel({ c }: { c: Clip }) {
  const eq = c.equalizer ?? flatEQ
  const preset =
    Object.entries(presets).find(([, v]) =>
      (Object.keys(v) as (keyof Equalizer)[]).every(k => v[k] === eq[k]),
    )?.[0] ?? 'Custom'
  const update = (values: Partial<Equalizer>, group = false) =>
    patch(c.id, { equalizer: { ...eq, bypass: false, ...values } }, 'Adjust equalizer', group)
  return (
    <Section
      title="Equalizer"
      collapsed={!c.equalizer}
      actions={
        c.equalizer ? (
          <Toggle label="Enable equalizer" value={!eq.bypass} onChange={v => update({ bypass: !v })} />
        ) : undefined
      }
      reset={() => patch(c.id, { equalizer: undefined }, 'Reset equalizer', false)}
    >
      <Field label="Preset">
        <Select
          aria-label="Equalizer preset"
          value={preset}
          onChange={e => update(presets[e.target.value])}
        >
          {preset === 'Custom' && <option value="Custom">Custom</option>}
          {Object.keys(presets).map(name => (
            <option key={name}>{name}</option>
          ))}
        </Select>
      </Field>
      <Response eq={eq} />
      {bands.map(([key, name]) => (
        <Slider
          key={key}
          label={name}
          min={-12}
          max={12}
          value={eq[key]}
          scale={1}
          step={0.5}
          digits={1}
          reset={0}
          suffix="dB"
          onChange={v => update({ [key]: v }, true)}
        />
      ))}
      {cutoffs.map(([key, name, choices]) => (
        <Field key={key} label={name}>
          <Select
            aria-label={name}
            value={eq[key]}
            onChange={e => update({ [key]: Number(e.target.value) })}
          >
            {[...new Set<number>([...choices, eq[key]])]
              .sort((a, b) => a - b)
              .map(v => (
                <option key={v} value={v}>
                  {v ? v.toLocaleString() + ' Hz' : 'Off'}
                </option>
              ))}
          </Select>
        </Field>
      ))}
      {eq.hum !== 0 && (
        <p className="hint">
          Removes {eq.hum} Hz hum and its {eq.hum * 2} Hz harmonic.
        </p>
      )}
    </Section>
  )
}
