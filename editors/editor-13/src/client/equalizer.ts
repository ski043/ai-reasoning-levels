import { coefficients, sameEQ, type Equalizer } from '../shared/equalizer'

// IIRFilterNode coefficients are immutable. A short overlap lets the user
// audition different presets or drag a band during playback without a pop.
export class EqualizerGraph {
  private current?: Equalizer
  private active?: { first: AudioNode; out: GainNode }
  constructor(
    private source: MediaElementAudioSourceNode,
    private mix: GainNode,
  ) {}
  apply(eq: Equalizer | undefined) {
    const previous = this.active
    if (previous && sameEQ(this.current, eq)) return
    this.current = eq
    const ctx = this.source.context
    const nodes = coefficients(eq, ctx.sampleRate).map(v => ctx.createIIRFilter(v.b, v.a))
    const out = ctx.createGain()
    const first = nodes[0] ?? out
    for (let n = 0; n < nodes.length; n++) nodes[n].connect(nodes[n + 1] ?? out)
    if (previous) {
      const now = ctx.currentTime
      previous.out.gain.cancelScheduledValues(now)
      previous.out.gain.setValueAtTime(previous.out.gain.value, now)
      previous.out.gain.linearRampToValueAtTime(0, now + 0.008)
      out.gain.setValueAtTime(0, now)
      out.gain.linearRampToValueAtTime(1, now + 0.008)
      window.setTimeout(() => {
        previous.out.disconnect()
        if (this.active) this.source.disconnect(previous.first)
      }, 60)
    }
    this.active = { first, out }
    this.source.connect(first)
    out.connect(this.mix)
  }
  dispose() {
    this.active = undefined
    this.source.disconnect()
  }
}
