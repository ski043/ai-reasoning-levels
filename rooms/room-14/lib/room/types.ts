/*
 * Contracts between the parts of the room.
 *
 * World coordinates (three.js, +Y up, metres):
 *   interior         x ∈ [-3.6, 3.6], y ∈ [0, 4.2], z ∈ [-4, 4]
 *   window wall      z = -4, circular opening centred on WINDOW_CENTER, radius WINDOW_RADIUS
 *   window glass     z = -4.35
 *   outside (ocean)  z < -4.45, seabed around y = SEABED_Y
 */
import type * as THREE from "three";

export const WINDOW_CENTER = { x: 0, y: 1.85, z: -4 } as const;
export const WINDOW_RADIUS = 1.65;
export const GLASS_Z = -4.35;
export const SEABED_Y = -1.6;

/** Fog the engine puts on the scene. Only the ocean uses it. */
export const OCEAN_FOG_COLOR = 0x020a13;
export const OCEAN_FOG_DENSITY = 0.052;

export interface Ocean {
  /** Everything that lives outside the window. The engine adds it to the scene. */
  group: THREE.Group;
  /** dt and elapsed are in seconds. */
  update(dt: number, elapsed: number): void;
  /** 0 = room lamps on. 1 = lamps off and eyes adapted: bioluminescence blooms. */
  setDarkness(darkness: number): void;
  /** A knock on the glass at this point: nearby creatures startle and flash. */
  tap(worldPoint: THREE.Vector3): void;
  /** 0 = normal. 1 = something colossal is here: small creatures flee and hide. */
  setPresence(presence: number): void;
  dispose(): void;
}

export interface RoomAudio {
  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** 0 = lamps on, 1 = lamps off. The ambience shifts with it. */
  setDarkness(darkness: number): void;
  /** Called every frame, for occasional random ambience events. */
  update(dt: number): void;

  switchClick(on: boolean): void;
  buttonPress(): void;
  brassBell(strokes: number): void;
  glassTap(): void;
  doorKnock(): void;
  uiTick(): void;
  pageTurn(): void;
  confirmChime(): void;
  errorTone(): void;
  bubbles(): void;
  /** Starts or stops the gramophone melody. Returns true if it is now playing. */
  toggleMusic(): boolean;

  /* The surprise behind the red button. */
  /** Fade the normal ambience: 1 = almost silent, 0 = normal. */
  duck(amount: number): void;
  powerFailure(): void;
  whaleSong(variant: 0 | 1 | 2): void;
  rumble(seconds: number, intensity: number): void;
  hullCreak(): void;
  heartbeat(beats: number): void;
  eyeOpen(): void;
  gift(): void;
  farewell(): void;

  dispose(): void;
}
