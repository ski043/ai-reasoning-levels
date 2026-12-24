import { ArchiveRestore, FileArchive, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { inspectBackup, relinkProject } from '../shared/backup'
import { api, upload } from './api'
import {
  closeDialog,
  flush,
  message,
  notify,
  pause,
  problem,
  set,
  state,
  switchProject,
  useEditor,
} from './store'
import { Modal } from './ui'

export async function saveBackup() {
  pause()
  try {
    await flush()
    const link = document.createElement('a')
    link.href = '/api/projects/' + state().p.id + '/backup'
    link.download = state().p.name + '.cutroom'
    link.click()
  } catch (e) {
    problem(e)
  }
}
export function openBackup(file?: File) {
  pause()
  set({ dialog: 'backup', backupFile: file, context: undefined })
}
type Manifest = Awaited<ReturnType<typeof inspectBackup>>
export function RestoreProject() {
  const input = useRef<HTMLInputElement>(null)
  const file = useEditor(s => s.backupFile)
  const [contents, setContents] = useState<Manifest>()
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [status, setStatus] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!file) return
    let active = true
    setContents(undefined)
    setError('')
    void inspectBackup(file)
      .then(v => {
        if (active) setContents(v)
      })
      .catch(e => {
        if (active) setError(message(e))
      })
    return () => {
      active = false
      abort.current?.abort()
    }
  }, [file])
  const restore = async () => {
    if (!file || !contents || progress !== null) return
    const { project, media, data } = contents
    const ids = new Map<string, string>()
    const controller = (abort.current = new AbortController())
    const signal = controller.signal
    setError('')
    setStatus('Checking media…')
    setProgress(0)
    try {
      await flush()
      const present = await api.assets()
      let offset = data
      for (const [index, m] of media.entries()) {
        signal.throwIfAborted()
        const existing = present[m.id]
        if (existing && existing.name === m.name && existing.bytes === m.bytes && existing.type === m.type)
          ids.set(m.id, m.id)
        else {
          setStatus(index + 1 + ' of ' + media.length + ' · ' + m.name)
          const source = new File([file.slice(offset, offset + m.bytes)], m.name)
          const result = await upload(
            source,
            fraction => setProgress((offset - data + fraction * m.bytes) / (file.size - data)),
            signal,
          )
          ids.set(m.id, result.id)
        }
        offset += m.bytes
        setProgress((offset - data) / (file.size - data))
      }
      signal.throwIfAborted()
      setStatus('Opening the restored project…')
      setProgress(1)
      const created = await api.create(relinkProject(project, ids))
      if (!signal.aborted) {
        await switchProject(created.id)
        notify('Restored a copy with ' + media.length + ' source file' + (media.length === 1 ? '' : 's'))
      }
    } catch (e) {
      if (!signal.aborted) {
        setError(message(e))
        setProgress(null)
      }
    }
  }
  return (
    <Modal
      title="Restore project"
      width={460}
      subtitle="Open a backup as a separate editable project."
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" onClick={restore} disabled={!contents || progress !== null}>
            {progress !== null ? <LoaderCircle size={15} className="spin" /> : <ArchiveRestore size={15} />}
            Restore copy
          </button>
        </>
      }
    >
      <input
        type="file"
        hidden
        ref={input}
        accept=".cutroom"
        aria-label="Cutroom backup"
        onChange={e => {
          const selected = e.target.files?.[0]
          if (selected) set({ backupFile: selected })
          e.currentTarget.value = ''
        }}
      />
      <button disabled={progress !== null} className="backup-file" onClick={() => input.current?.click()}>
        <FileArchive size={23} />
        <strong>{file?.name || 'Choose a .cutroom file'}</strong>
        {file && <span>{(file.size / 1024 ** 2).toFixed(1)} MB</span>}
      </button>
      {contents && (
        <p className="hint backup-info">
          {contents.project.name} · {contents.project.width} × {contents.project.height} ·{' '}
          {contents.media.length} source files
        </p>
      )}
      {progress !== null && (
        <div className="backup-loading">
          <span>{status}</span>
          <progress value={progress} max={1} />
        </div>
      )}
      {error && (
        <p role="alert" className="job-error">
          {error}
        </p>
      )}
    </Modal>
  )
}
