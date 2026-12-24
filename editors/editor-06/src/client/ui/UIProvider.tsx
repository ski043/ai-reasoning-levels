import { LucideProvider } from 'lucide-react';
import { Tooltip } from 'radix-ui';
import { useEffect, type ReactNode } from 'react';
import { ConfirmHost } from './Dialog';
import { isTextEntry } from './lib/focus';
import { MenuHost } from './Menu';
import { ToastHost } from './Toast';

/** Goes once around the whole app: tooltips, icon defaults, and the places where toast, confirm and openMenu appear. */
export function UIProvider({ children }: { children: ReactNode }) {
  useOwnContextMenus();
  return (
    <LucideProvider size={16} strokeWidth={1.75}>
      <Tooltip.Provider delayDuration={500} skipDelayDuration={250}>
        {children}
        <MenuHost />
        <ConfirmHost />
        <ToastHost />
      </Tooltip.Provider>
    </LucideProvider>
  );
}

/**
 * Right-click never shows the browser's menu, except in text (or with Shift). And while one of our menus is open, a
 * right-click somewhere else opens the menu of that place, as it does in desktop programs: open menus switch off
 * pointer events of the page, so the event is sent again once the old menu is gone.
 */
function useOwnContextMenus() {
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.shiftKey || isTextEntry(target) || target?.closest('.selectable')) return;
      const blocked = getComputedStyle(document.body).pointerEvents === 'none' && (target === document.documentElement || target === document.body);
      e.preventDefault();
      if (blocked) setTimeout(() => sendAgain(e.clientX, e.clientY), 0);
    };
    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, []);
}

function sendAgain(clientX: number, clientY: number, tries = 10) {
  if (getComputedStyle(document.body).pointerEvents === 'none') {
    if (tries > 0) requestAnimationFrame(() => sendAgain(clientX, clientY, tries - 1));
    return;
  }
  document.elementFromPoint(clientX, clientY)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, button: 2 }));
}
