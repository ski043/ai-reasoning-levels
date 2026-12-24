import * as THREE from "three";
import type { SuiteTextureSet } from "./textures";

export interface InteractivesHandle {
  group: THREE.Group;
  interactiveMeshes: THREE.Object3D[];
  setSwitchState: (lightsOn: boolean) => void;
  pressRedButton: () => void;
  update: (
    elapsed: number,
    dt: number,
    lightsOn: boolean,
    miracleIntensity: number
  ) => void;
}

export function buildInteractives(
  textures: SuiteTextureSet
): InteractivesHandle {
  const group = new THREE.Group();
  group.name = "SuiteInteractives";
  const interactiveMeshes: THREE.Object3D[] = [];

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe0b557,
    roughness: 0.22,
    metalness: 0.9,
  });

  const darkBrassMat = new THREE.MeshStandardMaterial({
    color: 0x8f6b29,
    roughness: 0.38,
    metalness: 0.82,
  });

  const walnutMat = new THREE.MeshStandardMaterial({
    map: textures.walnutMap,
    bumpMap: textures.walnutBump,
    bumpScale: 0.02,
    roughness: 0.42,
    metalness: 0.08,
  });

  // =========================================================================
  // 1. WORKING VINTAGE BRASS WALL LIGHT SWITCH (beside South entrance door!)
  // =========================================================================
  const switchGroup = new THREE.Group();
  switchGroup.position.set(-0.42, 1.38, 4.188);
  // Faces -Z (into the suite)

  const wallPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.22, 0.022),
    brassMat
  );
  wallPlate.castShadow = true;
  switchGroup.add(wallPlate);

  // Decorative recessed inner plate
  const innerPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.16, 0.028),
    darkBrassMat
  );
  switchGroup.add(innerPlate);

  // Two brass plate screws
  for (const sy of [-0.082, 0.082]) {
    const screw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.014, 8),
      brassMat
    );
    screw.rotation.x = Math.PI / 2;
    screw.position.set(0, sy, -0.014);
    switchGroup.add(screw);
  }

  // Tiny warm amber pilot jewel so guests can easily locate the switch even when lights are OFF!
  const pilotMat = new THREE.MeshStandardMaterial({
    color: 0xffc864,
    emissive: new THREE.Color(0xff9c2a),
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const pilotJewel = new THREE.Mesh(
    new THREE.SphereGeometry(0.012, 10, 10),
    pilotMat
  );
  pilotJewel.position.set(0, 0.056, -0.016);
  switchGroup.add(pilotJewel);

  // Animated Physical Brass Toggle Lever!
  const leverPivot = new THREE.Group();
  leverPivot.position.set(0, -0.008, -0.014);

  const leverStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.011, 0.058, 10),
    brassMat
  );
  leverStem.rotation.x = Math.PI / 2;
  leverStem.position.z = -0.028;
  leverPivot.add(leverStem);

  const leverTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.015, 10, 10),
    brassMat
  );
  leverTip.position.z = -0.058;
  leverPivot.add(leverTip);
  switchGroup.add(leverPivot);

  // Generous clickable hit box around the light switch
  const switchHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.36, 0.16),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  switchHit.position.set(0, 0, -0.04);
  switchHit.userData = {
    interactiveId: "lightSwitch",
    label: "Brass Light Switch · Click to toggle lights (or press L)",
  };
  switchGroup.add(switchHit);
  interactiveMeshes.push(switchHit);
  group.add(switchGroup);

  // =========================================================================
  // 2. ORNATE WALNUT & BRASS PEDESTAL WITH THE GLOSSY RED BUTTON!
  //    Center-North hero position: (X = +0.34, Z = -1.55)
  // =========================================================================
  const pedGroup = new THREE.Group();
  pedGroup.position.set(0.34, 0, -1.55);

  // Octagonal stepped walnut & brass base
  const baseLower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.32, 0.09, 8),
    walnutMat
  );
  baseLower.position.y = 0.045;
  baseLower.castShadow = true;
  baseLower.receiveShadow = true;
  pedGroup.add(baseLower);

  const baseRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.25, 0.05, 16),
    brassMat
  );
  baseRing.position.y = 0.115;
  pedGroup.add(baseRing);

  // Fluted walnut pedestal column
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.145, 0.72, 16),
    walnutMat
  );
  column.position.y = 0.5;
  column.castShadow = true;
  pedGroup.add(column);

  // Upper turned brass collar
  const topCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.14, 0.08, 16),
    brassMat
  );
  topCollar.position.y = 0.89;
  pedGroup.add(topCollar);

  // Angled Horologist's Console Top facing toward the guest (+Z)
  const consoleTop = new THREE.Group();
  consoleTop.position.set(0, 0.96, 0);
  consoleTop.rotation.x = 0.24;

  const consoleBox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.25, 0.08, 16),
    walnutMat
  );
  consoleBox.castShadow = true;
  consoleTop.add(consoleBox);

  // Protective Brushed-Brass Bezel Ring around the Red Button
  const bezelRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.135, 0.022, 12, 28),
    brassMat
  );
  bezelRing.rotation.x = Math.PI / 2;
  bezelRing.position.y = 0.048;
  consoleTop.add(bezelRing);

  // THE GLOSSY RUBY-RED DOME BUTTON!
  const buttonCapMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc1424,
    emissive: new THREE.Color(0xc80d1c),
    emissiveIntensity: 0.75,
    roughness: 0.1,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const buttonPlunger = new THREE.Group();
  buttonPlunger.position.y = 0.048;

  const buttonCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.112, 0.116, 0.055, 24),
    buttonCapMat
  );
  buttonCylinder.position.y = 0.025;
  buttonPlunger.add(buttonCylinder);

  const buttonDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.112, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
    buttonCapMat
  );
  buttonDome.scale.y = 0.52;
  buttonDome.position.y = 0.05;
  buttonPlunger.add(buttonDome);
  consoleTop.add(buttonPlunger);

  // Subtle ruby point light casting a jewel-like glow on the brass bezel
  const redButtonLight = new THREE.PointLight(0xff2838, 0.65, 2.2, 2.0);
  redButtonLight.position.set(0, 0.18, 0);
  consoleTop.add(redButtonLight);

  // Engraved Brass Nameplate mounted cleanly on the front of the pedestal (zero clipping!)
  const plaqueFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.135, 0.022),
    darkBrassMat
  );
  plaqueFrame.position.set(0, 0.72, 0.155);
  pedGroup.add(plaqueFrame);

  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.295, 0.112),
    new THREE.MeshStandardMaterial({
      map: textures.buttonPlaqueMap,
      roughness: 0.28,
      metalness: 0.65,
    })
  );
  plaque.position.set(0, 0.72, 0.168);
  pedGroup.add(plaque);

  // Generous clickable hit volume over the Red Button console
  const buttonHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.42, 16),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  buttonHit.position.set(0, 0.12, 0);
  buttonHit.userData = {
    interactiveId: "redButton",
    label: "The Red Button · Press for Christmas Miracle (repeatable!)",
  };
  consoleTop.add(buttonHit);
  interactiveMeshes.push(buttonHit);

  pedGroup.add(consoleTop);
  group.add(pedGroup);

  // =========================================================================
  // 3. INDOOR MAGICAL SNOWFALL & GOLDEN FIREFLIES (for Red Button Surprise!)
  // =========================================================================
  const magicCount = 320;
  const magicPos = new Float32Array(magicCount * 3);
  const magicColors = new Float32Array(magicCount * 3);
  const magicVelY = new Float32Array(magicCount);
  const magicPhase = new Float32Array(magicCount);

  for (let i = 0; i < magicCount; i++) {
    magicPos[i * 3] = (Math.random() - 0.5) * 7.6;
    magicPos[i * 3 + 1] = 0.2 + Math.random() * 4.0;
    magicPos[i * 3 + 2] = (Math.random() - 0.5) * 7.6;
    magicVelY[i] = 0.35 + Math.random() * 0.55;
    magicPhase[i] = Math.random() * Math.PI * 2;

    const isGold = i % 3 === 0;
    magicColors[i * 3] = isGold ? 1.0 : 0.9;
    magicColors[i * 3 + 1] = isGold ? 0.84 : 0.96;
    magicColors[i * 3 + 2] = isGold ? 0.42 : 1.0;
  }

  const magicGeo = new THREE.BufferGeometry();
  magicGeo.setAttribute("position", new THREE.BufferAttribute(magicPos, 3));
  magicGeo.setAttribute("color", new THREE.BufferAttribute(magicColors, 3));
  const magicMat = new THREE.PointsMaterial({
    map: textures.snowflakeMap,
    size: 0.11,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const magicSnow = new THREE.Points(magicGeo, magicMat);
  magicSnow.visible = false;
  group.add(magicSnow);

  let targetLeverAngle = -0.52; // UP = Lights ON
  let currentLeverAngle = -0.52;
  let buttonDepression = 0; // 0 = up, 1 = pressed down

  const setSwitchState = (lightsOn: boolean) => {
    targetLeverAngle = lightsOn ? -0.52 : 0.52;
    switchHit.userData.label = lightsOn
      ? "Brass Light Switch · Click to turn lights OFF (or press L)"
      : "Brass Light Switch · Click to turn lights ON (or press L)";
  };

  const pressRedButton = () => {
    buttonDepression = 1.0;
  };

  const update = (
    elapsed: number,
    dt: number,
    lightsOn: boolean,
    miracleIntensity: number
  ) => {
    // 1. Smoothly snap the physical brass light-switch lever
    currentLeverAngle +=
      (targetLeverAngle - currentLeverAngle) * Math.min(1, dt * 18);
    leverPivot.rotation.x = currentLeverAngle;
    pilotMat.emissiveIntensity = lightsOn
      ? 1.6
      : 0.85 + Math.sin(elapsed * 2.8) * 0.3;

    // 2. Smoothly spring the Red Button plunger back up after depression
    if (buttonDepression > 0) {
      buttonDepression = Math.max(0, buttonDepression - dt * 2.4);
    }
    const depressedOffset = Math.max(buttonDepression * 0.036, miracleIntensity * 0.014);
    buttonPlunger.position.y = 0.048 - depressedOffset;

    // Inviting ruby glow pulse (intensifies vibrantly during miracle!)
    const pulse = 0.55 + Math.sin(elapsed * 3.1) * 0.25;
    buttonCapMat.emissiveIntensity = pulse + miracleIntensity * 2.2;
    redButtonLight.intensity = 0.55 + pulse * 0.35 + miracleIntensity * 2.4;

    // 3. Animate Indoor Magical Snowfall & Golden Sparkles during miracle!
    if (miracleIntensity > 0.01) {
      magicSnow.visible = true;
      magicMat.opacity = Math.min(0.95, miracleIntensity * 1.15);
      const attr = magicGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < magicCount; i++) {
        let x = attr.getX(i);
        let y = attr.getY(i);
        let z = attr.getZ(i);
        const ph = magicPhase[i];
        y -= magicVelY[i] * dt;
        // Gentle golden snowglobe swirl around center of room
        x += Math.sin(elapsed * 1.6 + ph) * 0.35 * dt;
        z += Math.cos(elapsed * 1.4 + ph) * 0.35 * dt;
        if (y < 0.08) {
          y = 3.9 + (i % 7) * 0.08;
          x = Math.cos(ph * 3 + elapsed) * (0.5 + (i % 19) * 0.18);
          z = Math.sin(ph * 3 + elapsed) * (0.5 + (i % 17) * 0.18);
        }
        attr.setXYZ(i, x, y, z);
      }
      attr.needsUpdate = true;
    } else {
      magicSnow.visible = false;
      magicMat.opacity = 0;
    }
  };

  return {
    group,
    interactiveMeshes,
    setSwitchState,
    pressRedButton,
    update,
  };
}
