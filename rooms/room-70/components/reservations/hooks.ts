import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { addDays, bookingStore, hotelToday, serverNow, startOfDay } from "@/lib/client/bookings";

/** The booking store; the component renders again whenever it changes. */
export function useBookingStore() {
  useSyncExternalStore(bookingStore.subscribe, bookingStore.getVersion, bookingStore.getVersion);
  return bookingStore;
}

/** Milliseconds until `end` on the server's clock, renewed at every full second. */
export function useMillisecondsUntil(end: string): number {
  const endMs = Date.parse(end);
  const [left, setLeft] = useState(() => endMs - serverNow());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = endMs - serverNow();
      setLeft(now);
      if (now > 0) timer = setTimeout(tick, (now % 1000) + 20);
    };
    tick();
    return () => clearTimeout(timer);
  }, [endMs]);
  return left;
}

/** The hotel's date. The component renders again at the hotel's midnight, because refunds depend on the day. */
export function useHotelToday(): string {
  const [, renderAgain] = useReducer((count: number) => count + 1, 0);
  const today = hotelToday();
  useEffect(() => {
    const timer = setTimeout(renderAgain, startOfDay(addDays(today, 1)) - serverNow() + 100);
    return () => clearTimeout(timer);
  });
  return today;
}

/** The text of a live region. It goes blank for a moment first: a text that stays the same is not read out again. */
export function useAnnouncement() {
  const [announcement, setAnnouncement] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const announce = useCallback((text: string) => {
    clearTimeout(timer.current);
    setAnnouncement("");
    timer.current = setTimeout(() => setAnnouncement(text), 60);
  }, []);
  return [announcement, announce] as const;
}

/** Hands the focus to the first night one can choose. A low window shows only a few rows, so it goes to the middle there. */
export function focusFirstNight(dialog: HTMLElement) {
  const night = dialog.querySelector<HTMLElement>("[data-date][tabindex='0']");
  const scroller = dialog.querySelector("[data-scroller]");
  if (!night || !scroller) return;
  scroller.scrollTo({ top: 0 });
  night.focus({ preventScroll: true });
  const view = scroller.getBoundingClientRect(), { top, bottom, height } = night.getBoundingClientRect();
  if (bottom + height > view.bottom) scroller.scrollTo({ top: (top + bottom) / 2 - view.top - view.height / 2 });
}

/** Opens a dialog above everything else and gives the focus back afterwards. */
export function useModal(dialog: React.RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const element = dialog.current!;
    const focusedBefore = document.activeElement;
    element.showModal();
    focusFirstNight(element);
    return () => {
      element.close();
      if (focusedBefore instanceof HTMLElement && focusedBefore.isConnected) focusedBefore.focus({ preventScroll: true });
    };
  }, [dialog]);
}

/** Two places at the desk that other parts of it lead to. */
export const CARD_ID = "reservations-card";
export const STAYS_ID = "reservations-stays";

/** Brings a place into view and hands it the focus. */
export function goTo(id: typeof CARD_ID | typeof STAYS_ID) {
  const place = document.getElementById(id);
  place?.querySelector("h3")?.focus({ preventScroll: true });
  place?.scrollIntoView();
}

/**
 * Many buttons disappear once they have done their work, and the browser then drops the focus altogether. This hands
 * it on to what is left around the button: the slip it was on, or else the heading of its section.
 */
export function useFocusKeeper(container: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = container.current!;
    let places: HTMLElement[] = [];

    function remember(event: FocusEvent) {
      const focused = event.target as HTMLElement;
      places = [focused];
      for (let around = focused.parentElement; around && around !== element; around = around.parentElement) {
        const place = around.matches("li") ? around : around.matches("section") && around.querySelector("h3");
        if (place) places.push(place);
      }
    }
    // Whoever clicks beside everything means to let go of the focus.
    function letGo(event: PointerEvent) {
      if (!document.activeElement?.contains(event.target as Node)) places = [];
    }
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (document.activeElement === document.body) places.find((place) => place.isConnected)?.focus();
      });
    });

    element.addEventListener("focusin", remember);
    element.addEventListener("pointerdown", letGo, true);
    observer.observe(element, { childList: true, subtree: true });
    return () => {
      element.removeEventListener("focusin", remember);
      element.removeEventListener("pointerdown", letGo, true);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [container]);
}

/**
 * Lets Enter in a text field do what the main button does. There are no real <form>s here, because
 * an iframe that is sandboxed without "allow-forms" swallows their submit events.
 */
export function onEnter(action: () => void) {
  return (event: React.KeyboardEvent) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      action();
    }
  };
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => true,
  );
}
