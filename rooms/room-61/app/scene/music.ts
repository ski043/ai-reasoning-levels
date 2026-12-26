// A small generative trio. Schedule short phrases ahead of the audio clock
// so the music stays in time even on a slower graphics device.
export class Music {
  private ctx?: AudioContext
  private bus?: GainNode
  private next = 0
  private beat = 0
  private enabled = false

  toggle(on: boolean) {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.bus = this.ctx.createGain()
      this.bus.gain.value = 0
      this.bus.connect(this.ctx.destination)
    }
    const ctx = this.ctx
    this.enabled = on
    if (on) {
      void ctx.resume()
      this.next = ctx.currentTime + 0.08
      this.beat = 0
    }
    this.bus!.gain.setTargetAtTime(on ? 0.49 : 0, ctx.currentTime, 0.037)
  }
  private note(
    f: number,
    when: number,
    duration: number,
    level: number,
    wave: OscillatorType = "sine",
    bend = 1,
  ) {
    if (!this.ctx) return
    const osc = this.ctx.createOscillator(),
      gain = this.ctx.createGain()
    osc.type = wave
    osc.frequency.setValueAtTime(f, when)
    if (bend !== 1) osc.frequency.exponentialRampToValueAtTime(f * bend, when + duration)
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(level, when + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration)
    osc.connect(gain)
    gain.connect(this.bus!)
    osc.start(when)
    osc.stop(when + duration + 0.02)
  }
  play() {
    if (!this.ctx || !this.enabled) return
    const time = this.ctx.currentTime
    if (this.next < time) this.next = time + 0.03
    const progression = [
      [41, 57, 60, 64, 67],
      [38, 53, 57, 60, 65],
      [43, 58, 62, 65, 69],
      [36, 58, 62, 64, 69],
      [41, 57, 60, 64, 67],
      [45, 55, 60, 64, 67],
      [43, 53, 58, 62, 65],
      [36, 52, 58, 62, 67],
    ]
    const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)
    while (this.next < time + 0.16) {
      const bar = Math.floor(this.beat / 4) % 8
      const chord = progression[bar]
      const i = this.beat % 4
      if (i % 2 === 0) this.note(hz(chord[0] + (i ? 7 : 0)), this.next, 1.4, 0.21, "triangle")
      if (i !== 2)
        for (let k = 1; k <= 4; k++)
          this.note(hz(chord[k]), this.next + k * 0.024, i === 0 ? 2.36 : 1.28, i === 0 ? 0.066 : 0.039)
      const melody = [
        4, 0, 3, 2, 1, 2, 4, 0, 3, 2, 1, 0, 4, 3, 0, 0, 2, 0, 1, 3, 2, 1, 0, 2, 3, 1, 2, 0, 1, 0, 4, 3,
      ][this.beat % 32]
      if (melody) {
        const freq = hz(chord[melody] + 12)
        const at = this.next + (i === 1 ? 0.36 : 0)
        this.note(freq, at, 1.8, 0.059)
        this.note(freq * 2.002, at, 0.54, 0.013)
        this.note(freq, at + 0.274, 1.15, 0.015)
      }
      this.beat++
      this.next += 0.676
    }
  }
  chime() {
    if (!this.ctx || !this.enabled) return
    const now = this.ctx.currentTime
    for (const [i, f] of [349.23, 440, 523.25, 698.46, 1046.5].entries()) {
      this.note(f, now + i * 0.137, 4, 0.17)
      this.note(f * 2.008, now + i * 0.137, 2, 0.04)
    }
    this.note(109, now + 0.59, 4.7, 0.203, "sine", 2.77)
    this.note(110, now + 0.59, 4.7, 0.086, "triangle", 2.78)
    this.note(298, now + 4, 4.75, 0.178, "sine", 0.38)
  }
  boom() {
    if (!this.ctx || !this.enabled) return
    this.note(133, this.ctx.currentTime, 0.92, 0.23, "sine", 0.14)
    const len = this.ctx.sampleRate * 0.87
    const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const data = b.getChannelData(0)
    let r = 0
    for (let i = 0; i < len; i++) {
      r = 0.88 * r + 0.12 * (Math.random() * 2 - 1)
      data[i] = r * 0.43 * Math.exp((-i / len) * 6)
    }
    const source = this.ctx.createBufferSource()
    source.buffer = b
    source.connect(this.bus!)
    source.start()
  }
  close() {
    void this.ctx?.close()
  }
}
