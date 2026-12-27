// Contracts between the world modules. See docs/DESIGN.md.
import type * as THREE from 'three';

export interface WorldContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
}

/** Per-frame state owned by the engine and director. Modules only read it. */
export interface FrameState {
  /** Frame time in seconds, clamped to 0.05. */
  dt: number;
  /** Seconds since the world started. */
  t: number;
  /** Electric lights, eased 0..1 (the wall switch). */
  lamps: number;
  /** How far the room has come apart, eased 0..1 (red button surprise). */
  unwrap: number;
  /** How far gravity has let go, eased 0..1 (red button surprise). */
  gravity: number;
  /** Linear HDR colour of the firework light falling on the room (black when quiet). */
  flash: THREE.Color;
  /** Story clock relative to midnight: -180 is 23:57:00, +5 is 00:00:05. */
  storySeconds: number;
  playerPosition: THREE.Vector3;
}

// ---------------------------------------------------------------- room

export type InteractionId =
  | 'switch' | 'button' | 'ledger' | 'phone' | 'gramophone' | 'clock'
  | 'champagne' | 'telescope' | 'fireplace' | 'note' | 'doors';

export interface Interactive {
  id: InteractionId;
  /** The object (with its children) that can be clicked. */
  object: THREE.Object3D;
}

/** Axis aligned footprint on the floor that the player cannot walk through. */
export interface Collider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoomAnchors {
  fire: THREE.Vector3;
  gramophone: THREE.Vector3;
  clock: THREE.Vector3;
  champagne: THREE.Vector3;
  button: THREE.Vector3;
  ledger: THREE.Vector3;
  telescope: THREE.Vector3;
}

export interface Room {
  group: THREE.Group;
  interactives: Interactive[];
  colliders: Collider[];
  anchors: RoomAnchors;
  update(s: FrameState): void;
  /** Flips the visible switch lever. The light level itself comes from FrameState.lamps. */
  setLampSwitch(on: boolean): void;
  setDoorsOpen(open: boolean): void;
  /** Current eased opening of the balcony doors, 0..1. */
  doorsOpenAmount(): number;
  /** Cloche lifts and the red button sinks. */
  pressButton(): void;
  /** Cloche returns; the button can be pressed again. */
  resetButton(): void;
  setRecordPlaying(on: boolean): void;
  /** Champagne cork flies, foam and bubbles. Restores itself after a while. */
  popCork(): void;
  /** Burst of embers in the fireplace. */
  pokeFire(): void;
  /** Sets the hands of every clock in the room. */
  setClock(hours: number, minutes: number, seconds: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- exterior

export type BurstType = 'peony' | 'chrysanthemum' | 'willow' | 'ring' | 'palm' | 'crackle' | 'heart';

export interface LaunchOptions {
  /** Where the shell bursts. Random spot over the city when omitted. */
  position?: THREE.Vector3;
  color?: number;
  type?: BurstType;
  /** Burst radius in metres. */
  size?: number;
  /** Show a rising rocket before the burst. Default true. */
  rocket?: boolean;
  delay?: number;
}

export interface BurstEvent {
  position: THREE.Vector3;
  color: THREE.Color;
  size: number;
  type: BurstType;
}

export interface Exterior {
  group: THREE.Group;
  update(s: FrameState): void;
  /** Current light the fireworks throw at the hotel. Engine copies it into FrameState.flash. */
  flash: THREE.Color;
  /** 0 none, 1 scattered (before midnight), 2 lively, 3 grand finale. */
  setFireworks(level: 0 | 1 | 2 | 3): void;
  launch(o?: LaunchOptions): void;
  /** Fireworks that spell text (digits) in the sky. */
  spell(text: string, position: THREE.Vector3, color: number, size: number): void;
  onLaunch(cb: (position: THREE.Vector3) => void): void;
  onBurst(cb: (e: BurstEvent) => void): void;
  /** Hands of the big clock tower in the city. */
  setClock(hours: number, minutes: number, seconds: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- wonder

export interface YearWhale {
  group: THREE.Group;
  update(s: FrameState): void;
  /** The full surprise flight: rises past the balcony, passes overhead, spouts, dives away. */
  fly(): void;
  /** A distant breach over the far city (used at midnight). */
  cameo(): void;
  stop(): void;
  readonly flying: boolean;
  /** Seconds of a full fly(). */
  readonly duration: number;
  /** Current world position of the head. */
  readonly position: THREE.Vector3;
  onSing(cb: (position: THREE.Vector3) => void): void;
  onSpout(cb: (position: THREE.Vector3) => void): void;
  dispose(): void;
}

export interface Celebration {
  group: THREE.Group;
  update(s: FrameState): void;
  /** Confetti cannon burst. */
  confetti(origin: THREE.Vector3, direction?: THREE.Vector3): void;
  /** Small golden puff of light. */
  sparkle(position: THREE.Vector3, color?: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- audio

export type Surface = 'wood' | 'rug' | 'snow';

export interface AudioEngine {
  /** Must be called from a user gesture. */
  resume(): Promise<void>;
  setMuted(muted: boolean): void;
  setSources(p: { fire: THREE.Vector3; gramophone: THREE.Vector3; clock: THREE.Vector3 }): void;
  /** outside: 0 inside .. 1 on the balcony. doors: 0 closed .. 1 open. */
  update(camera: THREE.Camera, s: { dt: number; outside: number; doors: number; unwrap: number }): void;

  playGramophone(on: boolean): void;
  /** Midnight anthem (Auld Lang Syne, own arrangement). */
  playAnthem(): void;
  /** Music of the red button surprise. */
  playWonderTheme(on: boolean): void;

  click(): void;
  doors(open: boolean): void;
  footstep(surface: Surface): void;
  cork(position: THREE.Vector3): void;
  fireworkLaunch(position: THREE.Vector3): void;
  fireworkBurst(position: THREE.Vector3, size: number, type: BurstType): void;
  button(): void;
  unwrap(): void;
  rewrap(): void;
  whaleSong(position: THREE.Vector3): void;
  spout(position: THREE.Vector3): void;
  /** Countdown tick, n = seconds left (10..1). */
  countdown(n: number): void;
  /** One stroke of the midnight bell, index 0..11. */
  bell(index: number): void;
  cheer(): void;
  confetti(): void;
  /** Ledger stamp, used when a booking succeeds. */
  stamp(): void;
  sparkle(): void;
  poke(): void;
  dispose(): void;
}
