import { useEffect, useRef, useState } from 'react'
import type { Project } from './model'
import { api, backUp, discardDraft, HTTPError, projectURL } from './api'

export function useProject(initial: Project, dirty: boolean) {
  const [project, display] = useState(initial)
  const [status, setStatus] = useState(dirty ? 'Saving…' : 'Saved')
  const [problem, setProblem] = useState('')
  const current = useRef(initial),
    sequence = useRef(dirty ? 1 : 0),
    saved = useRef(0)
  const pending = useRef<Promise<boolean> | null>(null),
    timer = useRef(0)
  const undoStack = useRef<Project[]>([]),
    redoStack = useRef<Project[]>([]),
    groupKey = useRef('')
  function journal() {
    try {
      backUp(current.current)
    } catch {
      setProblem('The browser could not keep a local backup. Keep this tab open until saved.')
    }
  }
  function schedule(delay = 340) {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), delay)
  }
  async function save() {
    clearTimeout(timer.current)
    try {
      while (sequence.current !== saved.current) {
        const revision = sequence.current,
          snapshot = current.current
        const stored = await api<Project>('projects/' + snapshot.id, 'PUT', snapshot)
        saved.current = revision
        current.current = { ...current.current, version: stored.version }
        if (sequence.current === revision) {
          discardDraft(snapshot.id)
        } else journal()
      }
      setStatus('Saved')
      setProblem('')
      return true
    } catch (e) {
      setStatus('Unsaved')
      if (e instanceof HTTPError && [404, 409].includes(e.status)) {
        setProblem(
          'The project changed in another session or was removed. Your edits are still here. Save a copy to keep both versions.'
        )
      } else {
        setProblem(
          e instanceof HTTPError
            ? e.message
            : 'Connection lost. Your work is backed up in this browser. Retrying…'
        )
        if (!(e instanceof HTTPError) || e.status >= 500) schedule(3500)
      }
      return false
    }
  }
  function flush() {
    if (!pending.current)
      pending.current = save().finally(() => {
        pending.current = null
      })
    return pending.current
  }
  function apply(next: Project) {
    const { id, version } = current.current
    current.current = { ...next, id, version }
    display(current.current)
    sequence.current++
    setStatus('Saving…')
    journal()
    schedule()
  }
  function change(next: Project, group?: string) {
    if (next === current.current) return
    if (!group || group !== groupKey.current) {
      undoStack.current.push(current.current)
      if (undoStack.current.length > 250) undoStack.current.shift()
    }
    groupKey.current = group ?? ''
    redoStack.current = []
    apply(next)
  }
  function undo(redo = false) {
    const next = (redo ? redoStack : undoStack).current.pop()
    if (!next) return
    ;(redo ? undoStack : redoStack).current.push(current.current)
    groupKey.current = ''
    apply(next)
  }
  async function saveCopy() {
    try {
      if (!problem) await flush()
      const { id, version, ...doc } = current.current
      const p = await api<Project>('projects', 'POST', { ...doc, name: doc.name + ' copy' })
      discardDraft(id)
      location.assign(projectURL(p.id))
    } catch (e) {
      setProblem(String(e))
    }
  }
  useEffect(() => {
    if (dirty) schedule()
    function background() {
      if (document.visibilityState === 'hidden') void flush()
    }
    document.addEventListener('visibilitychange', background)
    window.addEventListener('online', flush)
    return () => {
      clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', background)
      window.removeEventListener('online', flush)
    }
  }, [])
  return {
    project,
    current,
    status,
    problem,
    change,
    undo,
    flush,
    saveCopy,
    canUndo: !!undoStack.current.length,
    canRedo: !!redoStack.current.length
  }
}
