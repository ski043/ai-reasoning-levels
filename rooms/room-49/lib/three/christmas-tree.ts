import * as THREE from "three";
import type { SuiteTextureSet } from "./textures";

export interface ChristmasTreeHandle {
  group: THREE.Group;
  treeLight: THREE.PointLight;
  interactiveMeshes: THREE.Object3D[];
  triggerTrainWhistleBurst: () => void;
  update: (elapsed: number, dt: number, miracleIntensity: number) => void;
}

export function buildChristmasTree(
  textures: SuiteTextureSet
): ChristmasTreeHandle {
  const group = new THREE.Group();
  group.name = "ChristmasTreeAndTrain";
  // Northwest alcove between the arched bay window and stone fireplace
  group.position.set(-2.68, 0, -2.78);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe0b454,
    roughness: 0.24,
    metalness: 0.88,
  });

  // 1. Woven Crimson-Gold Tree Skirt + Natural Trunk
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x7c1620,
    roughness: 0.85,
  });
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.94, 0.055, 24),
    skirtMat
  );
  skirt.position.y = 0.028;
  skirt.receiveShadow = true;
  group.add(skirt);

  const skirtTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.92, 0.02, 8, 32),
    brassMat
  );
  skirtTrim.rotation.x = Math.PI / 2;
  skirtTrim.position.y = 0.03;
  group.add(skirtTrim);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.14, 0.65, 10),
    new THREE.MeshStandardMaterial({ color: 0x3f2514, roughness: 0.95 })
  );
  trunk.position.y = 0.32;
  trunk.castShadow = true;
  group.add(trunk);

  // 2. Sculpted Multi-Tiered Snow-Frosted Nordmann Fir (9 organic bough tiers!)
  const firMatDeep = new THREE.MeshStandardMaterial({
    color: 0x133c25,
    roughness: 0.84,
    metalness: 0.03,
  });
  const firMatMid = new THREE.MeshStandardMaterial({
    color: 0x1a4c2f,
    roughness: 0.82,
    metalness: 0.03,
  });
  const snowTipMat = new THREE.MeshStandardMaterial({
    color: 0xeaf2fb,
    roughness: 0.72,
    metalness: 0.04,
  });

  const tiers = 9;
  for (let t = 0; t < tiers; t++) {
    const frac = t / (tiers - 1); // 0 bottom -> 1 top
    const radius = 0.98 * (1 - frac * 0.8) + 0.08;
    const height = 0.56 * (1 - frac * 0.38);
    const y = 0.66 + frac * 2.15;
    const boughs = Math.max(5, 10 - Math.floor(frac * 4));

    const tierGroup = new THREE.Group();
    tierGroup.position.y = y;
    tierGroup.rotation.y = t * 0.72;

    // Core scalloped cone
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(radius * 0.92, height, 9),
      t % 2 === 0 ? firMatDeep : firMatMid
    );
    core.castShadow = true;
    core.receiveShadow = true;
    tierGroup.add(core);

    // Individual protruding organic boughs with delicate snow dusting
    for (let b = 0; b < boughs; b++) {
      const ang = (b / boughs) * Math.PI * 2 + (t % 2) * 0.3;
      const bough = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.36, radius * 0.88, 6),
        b % 2 === 0 ? firMatMid : firMatDeep
      );
      bough.position.set(
        Math.cos(ang) * radius * 0.52,
        -height * 0.24,
        Math.sin(ang) * radius * 0.52
      );
      bough.rotation.z = -Math.PI * 0.36;
      bough.rotation.y = -ang;
      bough.castShadow = true;
      tierGroup.add(bough);

      // Delicate frosted snow dusting hugging the top of outer pine boughs
      if (b % 2 === 0) {
        const frost = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.15, 8, 6),
          snowTipMat
        );
        frost.scale.set(1.15, 0.28, 0.85);
        frost.position.set(
          Math.cos(ang) * radius * 0.82,
          -height * 0.22,
          Math.sin(ang) * radius * 0.82
        );
        frost.rotation.y = -ang;
        tierGroup.add(frost);
      }
    }

    group.add(tierGroup);
  }

  // 3. Hand-Blown Glossy Glass Ornaments (44 baubles)
  const ornamentMats = [
    new THREE.MeshPhysicalMaterial({
      color: 0xb81422,
      roughness: 0.12,
      metalness: 0.72,
      clearcoat: 1.0,
    }),
    new THREE.MeshPhysicalMaterial({
      color: 0xe6be5c,
      roughness: 0.14,
      metalness: 0.88,
      clearcoat: 0.9,
    }),
    new THREE.MeshPhysicalMaterial({
      color: 0x1e4c92,
      roughness: 0.15,
      metalness: 0.65,
      clearcoat: 1.0,
    }),
    new THREE.MeshPhysicalMaterial({
      color: 0x208452,
      roughness: 0.15,
      metalness: 0.68,
      clearcoat: 1.0,
    }),
  ];
  const baubleGeo = new THREE.SphereGeometry(0.058, 12, 12);
  for (let i = 0; i < 44; i++) {
    const frac = 0.06 + (i / 44) * 0.84;
    const r = (0.98 * (1 - frac * 0.78) + 0.08) * 0.92;
    const ang = i * 2.39996; // Golden angle distribution!
    const y = 0.54 + frac * 2.18;
    const bauble = new THREE.Mesh(
      baubleGeo,
      ornamentMats[i % ornamentMats.length]
    );
    bauble.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
    group.add(bauble);
  }

  // 4. Draped Golden Tinsel Garland (helical catenary ribbon)
  const garlandPts: THREE.Vector3[] = [];
  const gSteps = 90;
  for (let i = 0; i <= gSteps; i++) {
    const frac = i / gSteps;
    const ang = frac * Math.PI * 10;
    const r = (0.96 * (1 - frac * 0.82) + 0.1) * 0.94;
    const droop = Math.sin(frac * Math.PI * 20) * 0.04;
    const y = 0.52 + frac * 2.22 + droop;
    garlandPts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
  }
  const garlandCurve = new THREE.CatmullRomCurve3(garlandPts);
  const garlandMesh = new THREE.Mesh(
    new THREE.TubeGeometry(garlandCurve, 120, 0.015, 6, false),
    brassMat
  );
  group.add(garlandMesh);

  // 5. 110 InstancedMesh Twinkling Fairy Lights (animated wave during Red Button miracle!)
  const bulbCount = 110;
  const bulbGeo = new THREE.SphereGeometry(0.025, 8, 8);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbCount);
  const bulbMeta: Array<{ yFrac: number; angle: number; phase: number; pos: THREE.Vector3 }> = [];
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  for (let i = 0; i < bulbCount; i++) {
    const frac = 0.03 + (i / bulbCount) * 0.9;
    const r = (0.98 * (1 - frac * 0.82) + 0.09) * 0.96;
    const ang = i * 2.39996 + 0.5;
    const y = 0.5 + frac * 2.28;
    const pos = new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
    bulbMeta.push({ yFrac: frac, angle: ang, phase: (i * 1.37) % (Math.PI * 2), pos });
    dummy.position.copy(pos);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);
    bulbInst.setColorAt(i, tmpColor.setHex(0xffdf90));
  }
  group.add(bulbInst);

  // 6. Radiant Rotating Brass-and-Crystal Bethlehem Star Topper!
  const starGroup = new THREE.Group();
  starGroup.position.set(0, 3.04, 0);
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffdf80,
    emissive: 0xffbe42,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.85,
  });
  const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), starMat);
  starGroup.add(starCore);
  for (let k = 0; k < 4; k++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.34, 4), starMat);
    spike.rotation.z = (k * Math.PI) / 2;
    spike.position.set(
      -Math.sin((k * Math.PI) / 2) * 0.12,
      Math.cos((k * Math.PI) / 2) * 0.12,
      0
    );
    starGroup.add(spike);
  }
  const starHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSpriteMap,
      color: 0xffe08a,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  starHalo.scale.set(0.95, 0.95, 1);
  starGroup.add(starHalo);
  group.add(starGroup);

  // Warm Christmas tree fairy-light PointLight
  const treeLight = new THREE.PointLight(0xffcf78, 2.2, 6.2, 1.6);
  treeLight.position.set(0.35, 1.75, 0.45);
  group.add(treeLight);

  // 7. Wrapped Holiday Gifts around the tree skirt
  const giftSpecs: Array<[number, number, number, number, number, number, number]> = [
    [-0.58, 0.14, 0.42, 0.32, 0.24, 0.28, 0.4],
    [-0.22, 0.11, 0.65, 0.26, 0.18, 0.26, -0.2],
    [0.54, 0.16, -0.34, 0.34, 0.28, 0.3, 0.8],
    [-0.52, 0.12, -0.42, 0.28, 0.2, 0.24, -0.5],
    [0.14, 0.1, -0.62, 0.24, 0.16, 0.28, 0.2],
  ];
  giftSpecs.forEach(([gx, gy, gz, w, h, d, ry], idx) => {
    const gWrap = new THREE.Group();
    gWrap.position.set(gx, gy, gz);
    gWrap.rotation.y = ry;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({
        map: textures.giftWrapMaps[idx % textures.giftWrapMaps.length],
        roughness: 0.45,
      })
    );
    box.castShadow = true;
    box.receiveShadow = true;
    gWrap.add(box);

    // Crossed satin ribbons
    const ribA = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.036),
      brassMat
    );
    const ribB = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, h + 0.012, d + 0.012),
      brassMat
    );
    gWrap.add(ribA, ribB);
    group.add(gWrap);
  });

  // 8. SPECIAL AUTOMATON GIFT BOX (pops open during Red Button miracle to reveal spinning golden snowglobe!)
  const magicGift = new THREE.Group();
  magicGift.position.set(0.54, 0.04, 0.66);
  magicGift.rotation.y = 0.65;

  const magicBoxMat = new THREE.MeshStandardMaterial({
    map: textures.giftWrapMaps[0],
    roughness: 0.35,
  });
  const magicBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.26, 0.4),
    magicBoxMat
  );
  magicBase.position.y = 0.13;
  magicBase.castShadow = true;
  magicGift.add(magicBase);

  // Hinged lid pivot at the back edge of the gift box
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.26, -0.2);
  const lidMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.43, 0.065, 0.43),
    magicBoxMat
  );
  lidMesh.position.set(0, 0.032, 0.2);
  lidPivot.add(lidMesh);
  const lidBow = new THREE.Mesh(
    new THREE.TorusKnotGeometry(0.06, 0.017, 28, 6),
    brassMat
  );
  lidBow.position.set(0, 0.095, 0.2);
  lidPivot.add(lidBow);
  magicGift.add(lidPivot);

  // Rising spinning miniature golden Snowglobe inside the automaton gift!
  const snowglobeGroup = new THREE.Group();
  snowglobeGroup.position.set(0, 0.12, 0);
  const sgPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.11, 0.07, 14),
    brassMat
  );
  snowglobeGroup.add(sgPedestal);
  const sgGlass = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 18, 18),
    new THREE.MeshPhysicalMaterial({
      color: 0xdff5ff,
      transparent: true,
      opacity: 0.48,
      roughness: 0.05,
      metalness: 0.1,
    })
  );
  sgGlass.position.y = 0.16;
  snowglobeGroup.add(sgGlass);
  const sgMiniStar = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.072, 0),
    new THREE.MeshBasicMaterial({ color: 0xffe482 })
  );
  sgMiniStar.position.y = 0.16;
  snowglobeGroup.add(sgMiniStar);
  const sgGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSpriteMap,
      color: 0xffdf7a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  sgGlow.position.y = 0.17;
  sgGlow.scale.set(0.85, 0.85, 1);
  snowglobeGroup.add(sgGlow);
  magicGift.add(snowglobeGroup);
  group.add(magicGift);

  // 9. MINIATURE BRASS CHRISTMAS STEAM TRAIN CIRCLING THE TREE!
  const trackRadius = 1.16;
  const trackGroup = new THREE.Group();
  const tieMat = new THREE.MeshStandardMaterial({ color: 0x4b2e19, roughness: 0.85 });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xb9b09e,
    roughness: 0.3,
    metalness: 0.85,
  });

  // Wooden sleepers around the circle
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.016, 0.04), tieMat);
    tie.position.set(Math.cos(a) * trackRadius, 0.008, Math.sin(a) * trackRadius);
    tie.rotation.y = -a;
    trackGroup.add(tie);
  }
  for (const dr of [-0.055, 0.055]) {
    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(trackRadius + dr, 0.008, 6, 64),
      railMat
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.y = 0.022;
    trackGroup.add(rail);
  }
  group.add(trackGroup);

  // Train Cars (Locomotive + Passenger Coach + Gift Caboose)
  const trainCarMatRed = new THREE.MeshStandardMaterial({
    color: 0x9b1822,
    roughness: 0.32,
    metalness: 0.25,
  });
  const trainCarMatGreen = new THREE.MeshStandardMaterial({
    color: 0x1a4d32,
    roughness: 0.35,
    metalness: 0.2,
  });
  const darkIron = new THREE.MeshStandardMaterial({
    color: 0x1b1c1f,
    roughness: 0.45,
    metalness: 0.72,
  });
  const warmWinMat = new THREE.MeshBasicMaterial({ color: 0xffd97d });

  const buildCar = (kind: "loco" | "coach" | "caboose"): THREE.Group => {
    const car = new THREE.Group();
    if (kind === "loco") {
      const boiler = new THREE.Mesh(
        new THREE.CylinderGeometry(0.058, 0.06, 0.22, 12),
        darkIron
      );
      boiler.rotation.x = Math.PI / 2;
      boiler.position.set(0, 0.095, 0.05);
      car.add(boiler);

      const brassBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.063, 0.063, 0.03, 12),
        brassMat
      );
      brassBand.rotation.x = Math.PI / 2;
      brassBand.position.set(0, 0.095, 0.11);
      car.add(brassBand);

      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.018, 0.1, 8),
        brassMat
      );
      stack.position.set(0, 0.17, 0.12);
      car.add(stack);

      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(0.13, 0.14, 0.11),
        trainCarMatRed
      );
      cab.position.set(0, 0.12, -0.09);
      car.add(cab);

      const headlamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 8, 8),
        warmWinMat
      );
      headlamp.position.set(0, 0.1, 0.168);
      car.add(headlamp);

      const headGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glowSpriteMap,
          color: 0xffe290,
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      headGlow.scale.set(0.28, 0.28, 1);
      headGlow.position.set(0, 0.1, 0.19);
      car.add(headGlow);
    } else if (kind === "coach") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.12, 0.25),
        trainCarMatGreen
      );
      body.position.y = 0.095;
      car.add(body);
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(0.135, 0.025, 0.27),
        brassMat
      );
      roof.position.y = 0.165;
      car.add(roof);
      for (const wz of [-0.06, 0, 0.06]) {
        for (const wx of [-0.062, 0.062]) {
          const w = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.045), warmWinMat);
          w.position.set(wx, 0.105, wz);
          w.rotation.y = wx > 0 ? Math.PI / 2 : -Math.PI / 2;
          car.add(w);
        }
      }
    } else {
      const flat = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.04, 0.22),
        trainCarMatRed
      );
      flat.position.y = 0.055;
      car.add(flat);
      const miniGift = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 0.085, 0.085),
        brassMat
      );
      miniGift.position.set(0, 0.115, 0.02);
      car.add(miniGift);
    }

    // Tiny wheels
    for (const wz of [-0.07, 0.07]) {
      for (const wx of [-0.058, 0.058]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.024, 0.024, 0.014, 10),
          brassMat
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.036, wz);
        car.add(wheel);
      }
    }
    return car;
  };

  const loco = buildCar("loco");
  const coach = buildCar("coach");
  const caboose = buildCar("caboose");
  group.add(loco, coach, caboose);

  // Steam puffs rising from the miniature locomotive smokestack!
  const steamPuffs: Array<{ mesh: THREE.Mesh; life: number }> = [];
  const puffGeo = new THREE.SphereGeometry(0.032, 8, 8);
  const puffMat = new THREE.MeshBasicMaterial({
    color: 0xf4f7fc,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(puffGeo, puffMat.clone());
    m.visible = false;
    group.add(m);
    steamPuffs.push({ mesh: m, life: i / 10 });
  }

  // Clickable hit volume for the tree & miniature train!
  const trainHit = new THREE.Mesh(
    new THREE.CylinderGeometry(1.22, 1.28, 0.45, 16),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  trainHit.position.y = 0.22;
  trainHit.userData = {
    interactiveId: "train",
    label: "Miniature Christmas Train · Click to blow steam whistle",
  };
  group.add(trainHit);

  let trainAngle = 0.6;
  let whistleBoost = 0;

  const triggerTrainWhistleBurst = () => {
    whistleBoost = 1.0;
  };

  const update = (elapsed: number, dt: number, miracleIntensity: number) => {
    if (whistleBoost > 0) {
      whistleBoost = Math.max(0, whistleBoost - dt * 0.55);
    }

    // 1. Rotate Bethlehem Star topper + flare during miracle
    starGroup.rotation.y = elapsed * (0.65 + miracleIntensity * 2.2);
    starMat.emissiveIntensity = 1.45 + Math.sin(elapsed * 3.0) * 0.25 + miracleIntensity * 2.0;
    const haloScale = 0.92 + Math.sin(elapsed * 3.2) * 0.12 + miracleIntensity * 0.9;
    starHalo.scale.set(haloScale, haloScale, 1);

    // 2. Twinkling fairy lights (warm golden normally -> cascading festive wave during miracle!)
    for (let i = 0; i < bulbCount; i++) {
      const m = bulbMeta[i];
      if (miracleIntensity > 0.04) {
        const wave = Math.sin(m.yFrac * 12 - elapsed * 6.5 + m.angle) * 0.5 + 0.5;
        const hue = (0.08 + m.yFrac * 0.42 + elapsed * 0.25) % 1;
        tmpColor.setHSL(hue, 0.85, 0.58 + wave * 0.32);
        const sc = 1.0 + miracleIntensity * (0.55 * wave);
        dummy.position.copy(m.pos);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        bulbInst.setMatrixAt(i, dummy.matrix);
      } else {
        const tw = 0.55 + 0.45 * Math.sin(elapsed * 2.8 + m.phase);
        // Warm amber-champagne bulbs with occasional ruby accent
        if (i % 7 === 0) {
          tmpColor.setRGB(0.95 * tw + 0.05, 0.26 * tw, 0.22 * tw);
        } else {
          tmpColor.setRGB(1.0, 0.78 * tw + 0.12, 0.42 * tw + 0.08);
        }
      }
      bulbInst.setColorAt(i, tmpColor);
    }
    bulbInst.instanceColor!.needsUpdate = true;
    if (miracleIntensity > 0.04) {
      bulbInst.instanceMatrix.needsUpdate = true;
    }

    treeLight.intensity =
      2.1 + Math.sin(elapsed * 2.4) * 0.22 + miracleIntensity * 2.6;

    // 3. Automaton Surprise Gift Box opens smoothly during Red Button miracle!
    lidPivot.rotation.x = -miracleIntensity * 1.95;
    snowglobeGroup.position.y = 0.1 + miracleIntensity * 0.28;
    snowglobeGroup.rotation.y = elapsed * (1.2 + miracleIntensity * 4.5);
    (sgGlow.material as THREE.SpriteMaterial).opacity = miracleIntensity * 0.85;

    // 4. Advance Miniature Brass Steam Train smoothly around the circular track
    const angularSpeed = 0.48 + miracleIntensity * 0.78 + whistleBoost * 0.55;
    trainAngle += dt * angularSpeed;

    const placeCar = (car: THREE.Group, angleOffset: number) => {
      const a = trainAngle - angleOffset;
      car.position.set(Math.cos(a) * trackRadius, 0.01, Math.sin(a) * trackRadius);
      // Tangent direction along increasing angle
      car.rotation.y = -a;
    };
    placeCar(loco, 0);
    placeCar(coach, 0.27);
    placeCar(caboose, 0.52);

    // Animate miniature steam puffs
    const steamActivity = 0.35 + miracleIntensity * 0.9 + whistleBoost * 1.2;
    const stackWorldX = Math.cos(trainAngle + 0.08) * trackRadius;
    const stackWorldZ = Math.sin(trainAngle + 0.08) * trackRadius;
    for (let i = 0; i < steamPuffs.length; i++) {
      const p = steamPuffs[i];
      p.life += dt * (0.75 + steamActivity * 0.4);
      if (p.life >= 1) {
        p.life = 0;
        p.mesh.position.set(stackWorldX, 0.24, stackWorldZ);
      }
      p.mesh.visible = true;
      p.mesh.position.y += dt * 0.45;
      p.mesh.position.x += Math.sin(elapsed * 3 + i) * dt * 0.05;
      const sc = 0.55 + p.life * (1.3 + steamActivity * 0.6);
      p.mesh.scale.setScalar(sc);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(p.life * Math.PI) * Math.min(0.65, 0.35 * steamActivity);
    }
  };

  return {
    group,
    treeLight,
    interactiveMeshes: [trainHit],
    triggerTrainWhistleBurst,
    update,
  };
}
