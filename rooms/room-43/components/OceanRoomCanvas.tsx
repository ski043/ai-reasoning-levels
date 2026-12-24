"use client";

import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import * as THREE from "three";
import { createCabinScene, InteractiveTargetId } from "./room/cabinScene";
import { createOceanScene } from "./room/oceanScene";
import { SoundEngine } from "./room/audio";

export type ViewPreset = "overview" | "dome" | "console" | "desk";

export interface OceanRoomHandle {
  toggleLights: () => void;
  pressRedButton: () => void;
  goToPreset: (preset: ViewPreset) => void;
  setMuted: (muted: boolean) => void;
}

interface OceanRoomCanvasProps {
  lightsOn: boolean;
  onLightsChange: (on: boolean) => void;
  onSurpriseStateChange: (active: boolean, variant: number) => void;
  onOpenBooking: () => void;
  muted: boolean;
}

const PRESETS: Record<ViewPreset, { pos: [number, number, number]; yaw: number; pitch: number }> = {
  overview: { pos: [0.0, 1.72, 2.75], yaw: 0.0, pitch: -0.02 },
  dome: { pos: [0.0, 1.8, -1.35], yaw: 0.0, pitch: 0.04 },
  console: { pos: [0.35, 1.52, -1.45], yaw: 0.14, pitch: -0.32 },
  desk: { pos: [1.1, 1.65, 2.1], yaw: -1.15, pitch: -0.18 },
};

const HOVER_LABELS: Record<InteractiveTargetId, string> = {
  "light-switch": "Brass Light Switch — Toggle Cabin Lights",
  "red-button": "Red Button — Trigger Abyssal Sonar Lure",
  "booking-desk": "Concierge Desk — View Availability & Book",
};

