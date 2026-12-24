// Numbers as people type and read them.

export const clamp = (v: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, v));

/** Removes float noise such as 0.30000000000000004. */
export const tidy = (v: number) => Number(v.toPrecision(12));

/** Nearest multiple of `step`, counted from `base`. */
export const roundTo = (v: number, step: number, base = 0) => (step > 0 ? tidy(base + Math.round((v - base) / step) * step) : v);

/** Decimals needed to show multiples of `step`: 1 → 0, 0.05 → 2. */
export function decimalsOf(step: number): number {
  const text = String(tidy(step));
  const exp = text.indexOf('e-');
  if (exp >= 0) return Number(text.slice(exp + 2));
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** "-0" never appears and `signed` puts a plus in front of positive values. */
export function formatNumber(v: number, decimals = 0, signed = false): string {
  const text = v.toFixed(decimals);
  const clean = Number(text) === 0 ? (0).toFixed(decimals) : text;
  return signed && Number(clean) > 0 ? `+${clean}` : clean;
}

/** A single comma counts as a decimal comma, so "1,5" and "1.5" are the same. */
function plainDecimals(text: string): string {
  if (!text.includes(',')) return text;
  return text.includes('.') ? text.replace(/,/g, '') : text.replace(/,/g, '.');
}

/**
 * Evaluates what someone types into a number field: "12", "100/3", "(16+4)*2", "1,5".
 * A leading operator works on the current value: "+10", "*2", "/2", "-=5". "-5" is just minus five.
 * Returns null when the text makes no sense.
 */
export function evalMath(input: string, current = 0): number | null {
  let text = plainDecimals(input.trim().replace(/[×]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\s+/g, ''));
  if (!text) return null;
  const relative = /^(?:([-+*/])=|([+*/]))/.exec(text);
  if (relative) text = `(${tidy(current).toFixed(12)})${relative[1] ?? relative[2]}(${text.slice(relative[0].length)})`;

  const tokens = text.match(/\d+\.?\d*|\.\d+|[-+*/()]/g);
  if (!tokens || tokens.join('') !== text) return null;
  let at = 0;

  const sum = (): number => {
    let v = product();
    while (tokens[at] === '+' || tokens[at] === '-') v = tokens[at++] === '+' ? v + product() : v - product();
    return v;
  };
  const product = (): number => {
    let v = factor();
    while (tokens[at] === '*' || tokens[at] === '/') v = tokens[at++] === '*' ? v * factor() : v / factor();
    return v;
  };
  const factor = (): number => {
    const t = tokens[at++];
    if (t === '-') return -factor();
    if (t === '+') return factor();
    if (t === '(') {
      const v = sum();
      return tokens[at++] === ')' ? v : NaN;
    }
    return t === undefined ? NaN : Number(t);
  };

  const v = sum();
  return at === tokens.length && Number.isFinite(v) ? tidy(v) : null;
}
