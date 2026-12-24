import { useRef, type MouseEvent, type PointerEvent } from "react";

/** Close a dialog on a click beside its content, but not on its scrollbar and not at the end of a drag that began inside. */
export function useBeside(close: () => void) {
  const began = useRef(false);
  return {
    onPointerDown(e: PointerEvent<HTMLDialogElement>) {
      const box = e.currentTarget, r = box.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const scrollbar = x >= 0 && y >= 0 && x < r.width && y < r.height && (x >= box.clientWidth || y >= box.clientHeight);
      began.current = e.target === box && !scrollbar;
    },
    onClick(e: MouseEvent<HTMLDialogElement>) {
      if (began.current && e.target === e.currentTarget) close();
      began.current = false;
    },
  };
}