export const OceanRoomCanvas = forwardRef<OceanRoomHandle, OceanRoomCanvasProps>(
  function OceanRoomCanvas(
    { lightsOn, onLightsChange, onSurpriseStateChange, onOpenBooking, muted },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [hovered, setHovered] = useState<InteractiveTargetId | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    const lightsRef = useRef(lightsOn);
    lightsRef.current = lightsOn;

    const callbacksRef = useRef({ onLightsChange, onSurpriseStateChange, onOpenBooking });
    callbacksRef.current = { onLightsChange, onSurpriseStateChange, onOpenBooking };

    const controllerRef = useRef<{
      toggleLights: () => void;
      pressRedButton: () => void;
      goToPreset: (preset: ViewPreset) => void;
      setMuted: (m: boolean) => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      toggleLights: () => controllerRef.current?.toggleLights(),
      pressRedButton: () => controllerRef.current?.pressRedButton(),
      goToPreset: (preset: ViewPreset) => controllerRef.current?.goToPreset(preset),
      setMuted: (m: boolean) => controllerRef.current?.setMuted(m),
    }));

    useEffect(() => {
      controllerRef.current?.setMuted(muted);
    }, [muted]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          powerPreference: "high-performance",
        });
      } catch {
        setWebglError("WebGL could not be initialized in this browser.");
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(container.clientWidth, container.clientHeight);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.innerHTML = "";
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x020c14);
      scene.fog = new THREE.FogExp2(0x02121e, 0.022);

      const camera = new THREE.PerspectiveCamera(
        60,
        Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
        0.1,
        120
      );

      const sound = new SoundEngine();
      sound.setMuted(muted);

      const cabin = createCabinScene();
      cabin.setLightsOn(lightsRef.current);
      scene.add(cabin.group);

      const ocean = createOceanScene(() => {
        cabin.setRedButtonPressed(false);
        sound.playHydraulicReset();
        callbacksRef.current.onSurpriseStateChange(false, 0);
      });
      scene.add(ocean.group);

      // Camera navigation state
      const camPos = new THREE.Vector3(...PRESETS.overview.pos);
      const targetPos = camPos.clone();
      let yaw = PRESETS.overview.yaw;
      let pitch = PRESETS.overview.pitch;
      let targetYaw = yaw;
      let targetPitch = pitch;
      let targetFov = 60;

      const keys = new Set<string>();
      const raycaster = new THREE.Raycaster();
      const pointerNDC = new THREE.Vector2();

      let dragging = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let lastPointerX = 0;
      let lastPointerY = 0;
      let dragMoved = false;
      let currentHover: InteractiveTargetId | null = null;

      function doToggleLights() {
        const next = !lightsRef.current;
        lightsRef.current = next;
        cabin.setLightsOn(next);
        sound.playSwitchClick(next);
        callbacksRef.current.onLightsChange(next);
      }

      function doPressRedButton() {
        const res = ocean.triggerSurprise();
        if (res.started) {
          cabin.setRedButtonPressed(true);
          sound.playRedButtonSurprise(res.variant);
          callbacksRef.current.onSurpriseStateChange(true, res.variant);
        }
      }

      function doGoToPreset(preset: ViewPreset) {
        const p = PRESETS[preset];
        targetPos.set(...p.pos);
        targetYaw = p.yaw;
        targetPitch = p.pitch;
      }

      controllerRef.current = {
        toggleLights: doToggleLights,
        pressRedButton: doPressRedButton,
        goToPreset: doGoToPreset,
        setMuted: (m: boolean) => sound.setMuted(m),
      };

      function pickInteractive(clientX: number, clientY: number): InteractiveTargetId | null {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNDC, camera);
        const hits = raycaster.intersectObjects(cabin.interactiveMeshes, true);
        if (hits.length > 0) {
          const id = hits[0].object.userData?.interactive as InteractiveTargetId | undefined;
          if (id) return id;
        }
        return null;
      }

      const onPointerDown = (e: PointerEvent) => {
        sound.startAmbience();
        dragging = true;
        dragMoved = false;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        renderer.domElement.setPointerCapture(e.pointerId);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (dragging) {
          const dx = e.clientX - lastPointerX;
          const dy = e.clientY - lastPointerY;
          lastPointerX = e.clientX;
          lastPointerY = e.clientY;
          if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) > 6) {
            dragMoved = true;
          }
          targetYaw += dx * 0.0042;
          targetPitch = Math.max(-0.85, Math.min(0.85, targetPitch + dy * 0.0036));
        } else {
          const hit = pickInteractive(e.clientX, e.clientY);
          if (hit !== currentHover) {
            currentHover = hit;
            cabin.setHovered(hit);
            setHovered(hit);
          }
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (dragging) {
          dragging = false;
          try {
            renderer.domElement.releasePointerCapture(e.pointerId);
          } catch {
            // ignore if pointer capture was already released
          }
          if (!dragMoved) {
            const hit = pickInteractive(e.clientX, e.clientY);
            if (hit === "light-switch") {
              doToggleLights();
            } else if (hit === "red-button") {
              doPressRedButton();
            } else if (hit === "booking-desk") {
              sound.playChime();
              callbacksRef.current.onOpenBooking();
            }
          }
        }
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        targetFov = Math.max(38, Math.min(76, targetFov + e.deltaY * 0.025));
      };

      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        keys.add(e.key.toLowerCase());
      };

      const onKeyUp = (e: KeyboardEvent) => {
        keys.delete(e.key.toLowerCase());
      };

      const onResize = () => {
        if (!container) return;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };

      const canvas = renderer.domElement;
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerUp);
      canvas.addEventListener("wheel", onWheel, { passive: false });
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("resize", onResize);

      let rafId = 0;
      const clock = new THREE.Clock();
      const forwardVec = new THREE.Vector3();
      const rightVec = new THREE.Vector3();

      const animate = () => {
        rafId = requestAnimationFrame(animate);
        const dt = Math.min(0.05, clock.getDelta());
        const elapsed = clock.elapsedTime;

        // WASD / Arrow movement bounded safely inside the bathysphere cabin
        const moveSpeed = 2.6 * dt;
        forwardVec.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw));

        if (keys.has("w") || keys.has("arrowup")) targetPos.addScaledVector(forwardVec, moveSpeed);
        if (keys.has("s") || keys.has("arrowdown")) targetPos.addScaledVector(forwardVec, -moveSpeed);
        if (keys.has("d") || keys.has("arrowright")) targetPos.addScaledVector(rightVec, moveSpeed);
        if (keys.has("a") || keys.has("arrowleft")) targetPos.addScaledVector(rightVec, -moveSpeed);

        // Clamp inside circular cabin and behind the observation console
        const rad = Math.hypot(targetPos.x, targetPos.z);
        if (rad > 3.6) {
          targetPos.x = (targetPos.x / rad) * 3.6;
          targetPos.z = (targetPos.z / rad) * 3.6;
        }
        if (targetPos.z < -2.1) {
          targetPos.z = -2.1;
        }

        // Smooth camera damping
        const damp = Math.min(1, dt * 8);
        camPos.lerp(targetPos, damp);
        yaw += (targetYaw - yaw) * damp;
        pitch += (targetPitch - pitch) * damp;

        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov += (targetFov - camera.fov) * damp;
          camera.updateProjectionMatrix();
        }

        camera.position.copy(camPos);
        camera.rotation.order = "YXZ";
        camera.rotation.y = yaw;
        camera.rotation.x = pitch;

        ocean.update(elapsed, dt);
        cabin.update(elapsed, dt);

        renderer.render(scene, camera);
      };

      animate();

      return () => {
        cancelAnimationFrame(rafId);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("wheel", onWheel);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("resize", onResize);
        cabin.dispose();
        ocean.dispose();
        sound.dispose();
        renderer.dispose();
      };
    }, []);

    if (webglError) {
      return (
        <div className="webgl-fallback">
          <h2>The Bathysphere Suite</h2>
          <p>{webglError}</p>
        </div>
      );
    }

    return (
      <div className="room-canvas-wrap">
        <div
          ref={containerRef}
          className="room-canvas"
          style={{ cursor: hovered ? "pointer" : "grab" }}
        />
        {hovered && (
          <div className="hover-tooltip" role="status">
            {HOVER_LABELS[hovered]}
          </div>
        )}
      </div>
    );
  }
);
