/** Everything in the world that can move, from door leaves to tangerines, has a bone: a turn, a place and a size. */
import type { Bone } from "./assets";
import { Quaternion, Vector3 } from "./space";

const STILL = new Quaternion();

export class Skeleton {
  readonly data: Float32Array<ArrayBuffer>;
  readonly pivots: Vector3[];
  private readonly numbers = new Map<string, number>();
  private readonly spot = new Vector3();

  constructor(readonly bones: Bone[]) {
    this.data = new Float32Array(bones.length * 8);
    this.pivots = bones.map((bone) => new Vector3(...bone.pivot));
    bones.forEach((bone, k) => {
      this.numbers.set(bone.name, k);
      this.place(k, STILL, this.pivots[k]);
    });
  }

  number(name: string) {
    const found = this.numbers.get(name);
    if (found === undefined) throw new Error(`Nothing here is called ${name}`);
    return found;
  }

  /** Turns a bone around its pivot and puts the pivot at `to`. */
  place(bone: number, turn: Quaternion, to: Vector3, size = 1) {
    const { data, spot } = this;
    spot.copy(this.pivots[bone]).multiplyScalar(size).applyQuaternion(turn);
    data.set([turn.x, turn.y, turn.z, turn.w, to.x - spot.x, to.y - spot.y, to.z - spot.z, size], bone * 8);
  }

  rest(bone: number) {
    this.place(bone, STILL, this.pivots[bone]);
  }

  /** Where a point of the modelled object is now. */
  carry(bone: number, point: Vector3, out = new Vector3()) {
    const d = this.data, k = bone * 8;
    return out.copy(point).multiplyScalar(d[k + 7]).applyQuaternion(this.temp.set(d[k], d[k + 1], d[k + 2], d[k + 3])).add(this.spot.set(d[k + 4], d[k + 5], d[k + 6]));
  }
  private readonly temp = new Quaternion();
}
