// The three switchable light groups of the room, shared by every material.
//  x = ambient: moonlight, tree lights, candles (always on)
//  y = electric: chandelier and lamps (the light switch)
//  z = fire: the fireplace (flickers)
// Because light is additive, the baked contribution of each group is simply
// scaled by its current value.

import * as THREE from "three";

export const lightLevels = { value: new THREE.Vector3(1, 1, 1) };
