import { Check, ChevronRight, type LucideIcon } from 'lucide-react';
import { ContextMenu as CM, DropdownMenu as DM } from 'radix-ui';
import { useLayoutEffect, useState, type ReactElement, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { RememberFocus, useFocusReturn } from './lib/focus';
import type { Keys } from './lib/shortcut';
import { Kbd } from './Kbd';
import floating from './floating.module.css';
import css from './Menu.module.css';

export interface MenuItem {
  kind?: 'item';
  label: string;
  icon?: LucideIcon;
  shortcut?: Keys;
  /** Quiet text at the end when there is no shortcut. */
  detail?: string;
  disabled?: boolean;
  /** Deletes something. */
  danger?: boolean;
  onSelect(): void;
}
export interface MenuCheck { kind: 'check'; label: string; checked: boolean; shortcut?: Keys; disabled?: boolean; onSelect(): void }
export interface MenuRadio {
  kind: 'radio';
  label: string;
  value: string | null;
  options: { value: string; label: string; icon?: LucideIcon; disabled?: boolean }[];
  onChange(value: string): void;
}
export interface MenuSub { kind: 'sub'; label: string; icon?: LucideIcon; disabled?: boolean; items: MenuEntry[] }
export interface MenuHeading { kind: 'heading'; label: string }
/** Empty entries are left out, so conditions can stand right in the list. */
export type MenuEntry = MenuItem | MenuCheck | MenuRadio | MenuSub | MenuHeading | 'separator' | null | false | undefined;

/** Dropdown and context menu have the same parts, only from different namespaces. */
type Parts = typeof DM;

/** Drops empty entries and separators that would separate nothing. */
function clean(items: MenuEntry[]) {
  const list = items.filter((it): it is Exclude<MenuEntry, null | false | undefined> => !!it);
  return list.filter((it, i) => it !== 'separator' || (i > 0 && i < list.length - 1 && list[i - 1] !== 'separator'));
}

/**
 * Runs what was chosen once the menu has let go of the keyboard. An open menu holds on to the focus, so a field that
 * appears in the same moment (rename in place) or a panel that wants to be typed in would lose it again at once.
 */
const afterClosing = (run: () => void) => { setTimeout(run); };

const hasLead = (it: MenuEntry) => !!it && it !== 'separator' && (it.kind === 'check' || it.kind === 'radio' || ('icon' in it && !!it.icon));

function Entries({ items, parts: P }: { items: MenuEntry[]; parts: Parts }) {
  const list = clean(items);
  const lead = list.some(hasLead);
  const row = (icon: ReactNode, label: string, end?: ReactNode) => (
    <>
      {lead && <span className={floating.lead}>{icon}</span>}
      <span className={floating.text}>{label}</span>
      {end}
    </>
  );
  return list.map((it, i) => {
    if (it === 'separator') return <P.Separator key={i} className={floating.separator} />;
    switch (it.kind) {
      case 'heading':
        return <P.Label key={i} className={floating.heading}>{it.label}</P.Label>;
      case 'check':
        return (
          <P.CheckboxItem key={i} className={floating.item} checked={it.checked} disabled={it.disabled} onSelect={() => afterClosing(it.onSelect)}>
            {row(<P.ItemIndicator><Check size={14} /></P.ItemIndicator>, it.label, it.shortcut && <Kbd keys={it.shortcut} />)}
          </P.CheckboxItem>
        );
      case 'radio':
        return (
          <P.RadioGroup key={i} value={it.value ?? ''} onValueChange={(v) => afterClosing(() => it.onChange(v))} aria-label={it.label}>
            {it.options.map((o) => (
              <P.RadioItem key={o.value} className={floating.item} value={o.value} disabled={o.disabled}>
                {row(<P.ItemIndicator><Check size={14} /></P.ItemIndicator>, o.label, o.icon && <o.icon size={14} className={css.endIcon} />)}
              </P.RadioItem>
            ))}
          </P.RadioGroup>
        );
      case 'sub':
        return (
          <P.Sub key={i}>
            <P.SubTrigger className={floating.item} disabled={it.disabled}>
              {row(it.icon && <it.icon size={14} />, it.label, <ChevronRight size={14} className={css.endIcon} />)}
            </P.SubTrigger>
            <P.Portal>
              <P.SubContent className={cx(floating.surface, floating.list, css.menu)} collisionPadding={8} sideOffset={4} alignOffset={-5}>
                <Entries items={it.items} parts={P} />
              </P.SubContent>
            </P.Portal>
          </P.Sub>
        );
      default:
        return (
          <P.Item key={i} className={cx(floating.item, it.danger && css.danger)} disabled={it.disabled} onSelect={() => afterClosing(it.onSelect)}>
            {row(it.icon && <it.icon size={14} />, it.label, it.shortcut ? <Kbd keys={it.shortcut} /> : it.detail && <span className={cx(floating.detail, css.detail)}>{it.detail}</span>)}
          </P.Item>
        );
    }
  });
}

type Items = MenuEntry[] | (() => MenuEntry[]);
const resolve = (items: Items) => (typeof items === 'function' ? items() : items);

export interface MenuProps {
  /** A Button or IconButton. */
  trigger: ReactElement;
  /** A function is asked each time the menu opens. */
  items: Items;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
  open?: boolean;
  onOpenChange?(open: boolean): void;
}

/** Menu that opens from a button. */
export function Menu({ trigger, items, align = 'start', side = 'bottom', open, onOpenChange }: MenuProps) {
  const back = useFocusReturn();
  return (
    <DM.Root open={open} onOpenChange={onOpenChange}>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content ref={back.layerRef} className={cx(floating.surface, floating.list, css.menu)} align={align} side={side} sideOffset={4} collisionPadding={8} onCloseAutoFocus={back.onCloseAutoFocus}>
          <RememberFocus back={back} />
          <Lazy items={items} parts={DM} />
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

function Lazy({ items, parts }: { items: Items; parts: Parts }) {
  return <Entries items={resolve(items)} parts={parts} />;
}

export interface ContextMenuProps { items: Items; /** One element. */ children: ReactElement; onOpenChange?(open: boolean): void }

/** Right-click (or long press, or the menu key) on the child. For long lists of items use `openMenu` instead. */
export function ContextMenu({ items, children, onOpenChange }: ContextMenuProps) {
  const back = useFocusReturn();
  return (
    <CM.Root onOpenChange={onOpenChange}>
      <CM.Trigger asChild>{children}</CM.Trigger>
      <CM.Portal>
        <CM.Content ref={back.layerRef} className={cx(floating.surface, floating.list, css.menu)} collisionPadding={8} onCloseAutoFocus={back.onCloseAutoFocus}>
          <RememberFocus back={back} />
          <Lazy items={items} parts={CM as unknown as Parts} />
        </CM.Content>
      </CM.Portal>
    </CM.Root>
  );
}

interface PointMenu { x: number; y: number; items: MenuEntry[]; label: string; key: number }
let showMenu: ((m: PointMenu) => void) | null = null;
let menuCount = 0;

/**
 * Opens a menu at a point, for example from one onContextMenu handler of the whole timeline:
 * `openMenu(e, itemsFor(clip), 'Clip')`. Prevents the browser's own menu when given an event.
 */
export function openMenu(at: { clientX: number; clientY: number; preventDefault?(): void }, items: MenuEntry[], label = 'Actions'): void {
  at.preventDefault?.();
  showMenu?.({ x: at.clientX, y: at.clientY, items, label, key: ++menuCount });
}

/** Part of UIProvider: draws the menu of `openMenu`. */
export function MenuHost() {
  const [menu, setMenu] = useState<PointMenu | null>(null);
  const [open, setOpen] = useState(false);
  const back = useFocusReturn();
  useLayoutEffect(() => {
    showMenu = (m) => {
      setMenu(m);
      setOpen(true);
    };
    return () => { showMenu = null; };
  }, []);
  if (!menu) return null;
  return (
    <DM.Root key={menu.key} open={open} onOpenChange={setOpen}>
      <DM.Trigger asChild>
        <span className={css.anchor} style={{ left: menu.x, top: menu.y }} aria-label={menu.label} />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          ref={back.layerRef}
          className={cx(floating.surface, floating.list, css.menu)}
          aria-label={menu.label}
          align="start"
          sideOffset={2}
          alignOffset={2}
          collisionPadding={8}
          onCloseAutoFocus={back.onCloseAutoFocus}
        >
          <RememberFocus back={back} />
          <Entries items={menu.items} parts={DM} />
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
