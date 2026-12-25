// Canvas colours, read from the design tokens so the timeline follows the rest of the app.

export interface Theme {
  bg0: string; bg1: string; bg2: string; bg3: string; bg4: string; line: string; line2: string;
  text1: string; text2: string; text3: string;
  accent: string; select: string; ok: string; warn: string; danger: string;
  video: string; overlay: string; audio: string; title: string; caption: string; shape: string;
  font: string; fontSemi: string; mono: string;
}

export function readTheme(el: Element): Theme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    bg0: v('--bg-0', '#0c0d10'), bg1: v('--bg-1', '#131519'), bg2: v('--bg-2', '#1a1d23'), bg3: v('--bg-3', '#232730'),
    bg4: v('--bg-4', '#2d323d'), line: v('--line', '#272b34'), line2: v('--line-2', '#383e4a'),
    text1: v('--text-1', '#eef0f4'), text2: v('--text-2', '#a7adba'), text3: v('--text-3', '#6c7382'),
    accent: v('--accent', '#ff6a4d'), select: v('--select', '#ffc53d'), ok: v('--ok', '#3ecf8e'), warn: v('--warn', '#f5a623'),
    danger: v('--danger', '#ff4d5e'),
    video: v('--clip-video', '#2f6f8f'), overlay: v('--clip-overlay', '#5a5fb8'), audio: v('--clip-audio', '#1f7a5a'),
    title: v('--clip-title', '#a04f8d'), caption: v('--clip-caption', '#8a6a24'), shape: v('--clip-shape', '#6b6f7d'),
    font: v('--font', 'system-ui, sans-serif'), fontSemi: v('--font-semi', 'system-ui, sans-serif'),
    mono: v('--mono', 'ui-monospace, monospace'),
  };
}
