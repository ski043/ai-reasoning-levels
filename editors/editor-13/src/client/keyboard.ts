import { activeAt, allItems, duration, findItem } from '../shared/model'
import {
  addTitle,
  copy,
  cutTimeline,
  duplicate,
  groupSelection,
  keyframe,
  locked,
  marker,
  nudge,
  paste,
  pasteStyle,
  remove,
  split,
  trimRecipe,
} from './actions'
import { openImport } from './Library'
import { captureFrame, seekCut, toggleFull } from './Preview'
import {
  clock,
  edit,
  finishGesture,
  flush,
  notify,
  pause,
  play,
  problem,
  restore,
  seek,
  select,
  set,
  state,
  step,
  toggle,
  transport,
} from './store'
import { markRange, zoomTo } from './Timeline'

export const shortcuts = {
  Playback: [
    ['Play or pause', 'Space'],
    ['Step one frame', '←  →'],
    ['Step ten frames', '⇧ ←  →'],
    ['Previous or next cut', '↑  ↓'],
    ['Start or end', 'Home / End'],
    ['Reverse / forward', 'J / Shift L'],
    ['Loop', 'L'],
    ['Full screen', 'F'],
  ],
  Editing: [
    ['Split at playhead', 'S / ⌘ B'],
    ['Split all tracks', '⇧ S'],
    ['Trim start or end to playhead', '[   ]'],
    ['Add keyframe', 'K'],
    ['Delete / ripple delete', '⌫ / ⇧ ⌫'],
    ['Duplicate', '⌘ D'],
    ['Group / ungroup', '⌘ G / ⇧ ⌘ G'],
    ['Select one group member', '⌥ click'],
    ['Copy, cut, paste', '⌘ C / X / V'],
    ['Nudge clip one frame', '⌥ ←  →'],
    ['Replace from library', '⌥ drag'],
    ['Paste attributes', '⇧ ⌘ V'],
  ],
  Timeline: [
    ['Select, blade, hand', 'V / B / H'],
    ['Slip source / roll edit', 'Y / U'],
    ['Select a region', '⇧ drag'],
    ['Snapping', 'N'],
    ['Ripple editing', 'R'],
    ['Zoom in or out', '+ / −'],
    ['Fit timeline', '⇧ Z'],
    ['Add or edit marker', 'M / ⇧ M'],
    ['Manage chapters', '⇧ C'],
    ['Loop in / out', 'I / O'],
    ['Extract marked range', '⇧ X'],
    ['Add text', 'T'],
    ['Audio mixer', 'A'],
  ],
  Project: [
    ['Import media', '⌘ I'],
    ['Save now', '⌘ S'],
    ['Undo / redo', '⌘ Z / ⇧ ⌘ Z'],
    ['Select all', '⌘ A'],
    ['Export video', '⌘ E'],
    ['Save full-resolution frame', '⇧ P'],
    ['Deselect or cancel', 'Esc'],
    ['Keyboard shortcuts', '?'],
  ],
}
export function handleKeys(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null
  const cmd = e.metaKey || e.ctrlKey
  const k = e.key.toLowerCase()
  const { loaded, p, selection, dialog, context, gesture } = state()
  if (!loaded || dialog || context || e.defaultPrevented) return
  if (state().sampling) {
    set({ sampling: undefined })
    if (k === 'escape') {
      e.preventDefault()
      return
    }
  }
  if (gesture) {
    if (e.key === 'Escape') {
      finishGesture(true)
      e.preventDefault()
    }
    return
  }
  if (el?.closest('input,select,textarea,[contenteditable=true]')) {
    if (cmd && k === 's') {
      e.preventDefault()
      el.blur()
      void flush().catch(problem)
    }
    return
  }
  if (e.altKey && k !== 'arrowleft' && k !== 'arrowright') return
  if (cmd) {
    switch (k) {
      case 's':
        void flush()
          .then(() => notify('Project saved'))
          .catch(problem)
        break
      case 'i':
        openImport()
        break
      case 'e':
        pause()
        set({ dialog: 'export' })
        break
      case 'z':
        restore(e.shiftKey)
        break
      case 'y':
        restore(true)
        break
      case 'a':
        select(
          allItems(p)
            .filter(i => !locked(i.id))
            .map(i => i.id),
        )
        break
      case 'x':
        copy()
        remove()
        break
      case 'c':
        copy()
        break
      case 'v':
        if (e.shiftKey) pasteStyle()
        else paste()
        break
      case 'b':
        split()
        break
      case 'd':
        duplicate()
        break
      case 'g':
        groupSelection(e.shiftKey)
        break
      default:
        return
    }
    e.preventDefault()
    return
  }
  const primary = selection.at(-1)
  switch (k) {
    case ' ':
      toggle()
      break
    case 'arrowleft':
    case 'arrowright': {
      const dir = (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1)
      if (e.altKey) nudge(dir)
      else step(dir)
      break
    }
    case 'arrowup':
      seekCut(-1)
      break
    case 'arrowdown':
      seekCut(1)
      break
    case 'home':
      pause()
      seek(0)
      break
    case 'end':
      pause()
      seek(duration(p), false)
      break
    case 's':
      split(clock().time, selection, e.shiftKey)
      break
    case 'b':
      set({ tool: 'Blade' })
      break
    case 'v':
      set({ tool: 'Select' })
      break
    case 'h':
      set({ tool: 'Hand' })
      break
    case 'y':
      set({ tool: 'Slip' })
      break
    case 'u':
      set({ tool: 'Roll' })
      break
    case 'n':
      set(s => ({ snap: !s.snap }))
      break
    case 'r':
      set(s => ({ ripple: !s.ripple }))
      break
    case 'a':
      set(s => ({ mixer: !s.mixer }))
      break
    case 'k':
      if (primary) keyframe(primary)
      break
    case 'j':
      play(clock().playing && clock().speed < 0 ? Math.max(-4, clock().speed * 2) : -1)
      break
    case 'l':
      if (e.shiftKey) play(clock().playing && clock().speed > 0 ? Math.min(4, clock().speed * 2) : 1)
      else transport(s => ({ loop: !s.loop }))
      break
    case 'i':
    case 'o':
      markRange(k === 'i')
      break
    case 'x':
      if (!e.shiftKey || e.repeat) return
      cutTimeline(true)
      break
    case 'c':
      if (!e.shiftKey) return
      pause()
      set({ dialog: 'chapters' })
      break
    case 'm':
      marker(clock().time, e.shiftKey)
      break
    case 't': {
      const i = addTitle()
      set({ editing: i.id })
      break
    }
    case 'f':
      toggleFull()
      break
    case 'p':
      if (e.shiftKey) captureFrame()
      else return
      break
    case '?':
      pause()
      set({ dialog: 'shortcuts' })
      break
    case '=':
    case '+':
      zoomTo(state().zoom * 1.4)
      break
    case '-':
    case '_':
      zoomTo(state().zoom / 1.4)
      break
    case 'z':
      if (e.shiftKey) zoomTo(1, 0, true)
      else return
      break
    case '[':
    case ']': {
      const item = findItem(p, primary)?.item
      if (item && activeAt(item, clock().time))
        edit('Trim to playhead', trimRecipe(item.id, k === '[' ? 'left' : 'right', clock().time))
      break
    }
    case 'delete':
    case 'backspace':
      remove(selection, e.shiftKey || state().ripple)
      break
    case 'escape':
      select([])
      set({ tool: 'Select', librarySelection: [] })
      break
    default:
      return
  }
  e.preventDefault()
}
