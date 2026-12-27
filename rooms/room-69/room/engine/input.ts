/** Mouse, touch and keyboard. The room is grabbed and turned; nothing here locks or hides the pointer. */
import type { Engine } from "./engine";

const STILL = 6; // pixels a click may move
const QUICK = 450; // milliseconds a click may take

export function listen(engine: Engine): () => void {
  const { canvas } = engine;
  const fingers = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0, time: 0 };
  let dragging = false, spread = 0;
  const off = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, name: K, act: (event: HTMLElementEventMap[K]) => void, options = {}) =>
    target.addEventListener(name, act as EventListener, { signal: off.signal, ...options });

  const spot = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height] as const;
  };
  const apart = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  on(canvas, "pointerdown", (event) => {
    if (event.button > 0) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    start = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    dragging = fingers.size > 1;
    if (fingers.size === 2) spread = apart();
    engine.grab(true);
  });
  on(canvas, "pointermove", (event) => {
    engine.point(...spot(event), event.pointerType !== "touch");
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    const dx = event.clientX - finger.x, dy = event.clientY - finger.y;
    if (!dragging && Math.hypot(event.clientX - start.x, event.clientY - start.y) < STILL) return;
    finger.x = event.clientX;
    finger.y = event.clientY;
    if (fingers.size === 2) {
      const now = apart();
      engine.zoom((now - spread) / 260);
      spread = now;
    } else {
      dragging = true;
      engine.turn(dx, dy);
    }
  });
  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    engine.grab(false);
    const clicked = event.type === "pointerup" && !dragging && event.timeStamp - start.time < QUICK;
    if (!fingers.size) dragging = false;
    if (clicked) engine.click(...spot(event));
  };
  on(canvas, "pointerup", lift);
  on(canvas, "pointercancel", lift);
  on(canvas, "pointerleave", () => engine.point(0, 0, false));
  on(canvas, "wheel", (event) => {
    event.preventDefault();
    engine.zoom(-event.deltaY * (event.deltaMode ? 0.03 : 0.0011));
  }, { passive: false });
  on(canvas, "contextmenu", (event) => event.preventDefault());

  // browsers allow sound only after somebody has touched the page
  for (const gesture of ["pointerdown", "keydown"] as const) on(window, gesture, () => engine.sound.wake(), { capture: true });

  on(window, "keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (engine.shown.desk || target.closest?.("input, dialog")) return; // the register has the keyboard to itself
    if (event.repeat ? event.key.startsWith("Arrow") : engine.press(event.key.toLowerCase(), target === canvas || target === document.body)) event.preventDefault();
  });
  on(window, "keyup", (event) => engine.release(event.key.toLowerCase()));
  on(window, "blur", () => engine.release());

  return () => off.abort();
}
