import { AudioLines, Captions, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  isTitle,
  itemsOn,
  lengthOf,
  secondsLabel,
  tracksOf,
  uid,
  type Clip,
  type Title,
} from '../shared/model'
import { languages, maxSpeechWindow, placeCue, wrapCaption, type Cue } from '../shared/transcript'
import { newTrack } from './actions'
import { request } from './api'
import { baseCaption } from './captions'
import { closeDialog, edit, message, notify, seekStart, select, state } from './store'
import { Field, Modal, Select } from './ui'

export function TranscribeDialog() {
  const { p, assets, selection } = state()
  const candidates = tracksOf(p)
    .filter(t => t.group !== 'titles')
    .map(track => ({
      track,
      clips: itemsOn(p, track).filter(
        (i): i is Clip => !isTitle(i) && !i.disabled && i.freeze == null && !!assets[i.mediaId]?.hasAudio,
      ),
    }))
    .filter(t => t.clips.length)
  const selected = candidates.flatMap(t => t.clips).filter(c => selection.includes(c.id))
  const [source, setSource] = useState(selected.length ? 'selection' : candidates[0]?.track.id)
  const clips = source === 'selection' ? selected : candidates.find(t => t.track.id === source)?.clips || []
  const [language, setLanguage] = useState('auto')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const generate = async () => {
    const controller = (abort.current = new AbortController())
    const signal = controller.signal
    const output: Title[] = []
    const aspect = p.width / p.height
    const count = clips.reduce((n, c) => n + Math.ceil((c.out - c.in) / maxSpeechWindow), 0)
    let index = 0
    setError('')
    try {
      for (const c of clips) {
        for (let start = c.in; start < c.out - 1e-7; start += maxSpeechWindow) {
          setProgress('Transcribing ' + ++index + ' of ' + count + ' · ' + assets[c.mediaId].name)
          const result = await request<{ captions: Cue[] }>(
            'media/' + c.mediaId + '/captions',
            'POST',
            { language, in: start, out: Math.min(c.out, start + maxSpeechWindow) },
            signal,
          )
          signal.throwIfAborted()
          const cues: Cue[] = []
          for (const part of result.captions) {
            const cue = placeCue(c, start - c.in, part)
            if (cue.end <= cue.start) continue
            const prev = cues.at(-1)
            if (
              prev &&
              cue.start - prev.end < 0.2 &&
              cue.text.length < 12 &&
              prev.text.length + cue.text.length < 48 &&
              !/[.?!]$/.test(prev.text)
            ) {
              prev.text += ' ' + cue.text
              prev.end = cue.end
            } else cues.push(cue)
          }
          for (const cue of cues)
            output.push({
              ...baseCaption,
              ...cue,
              id: uid(),
              text: wrapCaption(cue.text, aspect),
              size: aspect < 0.8 ? 0.036 : baseCaption.size,
            })
        }
      }
      if (!output.length) {
        setError('No speech detected. Try another track or choose a language.')
        return
      }
      edit('Generate captions', draft => {
        const track = newTrack(draft, 'titles', 'Captions')
        for (const cue of output) draft.titles.push({ ...cue, track: track.id })
      })
      closeDialog()
      select(output[0].id)
      seekStart(output[0].start)
      notify('Added ' + output.length + ' editable caption' + (output.length === 1 ? '' : 's'))
    } catch (e) {
      if (!signal.aborted) setError(message(e))
    } finally {
      if (!signal.aborted) setProgress('')
    }
  }
  return (
    <Modal
      title="Auto captions"
      width={460}
      subtitle="Transcribe speech into editable, timed captions."
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" disabled={!clips.length || !!progress} onClick={generate}>
            {progress ? <LoaderCircle size={15} className="spin" /> : <Captions size={16} />}Generate
            captions
          </button>
        </>
      }
    >
      {!candidates.length ? (
        <div className="empty-state">
          <AudioLines size={28} />
          <strong>Start with a voice track</strong>
          <p>Add audio or video with speech to your timeline first.</p>
        </div>
      ) : (
        <div className="modal-form">
          <Field label="Speech source">
            <Select
              aria-label="Speech source"
              disabled={!!progress}
              value={source}
              onChange={e => setSource(e.target.value)}
            >
              {!!selected.length && (
                <option value="selection">
                  {selected.length === 1
                    ? 'Selected · ' + assets[selected[0].mediaId].name
                    : selected.length + ' selected clips'}
                </option>
              )}
              {candidates.map(({ track, clips }) => (
                <option key={track.id} value={track.id}>
                  {track.name} · {clips.length} clip{clips.length === 1 ? '' : 's'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Language">
            <Select
              aria-label="Language"
              disabled={!!progress}
              value={language}
              onChange={e => setLanguage(e.target.value)}
            >
              {Object.entries(languages).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <p className="hint">
            {progress ||
              secondsLabel(clips.reduce((n, c) => n + lengthOf(c), 0)) +
                ' of timeline audio. Speech is processed on this server with Whisper. Review the result for accuracy.'}
          </p>
          {error && (
            <p role="alert" className="error-message">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
