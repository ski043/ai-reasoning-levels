// How large the preview picture may be: the size the canvas is displayed at. The engine
// sets the canvas' width and height attributes, so it must measure something that does
// not itself depend on them.

export class Surface {
  readonly canvas: HTMLCanvasElement;
  private box: Element | null = null;
  private observer: ResizeObserver | null = null;
  private density: MediaQueryList | null = null;
  private changed: () => void;

  constructor(canvas: HTMLCanvasElement, changed: () => void) {
    this.canvas = canvas;
    this.changed = changed;
    this.watchDensity();
  }

  /** display size in device pixels, or null while the canvas is not laid out */
  size(): { width: number; height: number } | null {
    const c = this.canvas;
    if (!c.isConnected || (!c.clientWidth && !c.clientHeight && !this.box)) return null;
    this.box ??= this.findBox();
    const style = getComputedStyle(this.box);
    const width = this.box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = this.box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (!(width > 0 && height > 0)) return null;
    const dpr = window.devicePixelRatio || 1;
    return { width: width * dpr, height: height * dpr };
  }

  /** the canvas itself, or the first ancestor whose size the canvas' attributes do not change */
  private findBox(): Element {
    const c = this.canvas;
    const chain: Element[] = [c];
    while (chain.length < 4 && chain.at(-1)!.parentElement) chain.push(chain.at(-1)!.parentElement!);
    const measure = () => chain.map((e) => `${e.clientWidth}x${e.clientHeight}`);
    const width = c.width, height = c.height;
    c.width = 3;
    c.height = 7;
    const small = measure();
    c.width = 4000;
    c.height = 2000;
    const large = measure();
    c.width = width;
    c.height = height;
    const at = small.findIndex((s, i) => s === large[i]);
    const box = chain[at < 0 ? chain.length - 1 : at];
    this.observer?.disconnect();
    this.observer = new ResizeObserver(() => this.changed());
    this.observer.observe(box);
    if (box !== c) this.observer.observe(c);
    return box;
  }

  private watchDensity() {
    if (typeof matchMedia === 'undefined') return;
    this.density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.density.addEventListener('change', this.densityChanged, { once: true });
  }

  private densityChanged = () => {
    this.watchDensity();
    this.changed();
  };

  dispose() {
    this.observer?.disconnect();
    this.density?.removeEventListener('change', this.densityChanged);
  }
}
