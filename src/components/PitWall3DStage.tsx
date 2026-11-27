import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Box, EyeOff, Pause, Play, Radio, RotateCcw } from 'lucide-react';
import type { TelemetryCarCallout } from '../lib/f1SubjectPhrases';
import { CircuitTrackTelemetrySvg } from './MotorsportMotifs';

export type PitWall3DMode = 'welcome' | 'dashboard' | 'analyzing' | 'progress';

const PREF_3D_ENABLED_KEY = 'pitwall_3d_enabled';

function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

function createPitFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Carbon-graphite pit-lane surface
  ctx.fillStyle = '#070E1C';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle precision telemetry grid
  ctx.strokeStyle = 'rgba(45, 104, 186, 0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Pit-box stop lines (restrained racing yellow & telemetry cyan)
  ctx.strokeStyle = 'rgba(249, 200, 70, 0.65)';
  ctx.lineWidth = 4;
  ctx.strokeRect(128, 96, 256, 320);

  ctx.strokeStyle = 'rgba(0, 169, 165, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(256, 40);
  ctx.lineTo(256, 472);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function buildProceduralF1Car(accentHex: number): {
  carGroup: THREE.Group;
  wheels: THREE.Object3D[];
  aeroRings: THREE.Mesh[];
} {
  const carGroup = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const aeroRings: THREE.Mesh[] = [];

  const carbonBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0d1b36,
    metalness: 0.68,
    roughness: 0.26,
  });
  const graphiteMat = new THREE.MeshStandardMaterial({
    color: 0x162238,
    metalness: 0.5,
    roughness: 0.42,
  });
  const silverTitaniumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.2,
  });
  const yellowAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf9c846,
    emissive: 0xf9c846,
    emissiveIntensity: 0.22,
    metalness: 0.4,
    roughness: 0.3,
  });
  const cyanTelemetryMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.35,
    metalness: 0.3,
    roughness: 0.25,
  });
  const rubberTyreMat = new THREE.MeshStandardMaterial({
    color: 0x11151f,
    metalness: 0.12,
    roughness: 0.78,
  });

  // 1. Floor & Venturi Underbody Plank
  const floorGeo = new THREE.BoxGeometry(1.42, 0.05, 3.85);
  const floorMesh = new THREE.Mesh(floorGeo, graphiteMat);
  floorMesh.position.set(0, 0.12, 0);
  floorMesh.castShadow = true;
  floorMesh.receiveShadow = true;
  carGroup.add(floorMesh);

  // Floor edge cyan telemetry strips
  for (const side of [-1, 1]) {
    const stripGeo = new THREE.BoxGeometry(0.025, 0.055, 2.5);
    const strip = new THREE.Mesh(stripGeo, cyanTelemetryMat);
    strip.position.set(side * 0.71, 0.125, -0.1);
    carGroup.add(strip);
  }

  // 2. Central Monocoque & Tapered Nosecone
  const chassisGeo = new THREE.BoxGeometry(0.56, 0.34, 2.05);
  const chassis = new THREE.Mesh(chassisGeo, carbonBodyMat);
  chassis.position.set(0, 0.32, -0.15);
  chassis.castShadow = true;
  carGroup.add(chassis);

  const noseGeo = new THREE.ConeGeometry(0.26, 1.35, 4);
  noseGeo.rotateY(Math.PI / 4);
  noseGeo.rotateX(Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, carbonBodyMat);
  nose.scale.set(1.0, 0.58, 1.0);
  nose.position.set(0, 0.24, 1.48);
  nose.castShadow = true;
  carGroup.add(nose);

  // Nose yellow racing stripe
  const noseStripeGeo = new THREE.BoxGeometry(0.12, 0.02, 1.15);
  const noseStripe = new THREE.Mesh(noseStripeGeo, yellowAccentMat);
  noseStripe.position.set(0, 0.35, 1.12);
  noseStripe.rotation.x = 0.09;
  carGroup.add(noseStripe);

  // 3. Sculpted Sidepods & Engine Cover Shark-Fin
  for (const side of [-1, 1]) {
    const podGeo = new THREE.BoxGeometry(0.42, 0.27, 1.65);
    const pod = new THREE.Mesh(podGeo, carbonBodyMat);
    pod.position.set(side * 0.45, 0.27, -0.22);
    pod.castShadow = true;
    carGroup.add(pod);

    const intakeRimGeo = new THREE.BoxGeometry(0.36, 0.21, 0.04);
    const intake = new THREE.Mesh(intakeRimGeo, cyanTelemetryMat);
    intake.position.set(side * 0.45, 0.28, 0.61);
    carGroup.add(intake);
  }

  // Airbox & Engine Cover Spine
  const airboxGeo = new THREE.BoxGeometry(0.28, 0.32, 1.25);
  const airbox = new THREE.Mesh(airboxGeo, carbonBodyMat);
  airbox.position.set(0, 0.56, -0.58);
  airbox.castShadow = true;
  carGroup.add(airbox);

  const sharkFinGeo = new THREE.BoxGeometry(0.03, 0.32, 1.05);
  const sharkFin = new THREE.Mesh(sharkFinGeo, yellowAccentMat);
  sharkFin.position.set(0, 0.66, -1.05);
  carGroup.add(sharkFin);

  // 4. Cockpit & Titanium Halo
  const haloRingGeo = new THREE.TorusGeometry(0.27, 0.025, 12, 28, Math.PI);
  const haloRing = new THREE.Mesh(haloRingGeo, silverTitaniumMat);
  haloRing.rotation.x = Math.PI / 2;
  haloRing.rotation.z = Math.PI;
  haloRing.position.set(0, 0.54, 0.24);
  carGroup.add(haloRing);

  const haloPillarGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10);
  const haloPillar = new THREE.Mesh(haloPillarGeo, silverTitaniumMat);
  haloPillar.position.set(0, 0.46, 0.5);
  haloPillar.rotation.x = -0.35;
  carGroup.add(haloPillar);

  // Driver Helmet inside cockpit
  const helmetGeo = new THREE.SphereGeometry(0.13, 18, 18);
  const helmet = new THREE.Mesh(helmetGeo, yellowAccentMat);
  helmet.position.set(0, 0.5, 0.08);
  carGroup.add(helmet);

  // 5. Multi-Element Front Wing
  const fwMainGeo = new THREE.BoxGeometry(1.66, 0.035, 0.34);
  const fwMain = new THREE.Mesh(fwMainGeo, carbonBodyMat);
  fwMain.position.set(0, 0.11, 2.02);
  fwMain.castShadow = true;
  carGroup.add(fwMain);

  const fwFlapGeo = new THREE.BoxGeometry(1.62, 0.025, 0.18);
  const fwFlap = new THREE.Mesh(fwFlapGeo, yellowAccentMat);
  fwFlap.position.set(0, 0.155, 1.92);
  fwFlap.rotation.x = -0.18;
  carGroup.add(fwFlap);

  for (const side of [-1, 1]) {
    const epGeo = new THREE.BoxGeometry(0.035, 0.24, 0.44);
    const ep = new THREE.Mesh(epGeo, carbonBodyMat);
    ep.position.set(side * 0.83, 0.19, 2.0);
    carGroup.add(ep);
  }

  // 6. Rear Wing & DRS Plane + ERS Telemetry Tail Light
  const rwMainGeo = new THREE.BoxGeometry(1.18, 0.04, 0.28);
  const rwMain = new THREE.Mesh(rwMainGeo, carbonBodyMat);
  rwMain.position.set(0, 0.72, -1.82);
  rwMain.rotation.x = -0.14;
  rwMain.castShadow = true;
  carGroup.add(rwMain);

  const rwDrsGeo = new THREE.BoxGeometry(1.14, 0.03, 0.16);
  const rwDrs = new THREE.Mesh(rwDrsGeo, cyanTelemetryMat);
  rwDrs.position.set(0, 0.81, -1.88);
  rwDrs.rotation.x = -0.28;
  carGroup.add(rwDrs);

  for (const side of [-1, 1]) {
    const rwEpGeo = new THREE.BoxGeometry(0.035, 0.48, 0.42);
    const rwEp = new THREE.Mesh(rwEpGeo, graphiteMat);
    rwEp.position.set(side * 0.59, 0.62, -1.82);
    carGroup.add(rwEp);
  }

  const ersLightGeo = new THREE.BoxGeometry(0.08, 0.09, 0.04);
  const ersLightMat = new THREE.MeshStandardMaterial({
    color: 0xf9c846,
    emissive: 0xf9c846,
    emissiveIntensity: 0.9,
  });
  const ersLight = new THREE.Mesh(ersLightGeo, ersLightMat);
  ersLight.position.set(0, 0.28, -1.94);
  carGroup.add(ersLight);

  // 7. Four Open-Wheel Slick Tyres, Rims & Suspension Wishbones
  const wheelSpecs = [
    { x: -0.78, z: 1.32, width: 0.32, radius: 0.33 },
    { x: 0.78, z: 1.32, width: 0.32, radius: 0.33 },
    { x: -0.82, z: -1.36, width: 0.4, radius: 0.35 },
    { x: 0.82, z: -1.36, width: 0.4, radius: 0.35 },
  ];

  for (const spec of wheelSpecs) {
    const wheelHolder = new THREE.Group();
    wheelHolder.position.set(spec.x, spec.radius, spec.z);

    const tyreGeo = new THREE.CylinderGeometry(spec.radius, spec.radius, spec.width, 28);
    tyreGeo.rotateZ(Math.PI / 2);
    const tyre = new THREE.Mesh(tyreGeo, rubberTyreMat);
    tyre.castShadow = true;
    wheelHolder.add(tyre);

    const rimGeo = new THREE.CylinderGeometry(spec.radius * 0.56, spec.radius * 0.56, spec.width + 0.01, 18);
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, silverTitaniumMat);
    wheelHolder.add(rim);

    // Sidewall compound ring
    const ringSide = spec.x < 0 ? -1 : 1;
    const stripeRingGeo = new THREE.RingGeometry(spec.radius * 0.68, spec.radius * 0.76, 28);
    stripeRingGeo.rotateY(Math.PI / 2);
    const stripeMat = new THREE.MeshBasicMaterial({
      color: 0xf9c846,
      side: THREE.DoubleSide,
    });
    const stripe = new THREE.Mesh(stripeRingGeo, stripeMat);
    stripe.position.set(ringSide * (spec.width / 2 + 0.006), 0, 0);
    wheelHolder.add(stripe);

    wheels.push(wheelHolder);
    carGroup.add(wheelHolder);

    // Suspension wishbone strut
    const strutLen = Math.abs(spec.x) - 0.22;
    const strutGeo = new THREE.BoxGeometry(strutLen, 0.025, 0.06);
    const strut = new THREE.Mesh(strutGeo, graphiteMat);
    strut.position.set(spec.x * 0.52, spec.radius, spec.z);
    carGroup.add(strut);
  }

  // 8. Subtle Telemetry Scan Rings around vehicle
  const scanGeo = new THREE.RingGeometry(2.35, 2.39, 64);
  scanGeo.rotateX(-Math.PI / 2);
  const scanMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
  });
  const scanMesh = new THREE.Mesh(scanGeo, scanMat);
  scanMesh.position.set(0, 0.02, 0);
  aeroRings.push(scanMesh);
  carGroup.add(scanMesh);

  return { carGroup, wheels, aeroRings };
}

