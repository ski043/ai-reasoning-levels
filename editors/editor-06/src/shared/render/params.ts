// Settings of effects and transitions, described for the inspector.
export interface ParamDef {
  key: string; label: string; type: 'number' | 'color' | 'choice';
  min?: number; max?: number; step?: number; default: number | string; unit?: string;
  choices?: { value: string; label: string }[];
}
export type Params = Record<string, number | string> | undefined;

export const amount = (value: number, label = 'Amount', key = 'amount'): ParamDef => ({ key, label, type: 'number', min: 0, max: 100, step: 1, default: value, unit: '%' });
export const number = (key: string, label: string, value: number, min: number, max: number, step = 1, unit?: string): ParamDef => ({ key, label, type: 'number', min, max, step, default: value, unit });
export const color = (key: string, label: string, value: string): ParamDef => ({ key, label, type: 'color', default: value });
export const choice = (key: string, label: string, value: string, choices: [string, string][]): ParamDef => ({ key, label, type: 'choice', default: value, choices: choices.map(([v, l]) => ({ value: v, label: l })) });

/** Reads settings, with the default for anything missing or out of range. */
export class Settings {
  #defs: ParamDef[];
  #params: Params;
  constructor(defs: ParamDef[] | undefined, params: Params) { this.#defs = defs ?? []; this.#params = params; }
  num(key: string): number {
    const d = this.#defs.find((p) => p.key === key), v = this.#params?.[key];
    const x = typeof v === 'number' && Number.isFinite(v) ? v : Number(d?.default ?? 0);
    return Math.min(d?.max ?? Infinity, Math.max(d?.min ?? -Infinity, x));
  }
  /** A percentage as 0..1. */
  part(key = 'amount'): number { return this.num(key) / 100; }
  str(key: string): string {
    const d = this.#defs.find((p) => p.key === key), v = this.#params?.[key];
    if (typeof v !== 'string') return String(d?.default ?? '');
    return d?.type === 'choice' && !d.choices?.some((c) => c.value === v) ? String(d.default) : v;
  }
}
