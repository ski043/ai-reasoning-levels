// Lets the keyboard handler and menus reach the mounted timeline without holding a reference.

export interface TimelineView {
  zoomBy(factor: number): void;
  /** pixels per second, kept within the limits for this video */
  setZoom(zoom: number): void;
  zoomLimits(): [number, number];
  fit(): void;
  /** scroll so that this time is visible */
  reveal(time: number): void;
}

let current: TimelineView | null = null;

export function registerView(view: TimelineView): () => void {
  current = view;
  return () => {
    if (current === view) current = null;
  };
}

export const timelineView = () => current;