export function PitWall3DStage({
  mode = 'welcome',
  statusBadge = 'PIT-BAY TELEMETRY · 3D',
  subtitle = 'Drag to orbit · Scroll to zoom · Zero-occlusion academic view',
  accentColor = '#00A9A5',
  heightClass = 'h-72 sm:h-80',
  callouts,
}: {
  mode?: PitWall3DMode;
  statusBadge?: string;
  subtitle?: string;
  accentColor?: string;
  heightClass?: string;
  callouts?: TelemetryCarCallout[];
}) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const [enabled3D, setEnabled3D] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem(PREF_3D_ENABLED_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return isWebGLAvailable();
    // Respect reduced motion automatically by defaulting to static 2D fallback unless user enables 3D
    if (prefersReduced) return false;
    return isWebGLAvailable();
  });

  const [paused, setPaused] = useState<boolean>(prefersReduced);
  const [resetNonce, setResetNonce] = useState(0);
  const [activeCalloutIdx, setActiveCalloutIdx] = useState(0);
  const [pinnedCallout, setPinnedCallout] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const targetAzimuthRef = useRef<number | null>(null);

  const orbitStateRef = useRef({
    azimuth: mode === 'dashboard' || mode === 'progress' ? 0.62 : 0.54,
    polar: 1.16,
    distance: mode === 'analyzing' ? 5.1 : 5.4,
    isDragging: false,
    lastX: 0,
    lastY: 0,
  });

  // Gentle auto-cycle across F1 × Subject callouts around the car
  useEffect(() => {
    if (!callouts || callouts.length <= 1 || paused || pinnedCallout || prefersReduced) return;
    const id = window.setInterval(() => {
      setActiveCalloutIdx((prev) => (prev + 1) % callouts.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [callouts, paused, pinnedCallout, prefersReduced]);

  const handleSelectCallout = (idx: number, azimuth: number) => {
    setActiveCalloutIdx(idx);
    setPinnedCallout(true);
    targetAzimuthRef.current = azimuth;
  };

  const handleResetCamera = () => {
    targetAzimuthRef.current = null;
    setPinnedCallout(false);
    orbitStateRef.current.azimuth = mode === 'dashboard' || mode === 'progress' ? 0.62 : 0.54;
    orbitStateRef.current.polar = 1.16;
    orbitStateRef.current.distance = mode === 'analyzing' ? 5.1 : 5.4;
    setResetNonce((n) => n + 1);
  };

  const toggle3D = (next: boolean) => {
    setEnabled3D(next);
    try {
      localStorage.setItem(PREF_3D_ENABLED_KEY, next ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    if (!enabled3D) return;
    const container = containerRef.current;
    if (!container) return;

    let frameId = 0;
    let isInViewport = true;

    const width = Math.max(240, container.clientWidth);
    const height = Math.max(200, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070f1f);
    scene.fog = new THREE.FogExp2(0x070f1f, 0.085);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 50);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setEnabled3D(false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio PBR Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x081020, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.1);
    keyLight.position.set(4.5, 6.5, 4.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 18;
    scene.add(keyLight);

    const rimBlue = new THREE.DirectionalLight(0x3b82f6, 1.35);
    rimBlue.position.set(-5.0, 3.2, -4.0);
    scene.add(rimBlue);

    const pitAmber = new THREE.SpotLight(0xf9c846, 1.8, 12, Math.PI / 5, 0.5);
    pitAmber.position.set(0, 4.8, 2.2);
    scene.add(pitAmber);

    // Pit-Lane Floor
    const floorTex = createPitFloorTexture();
    const floorGeo = new THREE.PlaneGeometry(18, 18);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      metalness: 0.35,
      roughness: 0.58,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    scene.add(floor);

    // Overhead Pit-Wall Gantry Arch with 5 Start Lights
    const gantryGroup = new THREE.Group();
    const gantryMat = new THREE.MeshStandardMaterial({
      color: 0x12213c,
      metalness: 0.7,
      roughness: 0.3,
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 0.18), gantryMat);
    beam.position.set(0, 2.05, 2.2);
    gantryGroup.add(beam);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.1, 0.14), gantryMat);
      post.position.set(side * 1.75, 1.05, 2.2);
      gantryGroup.add(post);
    }

    const gantryLights: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i += 1) {
      const lMat = new THREE.MeshStandardMaterial({
        color: i < 4 ? 0xf9c846 : 0x00a9a5,
        emissive: i < 4 ? 0xf9c846 : 0x00a9a5,
        emissiveIntensity: 0.75,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), lMat);
      bulb.position.set((i - 2) * 0.32, 1.94, 2.29);
      gantryLights.push(bulb);
      gantryGroup.add(bulb);
    }
    scene.add(gantryGroup);

    // Build Procedural Open-Wheel F1 Car
    const parsedAccent = Number.parseInt(accentColor.replace('#', ''), 16) || 0x00a9a5;
    const { carGroup, wheels, aeroRings } = buildProceduralF1Car(parsedAccent);
    scene.add(carGroup);

    // Aerodynamic laser flow lines during Live Analysis or Hero
    const aeroLinesGroup = new THREE.Group();
    const lineMat = new THREE.LineBasicMaterial({
      color: parsedAccent,
      transparent: true,
      opacity: mode === 'analyzing' ? 0.55 : 0.26,
    });
    for (const xOffset of [-0.55, 0, 0.55]) {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 24; s += 1) {
        const z = 2.6 - s * 0.22;
        const arch = Math.exp(-Math.pow(z * 0.65, 2)) * 0.42;
        pts.push(new THREE.Vector3(xOffset, 0.26 + arch, z));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      aeroLinesGroup.add(new THREE.Line(lineGeo, lineMat));
    }
    scene.add(aeroLinesGroup);

    // Pointer Orbit & Zoom Handlers
    const dom = renderer.domElement;
    dom.style.touchAction = 'pan-y';

    const onPointerDown = (e: PointerEvent) => {
      orbitStateRef.current.isDragging = true;
      orbitStateRef.current.lastX = e.clientX;
      orbitStateRef.current.lastY = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!orbitStateRef.current.isDragging) return;
      const dx = e.clientX - orbitStateRef.current.lastX;
      const dy = e.clientY - orbitStateRef.current.lastY;
      orbitStateRef.current.lastX = e.clientX;
      orbitStateRef.current.lastY = e.clientY;
      orbitStateRef.current.azimuth -= dx * 0.008;
      orbitStateRef.current.polar = Math.max(
        0.55,
        Math.min(1.42, orbitStateRef.current.polar - dy * 0.006)
      );
    };
    const onPointerUp = (e: PointerEvent) => {
      orbitStateRef.current.isDragging = false;
      dom.releasePointerCapture?.(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      // Only zoom when hovering explicitly inside stage and keep page scroll accessible
      if (Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        orbitStateRef.current.distance = Math.max(
          3.6,
          Math.min(8.2, orbitStateRef.current.distance + e.deltaY * 0.003)
        );
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    // Resize & Off-screen pause observers
    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 40 || rect.height < 40) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
    });
    resizeObserver.observe(container);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isInViewport = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    const clock = new THREE.Clock();

    const animate = () => {
      frameId = window.requestAnimationFrame(animate);
      if (!isInViewport || document.visibilityState === 'hidden') return;

      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const orb = orbitStateRef.current;

      if (!pausedRef.current && !orb.isDragging) {
        if (targetAzimuthRef.current !== null) {
          const diff = targetAzimuthRef.current - orb.azimuth;
          orb.azimuth += diff * Math.min(1, dt * 4.5);
          if (Math.abs(diff) < 0.015) {
            targetAzimuthRef.current = null;
          }
        } else {
          orb.azimuth += dt * (mode === 'analyzing' ? 0.36 : 0.14);
        }
        for (const w of wheels) {
          w.rotation.x += dt * (mode === 'analyzing' ? 5.5 : 1.6);
        }
        for (const ring of aeroRings) {
          const pulse = 1 + Math.sin(elapsed * 2.2) * 0.03;
          ring.scale.set(pulse, 1, pulse);
        }
      }

      const sinP = Math.sin(orb.polar);
      camera.position.set(
        orb.distance * sinP * Math.sin(orb.azimuth),
        orb.distance * Math.cos(orb.polar),
        orb.distance * sinP * Math.cos(orb.azimuth)
      );
      camera.lookAt(0, 0.36, 0);

      renderer.render(scene, camera);
    };

    animate();

    // Complete WebGL & GPU resource disposal
    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
      floorTex.dispose();
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, [enabled3D, mode, accentColor, resetNonce]);

  const accentStyles: Record<
    TelemetryCarCallout['accent'],
    { border: string; activeBorder: string; dot: string; tag: string }
  > = {
    yellow: {
      border: 'border-[#1E3254] hover:border-[#F9C846]/60',
      activeBorder: 'border-[#F9C846] bg-[#132240]',
      dot: 'bg-[#F9C846]',
      tag: 'text-[#F9C846]',
    },
    cyan: {
      border: 'border-[#1E3254] hover:border-[#22D3EE]/60',
      activeBorder: 'border-[#22D3EE] bg-[#102744]',
      dot: 'bg-[#22D3EE]',
      tag: 'text-[#22D3EE]',
    },
    blue: {
      border: 'border-[#1E3254] hover:border-[#3B82F6]/60',
      activeBorder: 'border-[#3B82F6] bg-[#102549]',
      dot: 'bg-[#3B82F6]',
      tag: 'text-[#60A5FA]',
    },
    silver: {
      border: 'border-[#1E3254] hover:border-[#CBD5E1]/50',
      activeBorder: 'border-[#CBD5E1]/80 bg-[#12223E]',
      dot: 'bg-[#CBD5E1]',
      tag: 'text-[#CBD5E1]',
    },
  };

  const activeCallout =
    callouts && callouts.length > 0 ? callouts[activeCalloutIdx % callouts.length] : null;
  const leftCallouts = callouts ? callouts.slice(0, 2) : [];
  const rightCallouts = callouts ? callouts.slice(2, 4) : [];

  const renderCalloutCard = (item: TelemetryCarCallout, globalIdx: number) => {
    const isActive = activeCallout?.id === item.id;
    const style = accentStyles[item.accent];
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleSelectCallout(globalIdx, item.cameraAzimuth)}
        onMouseEnter={() => handleSelectCallout(globalIdx, item.cameraAzimuth)}
        className={`w-full text-left rounded-xl p-3 border transition-all ${
          isActive ? style.activeBorder : `bg-[#0B162B]/95 ${style.border}`
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] tracking-wider text-[#94A3B8]">
            <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
            {item.zoneLabel}
          </span>
          <span className={`font-mono-tabular text-[10px] font-bold ${style.tag}`}>
            {item.metricBadge}
          </span>
        </div>
        <p className="text-xs font-medium text-[#E6EBF5] leading-snug">{item.phrase}</p>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="px-1.5 py-0.5 rounded bg-[#070E1C] border border-[#1E3254] font-mono-tabular text-[9px] text-[#CBD5E1]">
            {item.sectorTag}
          </span>
          <span className="font-mono-tabular text-[9px] text-[#64748B]">
            {item.source === 'history' ? 'TELEMETRY' : 'GRID BRIEF'}
          </span>
        </div>
      </button>
    );
  };

  // Accessible 2D Static Telemetry Fallback when 3D is disabled or reduced-motion preferred
  if (!enabled3D) {
    return (
      <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3254] pb-3">
          <span className="font-display text-xs font-semibold tracking-wider text-[#E6EBF5]">
            2D TELEMETRY SECTOR MAP
          </span>
          {isWebGLAvailable() && (
            <button
              type="button"
              onClick={() => toggle3D(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#102A56] hover:bg-[#2D68BA] border border-[#2D68BA]/60 text-[11px] font-semibold text-white transition-colors"
            >
              <Box className="w-3.5 h-3.5 text-[#22D3EE]" />
              Enable 3D Pit Wall
            </button>
          )}
        </div>
        <CircuitTrackTelemetrySvg className="w-full h-auto max-h-56 mx-auto" />
        {callouts && callouts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {callouts.map((c, idx) => renderCalloutCard(c, idx))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#070F1F] border border-[#1E3254] select-none">
      {/* Top Non-Occluding Status & Accessibility Controls Bar */}
      <div className="px-4 py-2.5 bg-[#0A1326]/95 border-b border-[#1E3254] flex flex-wrap items-center justify-between gap-2 z-10 relative">
        <div className="flex items-center gap-2 min-w-0">
          <Box className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
          <span className="font-display text-[11px] font-semibold tracking-wider text-[#E6EBF5] truncate">
            {statusBadge}
          </span>
        </div>

        <div className="flex items-center gap-1.5" role="toolbar" aria-label="3D Pit Wall scene controls">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? 'Resume 3D rotation' : 'Pause 3D rotation'}
            title={paused ? 'Resume 3D motion' : 'Pause 3D motion'}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0E1A30] hover:bg-[#162744] border border-[#1E3254] text-[11px] text-[#CBD5E1] hover:text-white transition-colors"
          >
            {paused ? <Play className="w-3 h-3 text-[#00A9A5]" /> : <Pause className="w-3 h-3 text-[#F9C846]" />}
            <span className="hidden sm:inline">{paused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetCamera}
            aria-label="Reset 3D camera angle"
            title="Reset camera"
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0E1A30] hover:bg-[#162744] border border-[#1E3254] text-[11px] text-[#CBD5E1] hover:text-white transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={() => toggle3D(false)}
            aria-label="Switch to static 2D map and disable 3D"
            title="Disable 3D scene"
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0E1A30] hover:bg-[#162744] border border-[#1E3254] text-[11px] text-[#94A3B8] hover:text-white transition-colors"
          >
            <EyeOff className="w-3 h-3" />
            <span>2D</span>
          </button>
        </div>
      </div>

      {/* Main Stage: Optional Flanking F1 × Subject Callout HUD around the 3D Car */}
      {callouts && callouts.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch bg-[#070F1F]">
          {/* Left Flank Callouts */}
          <div className="lg:col-span-3 p-3 flex flex-col justify-center gap-2.5 border-b lg:border-b-0 lg:border-r border-[#1E3254]/70 bg-[#081122]/80 order-2 lg:order-1">
            {leftCallouts.map((c, idx) => renderCalloutCard(c, idx))}
          </div>

          {/* Center 3D Car Viewport + Live Active Radio Callout Pill */}
          <div className="lg:col-span-6 relative order-1 lg:order-2">
            <div
              ref={containerRef}
              role="img"
              aria-label="Interactive 3D Formula 1 Pit Wall telemetry car surrounded by subject race-engineering callouts."
              className={`w-full ${heightClass} cursor-grab active:cursor-grabbing`}
            />
            {activeCallout && (
              <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#081020]/90 backdrop-blur border border-[#2D68BA]/60 shadow-lg max-w-full">
                  <Radio className="w-3.5 h-3.5 text-[#F9C846] shrink-0" />
                  <span className="font-mono-tabular text-[11px] text-[#22D3EE] font-bold shrink-0">
                    {activeCallout.sectorTag}
                  </span>
                  <span className="text-xs text-white truncate">{activeCallout.phrase}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right Flank Callouts */}
          <div className="lg:col-span-3 p-3 flex flex-col justify-center gap-2.5 border-t lg:border-t-0 lg:border-l border-[#1E3254]/70 bg-[#081122]/80 order-3">
            {rightCallouts.map((c, idx) => renderCalloutCard(c, idx + 2))}
          </div>
        </div>
      ) : (
        /* Standalone Contained WebGL Viewport */
        <div
          ref={containerRef}
          role="img"
          aria-label="Interactive 3D Formula 1 Pit Wall telemetry car model. Use controls above to pause, reset camera, or switch to 2D."
          className={`w-full ${heightClass} cursor-grab active:cursor-grabbing`}
        />
      )}

      <div className="px-4 py-2 bg-[#0A1326]/95 border-t border-[#1E3254] flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
        <span className="truncate">{subtitle}</span>
        <span className="font-mono-tabular text-[#22D3EE] shrink-0">PBR · WEBGL</span>
      </div>
    </div>
  );
}

export default PitWall3DStage;
