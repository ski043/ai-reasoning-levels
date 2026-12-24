import * as THREE from "three";

/** Room for what moves in the current. */
const MARGIN = 1.2;

type Member = {
  mesh: THREE.InstancedMesh;
  at: THREE.Sphere[];
  shown: Uint8Array;
  /** What belongs to each copy, its place and perhaps a colour, as it was in the beginning. */
  own: { attribute: THREE.InstancedBufferAttribute; all: Float32Array }[];
};

/** Everything that stands around the tower in many copies. Only those in view are handed to the graphics chip. */
export class Crowd {
  private readonly members: Member[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  /** For slow machines: of everything that comes in large numbers, two in five are enough. */
  thin = false;

  constructor(root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!(o instanceof THREE.InstancedMesh)) return;
      const { geometry } = o;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const round = geometry.boundingSphere ?? new THREE.Sphere();
      const at = Array.from({ length: o.count }, (_, i) => {
        o.getMatrixAt(i, this.m);
        const s = round.clone().applyMatrix4(this.m.premultiply(o.matrixWorld));
        s.radius += MARGIN;
        return s;
      });
      const attributes = [o.instanceMatrix, ...(o.instanceColor ? [o.instanceColor] : [])];
      this.members.push({
        mesh: o,
        at,
        shown: new Uint8Array(o.count).fill(1),
        own: attributes.map((attribute) => ({ attribute: attribute.setUsage(THREE.DynamicDrawUsage), all: new Float32Array(attribute.array) })),
      });
    });
  }

  /** Call before drawing, with the camera where it is going to be. */
  look(camera: THREE.Camera) {
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { mesh, at, shown, own } of this.members) {
      let changed = false;
      const few = this.thin && at.length > 12;
      for (let i = 0; i < at.length; i++) {
        const yes = !(few && i % 5 > 1) && this.frustum.intersectsSphere(at[i]) ? 1 : 0;
        if (shown[i] !== yes) {
          shown[i] = yes;
          changed = true;
        }
      }
      if (!changed) continue;
      let n = 0;
      for (const { attribute, all } of own) {
        const size = attribute.itemSize;
        n = 0;
        for (let i = 0; i < at.length; i++) if (shown[i]) attribute.array.set(all.subarray(i * size, (i + 1) * size), n++ * size);
        attribute.needsUpdate = true;
      }
      mesh.count = n;
      mesh.visible = n > 0;
    }
  }
}
