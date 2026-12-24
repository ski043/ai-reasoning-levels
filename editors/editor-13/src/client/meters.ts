// Analyzers tap the stereo graph before the monitor control, so muting the
// speakers doesn't hide a hot signal or change the level of a future export.
export class StereoBus {
  input: GainNode
  channels: [AnalyserNode, AnalyserNode]
  private samples = new Float32Array(1024)
  constructor(ctx: AudioContext, destination: AudioNode) {
    this.input = ctx.createGain()
    this.input.channelCount = 2
    this.input.channelCountMode = 'explicit'
    this.input.connect(destination)
    const splitter = ctx.createChannelSplitter(2)
    this.channels = [ctx.createAnalyser(), ctx.createAnalyser()]
    this.input.connect(splitter)
    this.channels.forEach((node, n) => {
      node.fftSize = this.samples.length
      splitter.connect(node, n)
    })
  }
  peak(channel: 0 | 1) {
    this.channels[channel].getFloatTimeDomainData(this.samples)
    let peak = 0
    for (const sample of this.samples) peak = Math.max(peak, Math.abs(sample))
    return peak
  }
  disconnect() {
    this.input.disconnect()
  }
}
