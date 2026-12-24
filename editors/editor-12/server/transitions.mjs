// Shared by the canvas player and the FFmpeg graph builder. A cut always
// stays at the incoming shot's start, even if either clip is trimmed again.
const length = (clip) => (clip.out - clip.in) / (clip.speed ?? 1)
const ramp = (t, duration) => (duration ? Math.max(0, Math.min(1, t / duration)) : 1)

export function transitionPlan(clips) {
  const sorted = [...clips].sort((a, b) => a.start - b.start)
  const plan = new Map()
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1],
      next = sorted[i]
    const transition = next.transition
    if (!transition || Math.abs(prev.start + length(prev) - next.start) > 1e-6) continue
    // Reserve the tail of a previous dip. A subsequent transition can use
    // the rest of this shot without creating a three-way mix.
    const earlier = plan.get(prev.id)?.incoming
    const reserved = earlier?.type === 'dip' ? earlier.duration / 2 : 0
    const { type } = transition
    const available = (length(prev) - reserved) * (type === 'dip' ? 2 : 1)
    const duration = Math.min(transition.duration, available, length(prev), length(next))
    if (!(duration > 0)) continue
    const handle = type === 'dip' ? 0 : Math.min(duration, next.in / (next.speed ?? 1))
    const change = { type, duration, handle }
    plan.set(prev.id, { ...plan.get(prev.id), outgoing: change })
    plan.set(next.id, { incoming: change })
  }
  return plan
}

export function transitionEnvelope(plan, clip) {
  const { incoming, outgoing } = plan.get(clip.id) ?? {}
  const videoIn = incoming?.type === 'dip' ? incoming.duration / 2 : 0
  const videoOut = outgoing?.type === 'dip' ? outgoing.duration / 2 : 0
  const handle = incoming?.handle ?? 0
  return {
    videoIn,
    videoOut,
    handle,
    audioIn: incoming ? videoIn || handle || Math.min(0.03, length(clip)) : 0,
    audioOut: outgoing ? videoOut || outgoing.duration : 0
  }
}

export function transitionFrame(plan, clip, t) {
  const incoming = plan.get(clip.id)?.incoming
  const { videoIn, videoOut, handle, audioIn, audioOut } = transitionEnvelope(plan, clip)
  const before = incoming && incoming.type !== 'dip' ? incoming.duration : 0
  const elapsed = t - clip.start
  const remaining = length(clip) - elapsed
  const active = elapsed >= -before - 1e-7 && remaining > 1e-7
  const preroll = active && elapsed < -1e-7
  const progress = ramp(elapsed + before, before)
  return {
    active,
    preroll,
    held: preroll && elapsed < -handle - 1e-7,
    sourceTime: Math.max(0, clip.in + Math.max(-handle, elapsed) * (clip.speed ?? 1)),
    alpha:
      preroll && incoming?.type === 'dissolve'
        ? progress
        : ramp(elapsed, videoIn) * ramp(remaining, videoOut),
    wipe: preroll && incoming?.type === 'wipe' ? progress : 1,
    gain: ramp(elapsed + handle, audioIn) * ramp(remaining, audioOut)
  }
}
