import { type DragEvent } from 'react'
import { type Grade, type Title, type Transition } from '../shared/model'
import {
  addAsset,
  addSound,
  addTitle,
  applyLook,
  applyTransition,
  replaceClip,
  transitionTarget,
  type Place,
} from './actions'
import { clock, notify, state } from './store'
const type = 'application/x-cutroom'
export type Transfer = {
  asset?: string
  sound?: string
  title?: Partial<Title>
  look?: { name: string; grade: Grade }
  transition?: Transition
}
export function transfer(e: DragEvent, payload: Transfer) {
  e.dataTransfer.setData(type, JSON.stringify(payload))
  e.dataTransfer.effectAllowed = 'copy'
}
export function acceptDrop(e: DragEvent) {
  return e.dataTransfer.types.some(t => t === type || t === 'Files')
}
export function readDrop(e: DragEvent, place: Place, target?: string) {
  const data = e.dataTransfer.getData(type)
  if (!data) return
  const payload = JSON.parse(data) as Transfer
  if (payload.asset) {
    const m = state().assets[payload.asset]
    if (m && e.altKey && target) return replaceClip(m, target)
    if (m) addAsset(m, { ...place, group: place.group === 'titles' ? undefined : place.group })
  }
  if (payload.sound) void addSound(payload.sound, place.at)
  if (payload.title)
    addTitle(payload.title, place.at ?? clock().time, place.group === 'titles' ? place.track : undefined)
  if (payload.look)
    applyLook(target ?? state().selection.at(-1) ?? '', payload.look.name, payload.look.grade)
  if (payload.transition) {
    const at = place.at ?? clock().time
    const nearest = [...state().p.clips]
      .filter(c => c.start > 0)
      .sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0]
    const id = nearest?.id || transitionTarget()
    if (id) applyTransition(id, payload.transition)
    else notify('Add a second video clip to use a transition.')
  }
}
