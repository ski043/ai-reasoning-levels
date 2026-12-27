import type { Place } from "./catalogue";
import { clamp, lerp } from "./dsp";

/** An AudioParam that follows a value smoothly and is only touched when the value really changes. */
export class SmoothParam {
  private last: number;

  constructor(
    private readonly param: AudioParam,
    private readonly seconds: number,
  ) {
    this.last = param.value;
  }

  set(value: number, now: number, seconds = this.seconds) {
    if (Math.abs(value - this.last) <= 0.004 * Math.max(Math.abs(value), Math.abs(this.last), 0.01)) return;
    this.last = value;
    this.param.setTargetAtTime(value, now, seconds / 3);
  }
}

/** Something that dulls and softens a sound: a shut door, the glass of the globe. */
class Barrier {
  readonly input: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly cutoffParam: SmoothParam;
  private readonly levelParam: SmoothParam;

  constructor(
    context: BaseAudioContext,
    output: AudioNode,
    private readonly closed: { cutoff: number; level: number },
    private readonly open: { cutoff: number; level: number },
  ) {
    this.input = new BiquadFilterNode(context, { type: "lowpass", frequency: open.cutoff, Q: -3 });
    this.level = new GainNode(context, { gain: open.level });
    this.input.connect(this.level).connect(output);
    this.cutoffParam = new SmoothParam(this.input.frequency, 0.25);
    this.levelParam = new SmoothParam(this.level.gain, 0.25);
  }

  /** 0 = closed, 1 = open. */
  set(openness: number, now: number) {
    const { closed, open } = this;
    this.cutoffParam.set(closed.cutoff * (open.cutoff / closed.cutoff) ** openness, now);
    this.levelParam.set(lerp(closed.level, open.level, openness), now);
  }
}

/** Where a voice is plugged in. */
export interface Inlet {
  dry: AudioNode;
  echo: AudioNode;
}

// The browser's compressor adds a fixed make-up gain that cannot be switched off. These factors take it back
// (measured with a quiet sine, see tools/audio-check.mjs).
const COMPRESSOR_MAKEUP_DB = 4.51;
const LIMITER_MAKEUP_DB = 2.51;

/**
 * The mixing desk. Each place has a channel with its walls; two echoes (room, globe) are shared.
 * Everything ends in a gentle compressor, a limiter and a last soft ceiling, so the output never clips.
 */
export class Mixer {
  readonly inlets: Record<Place, Inlet>;
  private readonly roomConvolver: ConvolverNode;
  private readonly globeConvolver: ConvolverNode;
  private readonly roomWall: Barrier;
  private readonly houseWall: Barrier;
  private readonly glass: Barrier;
  private readonly guestToRoom: SmoothParam;
  private readonly guestToGlobe: SmoothParam;
  private readonly output: GainNode;

  constructor(private readonly context: BaseAudioContext) {
    const gain = (value = 1) => new GainNode(context, { gain: value });
    const sum = gain();
    this.output = gain(0);
    this.buildMaster(sum);

    // From the room to a guest on the balcony, from the globe to a guest in the room, and from the
    // giant living room through the glass of the globe.
    this.roomWall = new Barrier(context, sum, { cutoff: 480, level: 0.4 }, { cutoff: 20000, level: 1 });
    this.houseWall = new Barrier(context, sum, { cutoff: 380, level: 0.36 }, { cutoff: 20000, level: 1 });
    this.glass = new Barrier(context, sum, { cutoff: 620, level: 0.4 }, { cutoff: 3600, level: 1 });

    this.roomConvolver = new ConvolverNode(context);
    this.globeConvolver = new ConvolverNode(context);
    this.roomConvolver.connect(this.roomWall.input);
    this.globeConvolver.connect(this.houseWall.input);

    const guestEcho = gain();
    const toRoom = gain(1);
    const toGlobe = gain(0);
    guestEcho.connect(toRoom).connect(this.roomConvolver);
    guestEcho.connect(toGlobe).connect(this.globeConvolver);
    this.guestToRoom = new SmoothParam(toRoom.gain, 0.2);
    this.guestToGlobe = new SmoothParam(toGlobe.gain, 0.2);

    this.inlets = {
      guest: { dry: sum, echo: guestEcho },
      room: { dry: this.roomWall.input, echo: this.roomConvolver },
      outdoors: { dry: this.houseWall.input, echo: this.globeConvolver },
      giant: { dry: this.glass.input, echo: this.globeConvolver },
      score: { dry: sum, echo: this.globeConvolver },
    };
  }

  setEchoes(room: AudioBuffer, globe: AudioBuffer) {
    this.roomConvolver.buffer = room;
    this.globeConvolver.buffer = globe;
  }

  /** outside: 0 in the room, 1 on the balcony. door: 0 shut, 1 open. */
  setSpace(outside: number, door: number) {
    const now = this.context.currentTime;
    const throughDoor = 0.72 * Math.sqrt(clamp(door));
    const hearsRoom = lerp(1, throughDoor, clamp(outside));
    const hearsGlobe = lerp(throughDoor, 1, clamp(outside));
    this.roomWall.set(hearsRoom, now);
    this.houseWall.set(hearsGlobe, now);
    this.glass.set(hearsGlobe, now);
    this.guestToRoom.set(1 - clamp(outside), now);
    this.guestToGlobe.set(clamp(outside), now);
  }

  setAudible(audible: boolean, seconds: number) {
    const now = this.context.currentTime;
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(audible ? 1 : 0, now, seconds / 4);
  }

  private buildMaster(sum: AudioNode) {
    const { context } = this;
    const compressor = new DynamicsCompressorNode(context, { threshold: -20, ratio: 2.2, knee: 12, attack: 0.012, release: 0.28 });
    const limiter = new DynamicsCompressorNode(context, { threshold: -5, ratio: 20, knee: 2, attack: 0.0015, release: 0.15 });
    const undoFirst = new GainNode(context, { gain: 10 ** (-COMPRESSOR_MAKEUP_DB / 20) });
    const undoSecond = new GainNode(context, { gain: 10 ** (-LIMITER_MAKEUP_DB / 20) });
    const ceiling = new WaveShaperNode(context, { curve: softCeiling() });
    sum.connect(compressor).connect(undoFirst).connect(limiter).connect(undoSecond).connect(ceiling).connect(this.output).connect(context.destination);
  }
}

/** Leaves everything below 0.7 untouched and bends louder peaks so that they never pass 0.96. */
function softCeiling() {
  const size = 8193;
  const start = 0.7;
  const room = 0.96 - start;
  return Float32Array.from({ length: size }, (_, i) => {
    const x = (i / (size - 1)) * 2 - 1;
    const over = Math.abs(x) - start;
    return over <= 0 ? x : Math.sign(x) * (start + room * Math.tanh(over / room));
  });
}
