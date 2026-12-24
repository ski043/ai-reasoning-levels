import { createRoot } from 'react-dom/client';
import { faceName, setFonts, type FontFamily } from '../../shared/text.ts';
import { App } from './ui/App.tsx';
import { boot } from './store.ts';
import './styles.css';

const fonts: FontFamily[] = await fetch('/fonts/fonts.json').then((r) => r.json()); setFonts(fonts);
const css = document.createElement('style');
css.textContent = fonts.flatMap((f) => f.faces.map((x) => `@font-face{font-family:"${faceName(f.id, x)}";src:url(/fonts/${x.file}) format("truetype");font-display:block}`)).join('\n')
  + ['400', '500', '600', '700'].map((w) => `@font-face{font-family:"Hanken Grotesk";font-weight:${w};src:url(/fonts/hanken-grotesk-${w}.ttf) format("truetype")}`).join('')
  + ['400', '600'].map((w) => `@font-face{font-family:"JetBrains Mono";font-weight:${w};src:url(/fonts/jetbrains-mono-${w}.ttf) format("truetype")}`).join('');
document.head.append(css);
createRoot(document.getElementById('root')!).render(<App />); boot();
