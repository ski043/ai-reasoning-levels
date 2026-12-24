import * as T from "three";
export function express(world: T.Scene) {
  const cars: T.Group[] = [];
  const gold = new T.MeshPhongMaterial({ color: 0xffcc61 }),
    red = new T.MeshPhongMaterial({ color: 0xe71820 }),
    green = new T.MeshPhongMaterial({ color: 0x006450 }),
    black = new T.MeshPhongMaterial({ color: 0x191625 }),
    light = new T.MeshBasicMaterial({ color: 0xfff5be });
  for (let i = 0; i < 5; i++) {
    const car = new T.Group();
    world.add(car);
    cars.push(car);
    const part = (
      m: T.Material,
      g: T.BufferGeometry,
      x: number,
      y: number,
      z: number,
      rx = 0,
      rz = 0,
    ) => {
      const obj = new T.Mesh(g, m);
      obj.position.set(x, y, z);
      obj.rotation.set(rx, 0, rz);
      car.add(obj);
    };
    const block = (
      m: T.Material,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
    ) => part(m, new T.BoxGeometry(w, h, d), x, y, z);
    block(red, 0, 0, 0, 0.67, 0.078, 0.32);
    for (const side of [-1, 1])
      for (const x of [-0.21, 0.21]) {
        part(
          black,
          new T.CylinderGeometry(0.097, 0.097, 0.044, 20),
          x,
          -0.065,
          side * 0.147,
          Math.PI / 2,
        );
        part(
          gold,
          new T.CylinderGeometry(0.048, 0.048, 0.048, 20),
          x,
          -0.065,
          side * 0.15,
          Math.PI / 2,
        );
      }
    if (i === 0) {
      part(
        green,
        new T.CylinderGeometry(0.138, 0.138, 0.446, 24),
        0.086,
        0.166,
        0,
        0,
        Math.PI / 2,
      );
      for (const x of [-0.088, 0.134, 0.294])
        part(
          gold,
          new T.CylinderGeometry(0.145, 0.145, 0.03, 24),
          x,
          0.166,
          0,
          0,
          Math.PI / 2,
        );
      part(light, new T.SphereGeometry(0.077), 0.31, 0.17, 0);
      part(
        black,
        new T.CylinderGeometry(0.09, 0.051, 0.186, 16),
        0.197,
        0.374,
        0,
      );
      part(
        gold,
        new T.CylinderGeometry(0.098, 0.098, 0.038, 16),
        0.197,
        0.47,
        0,
      );
      block(red, -0.22, 0.216, 0, 0.208, 0.374, 0.327);
      block(light, -0.22, 0.284, 0, 0.146, 0.148, 0.332);
      block(black, -0.22, 0.418, 0, 0.28, 0.055, 0.398);
    } else {
      block(i % 2 ? green : red, 0, 0.18, 0, 0.59, 0.31, 0.31);
      for (const x of [-0.2, 0, 0.2])
        block(light, x, 0.214, 0, 0.134, 0.136, 0.316);
      block(gold, 0, 0.09, 0, 0.602, 0.028, 0.33);
      block(black, 0, 0.36, 0, 0.63, 0.06, 0.368);
      block(black, 0, 0.4, 0, 0.58, 0.04, 0.29);
    }
  }
  const curve = new T.CatmullRomCurve3(
    [
      [-1.8, 1.8, -3.56],
      [0, 2.04, -3.36],
      [0.45, 1.48, -1.47],
      [0, 1.38, 0.29],
      [-1.26, 1.72, 0.31],
      [-1.87, 2.27, -1.51],
      [-0.37, 2.76, -2.67],
      [1.22, 2.54, 0.1],
      [0, 2.55, 1.26],
      [-1.82, 2.32, 0.26],
      [-2, 2.6, -3.11],
      [0, 2.86, -3.88],
    ].map((p) => new T.Vector3(...p)),
  );
  const distance = curve.getLength();
  return (age: number) => {
    cars.forEach((car, i) => {
      const t = (age * 3.36 - i * 0.724) / distance;
      car.visible = t > 0 && t < 1;
      if (!car.visible) return;
      car.position.copy(curve.getPointAt(t));
      const tangent = curve.getTangentAt(t);
      car.rotation.set(
        0,
        Math.atan2(-tangent.z, tangent.x),
        Math.asin(tangent.y),
        "YXZ",
      );
      car.scale.setScalar(Math.min(1, t * 17, (1 - t) * 17));
    });
  };
}
