import { useEffect, useState, type RefObject } from 'react';

const waiting = new WeakMap<Element, () => void>();
let watcher: IntersectionObserver | null = null;
const watch = () => (watcher ??= new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) waiting.get(e.target)?.(); }, { rootMargin: '100px' }));

/** True from the moment an element was on screen for the first time. */
export function useVisible(ref: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    waiting.set(el, () => setSeen(true));
    watch().observe(el);
    return () => watch().unobserve(el);
  }, [ref, seen]);
  return seen;
}
