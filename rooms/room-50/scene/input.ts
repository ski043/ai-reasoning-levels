import type { Engine } from "./engine";

const WALK = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft"]);

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Mouse, fingers and keys. Returns a function that lets go of everything. */
export function listen(e: Engine, canvas: HTMLCanvasElement, hint: (label: string | null, x: number, y: number) => void) {
  const stop = new AbortController();
  const on = { signal: stop.signal };
  let drag: { id: number; x: number; y: number; far: number; at: number } | null = null;
  let last: string | null = null;
  const pinch = new Map<number, [number, number]>();
  let spread = 0;

  const place = (v: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((v.clientX - r.left) / r.width) * 2 - 1, 1 - ((v.clientY - r.top) / r.height) * 2];
  };
  const show = (label: string | null, v: PointerEvent) => {
    canvas.style.cursor = label ? "pointer" : drag && drag.far > 5 ? "grabbing" : "grab";
    if (label || last) hint(label, v.clientX, v.clientY);
    last = label;
  };

  canvas.addEventListener("pointerdown", (v) => {
    if (v.button) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(v.pointerId);
    pinch.set(v.pointerId, [v.clientX, v.clientY]);
    drag = pinch.size === 1 ? { id: v.pointerId, x: v.clientX, y: v.clientY, far: 0, at: performance.now() } : null;
    spread = 0;
  }, on);

  canvas.addEventListener("pointermove", (v) => {
    const [x, y] = place(v);
    if (v.pointerType === "mouse") e.guest.mouse.set(x, y);
    if (pinch.has(v.pointerId)) pinch.set(v.pointerId, [v.clientX, v.clientY]);
    if (pinch.size === 2) {
      const [a, b] = [...pinch.values()];
      const wide = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (spread) e.guest.closer(Math.log(spread / wide));
      spread = wide;
      return;
    }
    if (drag && drag.id === v.pointerId) {
      const dx = v.clientX - drag.x;
      const dy = v.clientY - drag.y;
      drag.far += Math.hypot(dx, dy);
      drag.x = v.clientX;
      drag.y = v.clientY;
      if (drag.far > 5) {
        e.guest.look(dx, dy);
        e.touch.leave();
        show(null, v);
      }
      return;
    }
    show(e.touch.hover(x, y), v);
  }, on);

  const up = (v: PointerEvent) => {
    pinch.delete(v.pointerId);
    const d = drag;
    drag = null;
    if (v.type === "pointerup" && d?.id === v.pointerId && d.far <= 5 && performance.now() - d.at < 700) {
      e.touch.press(...place(v));
      // the guest may be on their way somewhere else now, so the label waits for the next move of the mouse
      e.touch.leave();
      show(null, v);
    } else if (v.pointerType === "mouse") show(e.touch.hover(...place(v)), v);
    else hint(null, 0, 0);
  };
  canvas.addEventListener("pointerup", up, on);
  canvas.addEventListener("pointercancel", up, on);
  canvas.addEventListener("pointerleave", () => {
    e.touch.leave();
    hint((last = null), 0, 0);
  }, on);
  canvas.addEventListener("wheel", (v) => {
    v.preventDefault();
    e.guest.closer(Math.max(-1, Math.min(1, v.deltaY * (v.deltaMode ? 20 : 1) * 0.0022)));
  }, { passive: false, signal: stop.signal });
  canvas.addEventListener("contextmenu", (v) => v.preventDefault(), on);

  window.addEventListener("keydown", (v) => {
    if (v.ctrlKey || v.metaKey || v.altKey || typing(v.target)) return;
    if (!WALK.has(v.code)) return;
    if (v.code.startsWith("Arrow")) {
      // in a panel the arrows belong to the page
      if (v.target instanceof Element && v.target.closest(".desk, .help")) return;
      v.preventDefault();
    }
    e.guest.keys.add(v.code);
  }, on);
  window.addEventListener("keyup", (v) => e.guest.keys.delete(v.code), on);
  window.addEventListener("blur", () => e.guest.keys.clear(), on);
  return () => stop.abort();
}
