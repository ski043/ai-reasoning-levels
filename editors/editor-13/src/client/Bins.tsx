import { Check, Folder, FolderOpen, FolderPlus, PenLine, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { uid, type Bin } from '../shared/model'
import {
  closeDialog,
  confirmAction,
  edit,
  notify,
  pause,
  set,
  state,
  useEditor,
  type Context,
} from './store'
import { Field, IconButton, menuFor, Modal, Select } from './ui'

export function chooseBin(items: string[] = [], rename?: string) {
  pause()
  set({ dialog: 'bin', binRequest: { items, rename } })
}
export function addToBin(id: string, items: string[]) {
  if (!items.length) return
  edit('Add to bin', p => {
    const bin = p.bins?.find(bin => bin.id === id)
    if (bin) bin.items = [...new Set([...bin.items, ...items])]
  })
}
export function removeFromBin(id: string, items: string[]) {
  edit('Remove from bin', p => {
    const bin = p.bins?.find(bin => bin.id === id)
    if (bin) bin.items = bin.items.filter(key => !items.includes(key))
  })
  set({ librarySelection: [] })
}
function deleteBin(bin: Bin) {
  confirmAction({
    title: 'Remove ' + bin.name + '?',
    description: 'All source files will stay in the media library and on the timeline.',
    button: 'Remove bin',
    action: () => {
      edit('Remove bin', p => {
        p.bins = p.bins?.filter(b => b.id !== bin.id)
      })
      set({ bin: undefined })
    },
  })
}
export function Bins({ reset }: { reset: () => void }) {
  const bins = useEditor(s => s.p.bins)
  const id = useEditor(s => s.bin)
  const current = bins?.find(bin => bin.id === id)
  const go = (bin?: string) => {
    reset()
    set({ bin, librarySelection: [] })
  }
  return (
    <IconButton
      icon={current ? FolderOpen : Folder}
      tip="Media bins"
      active={!!current}
      onClick={e => {
        const entries: Context['items'] = [
          { label: 'All files', icon: !current ? Check : Folder, run: () => go() },
        ]
        for (const bin of bins || [])
          entries.push({
            label: bin.name,
            icon: current === bin ? Check : Folder,
            hint: String(bin.items.length),
            run: () => go(bin.id),
          })
        entries.push(null, { label: 'New bin', icon: FolderPlus, run: () => chooseBin() })
        if (current)
          entries.push(
            { label: 'Rename bin', icon: PenLine, run: () => chooseBin([], current.id) },
            { label: 'Remove bin', danger: true, icon: Trash2, run: () => deleteBin(current) },
          )
        menuFor(e.currentTarget, entries)
      }}
    />
  )
}
export function BinDialog() {
  const bins = useEditor(s => s.p.bins) || []
  const { rename, items } = state().binRequest!
  const active = bins.find(b => b.id === rename)
  const [name, setName] = useState(active?.name || '')
  const [target, setTarget] = useState(items.length ? bins[0]?.id || '' : '')
  const save = () => {
    let id = target
    if (!id && !name.trim()) return
    if (active) {
      edit('Rename bin', p => {
        p.bins!.find(b => b.id === active.id)!.name = name.trim()
      })
    } else {
      if (id) addToBin(id, items)
      else {
        id = uid()
        edit('New bin', p => {
          ;(p.bins ??= []).push({ id, name: name.trim(), items: [...items] })
        })
      }
      if (items.length)
        notify('Added ' + items.length + ' file' + (items.length === 1 ? '' : 's') + ' to bin')
      set({ bin: id, librarySelection: [] })
    }
    closeDialog()
  }
  return (
    <Modal
      title={active ? 'Rename bin' : items.length ? 'Add to bin' : 'New bin'}
      width={405}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" onClick={save} disabled={!target && !name.trim()}>
            {active ? 'Save name' : target ? 'Add to bin' : 'Create bin'}
          </button>
        </>
      }
    >
      <div className="modal-form">
        {!!items.length && !!bins.length && (
          <Field label="Destination">
            <Select aria-label="Destination bin" value={target} onChange={e => setTarget(e.target.value)}>
              {bins.map(bin => (
                <option value={bin.id} key={bin.id}>
                  {bin.name}
                </option>
              ))}
              <option value="">Create new bin…</option>
            </Select>
          </Field>
        )}
        {!target && (
          <Field label="Bin name">
            <input
              aria-label="Bin name"
              placeholder="B-roll, interviews, music…"
              autoFocus
              maxLength={100}
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') save()
              }}
            />
          </Field>
        )}
        <p className="hint">
          {items.length ? items.length + ' selected · ' : ''}Bins organize files in this project. A file can
          belong to several bins.
        </p>
      </div>
    </Modal>
  )
}
