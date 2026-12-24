class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.data = new Int16Array(2048)
    this.fill = 0
    this.peak = 0
  }
  process([channels]) {
    if (!channels[0]) return true
    for (const value of channels[0]) {
      this.peak = Math.max(this.peak, Math.abs(value))
      this.data[this.fill++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767)
      if (this.fill === this.data.length) {
        this.port.postMessage({ samples: this.data, peak: this.peak }, [this.data.buffer])
        this.data = new Int16Array(2048)
        this.fill = this.peak = 0
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
