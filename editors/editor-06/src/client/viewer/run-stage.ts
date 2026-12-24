// Keeps the picture and the handles over it in place, sharp and up to date, without going through React.
import { onFont } from '../engine/fonts';
import { player } from '../engine/player';
import { useEditor } from '../state/store';
import { watchCrop } from './crop';
import { guides } from './guides';
import { live, painted, setPainter } from './live';
import { paintStage } from './paint';
import { watchPick } from './pick';
import { setPicture } from './picture';
import { listenToStage } from './pointer';
import { forgetSeen } from './seen';
import { setSurface } from './surface';
import { placeField } from './text';
import { pictureRect, setViewer, useViewer, viewer } from './view';

interface StageParts { surface: HTMLElement; picture: HTMLCanvasElement; over: HTMLCanvasElement; readout: HTMLElement }

/** Enlarged this much, single pixels are what people want to see. */
const PIXELS = 2;

export function runStage({ surface, picture, over, readout }: StageParts): () => void {
  const c = over.getContext('2d')!;
  let raf = 0, quiet = false;

  const measure = () => setViewer({ area: { w: surface.clientWidth, h: surface.clientHeight }, dpr: window.devicePixelRatio || 1 });
  const layOut = () => {
    const { area, dpr, zoom } = viewer(), r = pictureRect();
    Object.assign(picture.style, { transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.w}px`, height: `${r.h}px`, imageRendering: zoom !== 'fit' && zoom >= PIXELS ? 'pixelated' : '' });
    const w = Math.round(area.w * dpr), h = Math.round(area.h * dpr);
    if (over.width !== w || over.height !== h) { over.width = w; over.height = h; over.style.width = `${w / dpr}px`; over.style.height = `${h / dpr}px`; }
  };
  const tell = () => {
    const { area } = viewer(), says = live.readout;
    readout.hidden = !says;
    if (!says) return;
    if (readout.textContent !== says.text) readout.textContent = says.text;
    const w = readout.offsetWidth, h = readout.offsetHeight, x = says.at.x + 16 + w > area.w - 4 ? says.at.x - 12 - w : says.at.x + 16, y = says.at.y + 20 + h > area.h - 4 ? says.at.y - 12 - h : says.at.y + 20;
    readout.style.transform = `translate(${Math.round(Math.max(4, x))}px, ${Math.round(Math.max(4, y))}px)`;
  };
  const paint = () => {
    raf = 0;
    layOut();
    const { dpr, mode } = viewer();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, over.width, over.height);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintStage(c);
    surface.toggleAttribute('data-dropping', !!live.drop);
    tell();
    if (mode.type === 'text') placeField();
    quiet = player.state.playing;
    painted();
  };
  const soon = () => { raf ||= requestAnimationFrame(paint); };
  setPainter(soon);

  // The picture has to have its size before the player looks at it.
  measure();
  paint();
  setSurface(surface);
  setPicture(picture);
  const detach = player.attach(picture), deaf = listenToStage(surface);

  const size = new ResizeObserver(measure);
  size.observe(surface);
  // Moving the window to another screen, or zooming the page.
  let screen: MediaQueryList | null = null;
  const watchScreen = () => { screen?.removeEventListener('change', watchScreen); measure(); screen = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`); screen.addEventListener('change', watchScreen); };
  watchScreen();

  const off = [
    onFont(() => { forgetSeen(); soon(); }),
    useEditor.subscribe(() => { watchCrop(); watchPick(); soon(); }),
    // While playing there is nothing over the picture that follows it.
    player.subscribe((s) => { if (!s.playing || !quiet) soon(); if (!s.playing) watchCrop(); }),
    useViewer.subscribe(soon),
    guides.subscribe(soon),
  ];
  return () => {
    off.forEach((stop) => stop());
    screen?.removeEventListener('change', watchScreen);
    size.disconnect();
    deaf();
    detach();
    setPicture(null);
    setSurface(null);
    setPainter(null);
    cancelAnimationFrame(raf);
  };
}
