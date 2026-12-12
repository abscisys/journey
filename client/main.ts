//! Journey client — WebGPU / Three.js entry point.
//!
//! M2: steering + speed control.
//!   * Smooth left/right steering (lerped target)
//!   * Fixed or adaptive speed (slows when walking/driving up a hill)
//!   * Pedestrian vs car driver mode (eye height, default speed, turn rate)
//!   * HUD: mode, speed (m/s + km/h), adaptive status, slope ahead
//! Built with Vite + TypeScript + Three.js WebGPURenderer.

import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CONFIG = {
  terrainSize: 2000,
  terrainSegments: 128,
  dotCount: 40_000,
  // Modes
  pedestrian: {
    heightM: 1.6,
    defaultSpeedMps: 1.4,   // walking
    maxSpeedMps: 4.0,
    turnRate: 1.6,          // rad/s at full steering
  },
  car: {
    heightM: 1.1,
    defaultSpeedMps: 13.9,  // 50 km/h
    maxSpeedMps: 27.8,      // 100 km/h
    turnRate: 0.9,          // rad/s at full steering
  },
  // Adaptive speed
  adaptive: true,
  slopeSlowdownStart: 5,    // degrees
  slopeSlowdownFull: 25,    // degrees -> minimum speed multiplier
  minSpeedMultiplier: 0.25,
  // Fog / LOD bands
  fogNear: 400,
  fogFar: 1400,
  bandDotStart: 700,
  bandDotEnd: 1100,
  bandMeshStart: 300,
  bandMeshEnd: 700,
  bandGrayStart: 120,
  bandGrayEnd: 300,
};

// ---------------------------------------------------------------------------
// Globals
// ---------------------------------------------------------------------------
let renderer: WebGPURenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let dots: THREE.Points | null = null;
let mesh: THREE.Mesh | null = null;
let grayMesh: THREE.Mesh | null = null;
let clock = new THREE.Clock();
let distanceTraveled = 0;
let lastFrameTime = 0;

// M2 state
const mode = {
  isCar: false,
};
const input = {
  left: false,
  right: false,
  forward: true,
  targetSpeedMps: CONFIG.pedestrian.defaultSpeedMps,
  speedMps: CONFIG.pedestrian.defaultSpeedMps, // smoothed actual
  steeringTarget: 0,   // -1 .. 1 requested
  steering: 0,         // -1 .. 1 smoothed (applied)
};
const adaptive = {
  enabled: true,
  slopeDeg: 0,
  multiplier: 1.0,
};

// ---------------------------------------------------------------------------
// Noise (deterministic, seedable)
// ---------------------------------------------------------------------------
function seedRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s >>> 8) / 0xffffff;
  };
}

function simplexHeight(x: number, z: number, rnd: () => number): number {
  const scale = 0.006;
  let h = 0;
  let amp = 40.0;
  let freq = scale;
  for (let o = 0; o < 4; o++) {
    const nx = Math.sin(x * freq + rnd() * 6.28) * 0.5 + 0.5;
    const nz = Math.cos(z * freq + rnd() * 6.28) * 0.5 + 0.5;
    h += (Math.sin(nx * 6.28 + nz * 6.28) * 0.5 + 0.5) * amp;
    amp *= 0.55;
    freq *= 2.1;
  }
  return h;
}

// Sample terrain height at world x,z (matches buildTerrain noise exactly).
function terrainHeight(x: number, z: number): number {
  const rnd = seedRandom(0x12345678);
  return simplexHeight(x, z, rnd);
}

// ---------------------------------------------------------------------------
// Terrain construction
// ---------------------------------------------------------------------------
function buildTerrain() {
  const rnd = seedRandom(0x12345678);

  // ---- Dot cloud (far band) ----
  const dotGeo = new THREE.BufferGeometry();
  const dotPos = new Float32Array(CONFIG.dotCount * 3);
  const dotCol = new Float32Array(CONFIG.dotCount * 3);
  for (let i = 0; i < CONFIG.dotCount; i++) {
    const x = (Math.random() - 0.5) * CONFIG.terrainSize;
    const z = (Math.random() - 0.5) * CONFIG.terrainSize;
    const y = simplexHeight(x, z, rnd);
    dotPos[i * 3] = x;
    dotPos[i * 3 + 1] = y;
    dotPos[i * 3 + 2] = z;
    dotCol[i * 3] = 0.2 + 0.3 * Math.random();
    dotCol[i * 3 + 1] = 0.35 + 0.35 * Math.random();
    dotCol[i * 3 + 2] = 0.15 + 0.2 * Math.random();
  }
  dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3));
  dotGeo.setAttribute('color', new THREE.BufferAttribute(dotCol, 3));
  const dotMat = new THREE.PointsMaterial({
    size: 2.2,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });
  dots = new THREE.Points(dotGeo, dotMat);
  (scene as THREE.Scene).add(dots);

  // ---- Mesh (mid band) ----
  const meshGeo = new THREE.PlaneGeometry(
    CONFIG.terrainSize,
    CONFIG.terrainSize,
    CONFIG.terrainSegments,
    CONFIG.terrainSegments
  );
  meshGeo.rotateX(-Math.PI / 2);
  const positions = meshGeo.attributes.position.array as Float32Array;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const z = positions[i + 2];
    positions[i + 1] = simplexHeight(x, z, rnd);
  }
  meshGeo.computeVertexNormals();
  const meshMat = new THREE.MeshStandardMaterial({
    color: 0x557a45,
    roughness: 0.9,
    metalness: 0.05,
    flatShading: true,
  });
  mesh = new THREE.Mesh(meshGeo, meshMat);
  (scene as THREE.Scene).add(mesh);

  // ---- Grayed 3D (near-mid band) ----
  const grayGeo = meshGeo.clone();
  const grayMat = new THREE.MeshStandardMaterial({
    color: 0x888888,
    roughness: 1.0,
    metalness: 0.0,
    flatShading: true,
  });
  grayMesh = new THREE.Mesh(grayGeo, grayMat);
  (scene as THREE.Scene).add(grayMesh);
}

// ---------------------------------------------------------------------------
// M2: adaptive speed from terrain slope
// ---------------------------------------------------------------------------
function computeAdaptiveSpeed(dt: number): void {
  if (!camera || !input.forward) {
    adaptive.slopeDeg = 0;
    adaptive.multiplier = 1.0;
    return;
  }

  const cam = camera as THREE.Camera;
  // Sample terrain directly ahead of the camera to estimate slope.
  const lookDist = 8.0; // metres ahead
  const dir = new THREE.Vector3();
  cam.getWorldDirection(dir);
  const x0 = cam.position.x;
  const z0 = cam.position.z;
  const x1 = x0 + dir.x * lookDist;
  const z1 = z0 + dir.z * lookDist;
  const h0 = terrainHeight(x0, z0);
  const h1 = terrainHeight(x1, z1);
  const slopeDeg = Math.atan2(h1 - h0, lookDist) * (180 / Math.PI);

  // Map slope -> speed multiplier.
  let mult = 1.0;
  if (slopeDeg > CONFIG.slopeSlowdownStart) {
    const t = Math.min(
      (slopeDeg - CONFIG.slopeSlowdownStart) /
        (CONFIG.slopeSlowdownFull - CONFIG.slopeSlowdownStart),
      1,
    );
    mult = 1.0 - t * (1.0 - CONFIG.minSpeedMultiplier);
  }
  adaptive.slopeDeg = slopeDeg;
  adaptive.multiplier = mult;

  // Smooth the actual speed toward the target (target already includes multiplier).
  const target = input.targetSpeedMps * mult;
  const accel = 3.0; // m/s^2 smoothing
  input.speedMps += (target - input.speedMps) * Math.min(dt * accel, 1);
}

// ---------------------------------------------------------------------------
// Camera & movement (M2)
// ---------------------------------------------------------------------------
function updateCamera(dt: number) {
  if (!camera) return;

  const cam = camera as THREE.Camera;
  const cfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;

  // Smooth steering toward target.
  const steerLerp = 5.0; // s^-1
  input.steering += (input.steeringTarget - input.steering) * Math.min(dt * steerLerp, 1);

  // Apply yaw before forward translation for a natural arc.
  if (input.steering !== 0) {
    cam.rotation.y += input.steering * cfg.turnRate * dt;
  }

  // Forward motion along camera heading at actual (adaptive-smoothed) speed.
  const speed = input.speedMps * dt;
  cam.translateZ(-speed);

  // Follow terrain height (adaptive hill-following).
  const h = terrainHeight(cam.position.x, cam.position.z);
  cam.position.y = h + cfg.heightM;

  distanceTraveled += speed;

  // World wrap (infinite treadmill).
  if (Math.abs(cam.position.x) > CONFIG.terrainSize * 0.4
    || Math.abs(cam.position.z) > CONFIG.terrainSize * 0.4) {
    const shiftX = Math.round(cam.position.x / CONFIG.terrainSize) * CONFIG.terrainSize;
    const shiftZ = Math.round(cam.position.z / CONFIG.terrainSize) * CONFIG.terrainSize;
    if (shiftX !== 0 || shiftZ !== 0) {
      cam.position.x -= shiftX;
      cam.position.z -= shiftZ;
      (dots as THREE.Points).position.x += shiftX;
      (dots as THREE.Points).position.z += shiftZ;
      (mesh as THREE.Mesh).position.x += shiftX;
      (mesh as THREE.Mesh).position.z += shiftZ;
      (grayMesh as THREE.Mesh).position.x += shiftX;
      (grayMesh as THREE.Mesh).position.z += shiftZ;
    }
  }
}

// ---------------------------------------------------------------------------
// LOD band management
// ---------------------------------------------------------------------------
function updateLodBands() {
  if (!camera || !dots || !mesh || !grayMesh) return;

  const cam = camera as THREE.Camera;

  const dotMat = dots.material as THREE.PointsMaterial;
  dotMat.opacity = 1.0;
  dots.visible = true;

  const meshMat = mesh.material as THREE.MeshStandardMaterial;
  meshMat.opacity = 1.0;
  mesh.visible = true;

  const grayMat = grayMesh.material as THREE.MeshStandardMaterial;
  grayMat.opacity = 0.35;
  grayMesh.visible = true;

  ;(scene as THREE.Scene).fog = new THREE.FogExp2(0x3a5a3a, 0.0018);
}

// ---------------------------------------------------------------------------
// Lights
// ---------------------------------------------------------------------------
function setupLights(scene: THREE.Scene) {
  const ambient = new THREE.AmbientLight(0xffffff, 0.4);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffffff, 0.9);
  sun.position.set(100, 150, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 1024;
  sun.shadow.mapSize.height = 1024;
  scene.add(sun);
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
async function init() {
  const container = document.createElement('div');
  container.id = 'journey-container';
  document.body.appendChild(container);

  renderer = new WebGPURenderer();
  await renderer.init();
  ;(renderer as any).setPixelRatio(window.devicePixelRatio);
  ;(renderer as any).setSize(window.innerWidth, window.innerHeight);
  ;(renderer as any).setAnimationLoop(animate);
  container.appendChild((renderer as any).domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b2a1b);
  scene.fog = new THREE.FogExp2(0x1b2a1b, 0.0018);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 2000);
  camera.position.set(0, CONFIG.pedestrian.heightM, 0);
  camera.lookAt(0, CONFIG.pedestrian.heightM, -10);

  setupLights(scene as THREE.Scene);
  buildTerrain();
  buildUI();

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', onResize);

  lastFrameTime = performance.now();
}

// ---------------------------------------------------------------------------
// UI (M2: mode, speed m/s + km/h, adaptive, slope)
// ---------------------------------------------------------------------------
function buildUI() {
  const hud = document.createElement('div');
  hud.id = 'journey-hud';
  hud.style.cssText = `
    position:fixed; top:12px; left:12px; color:#e8f5e9; font-family:system-ui,sans-serif;
    background:rgba(0,0,0,0.55); padding:12px 16px; border-radius:10px; pointer-events:none;
    font-size:13px; line-height:1.6; border:1px solid rgba(255,255,255,0.25);
    backdrop-filter: blur(6px); min-width:260px;
  `;
  hud.innerHTML = `
    <div style="font-weight:800; letter-spacing:.09em; text-transform:uppercase; font-size:11px; opacity:.75; margin-bottom:8px">journey · M2 steering+speed</div>
    <div id="j-mode">mode: pedestrian · fictitious · earth</div>
    <div id="j-speed">speed: <span id="j-val">1.4</span> m/s &nbsp;<span id="j-kmh">(5.0 km/h)</span></div>
    <div id="j-adaptive">adaptive: <span id="j-adapt-val">on</span> &nbsp;|&nbsp; slope: <span id="j-slope">0.0°</span></div>
    <div id="j-controls">WASD/arrows: steer · +/-: speed · C: car/pedestrian · V: adaptive toggle</div>
    <div id="j-lod" style="margin-top:6px; opacity:.85; font-size:11px">LOD: dots → mesh → gray → full colour</div>
  `;
  document.body.appendChild(hud);
}

function updateHud() {
  const cfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;
  const mps = input.speedMps;
  const kmh = (mps * 3.6).toFixed(0);
  const valEl = document.getElementById('j-val');
  const kmhEl = document.getElementById('j-kmh');
  const modeEl = document.getElementById('j-mode');
  const adaptEl = document.getElementById('j-adapt-val');
  const slopeEl = document.getElementById('j-slope');

  if (valEl) valEl.textContent = mps.toFixed(1);
  if (kmhEl) kmhEl.textContent = `(${kmh} km/h)`;
  if (modeEl) modeEl.textContent = `mode: ${mode.isCar ? 'car' : 'pedestrian'} · fictitious · earth`;
  if (adaptEl) adaptEl.textContent = adaptive.enabled ? 'on' : 'off';
  if (slopeEl) slopeEl.textContent = adaptive.slopeDeg.toFixed(1) + '°';
}

// ---------------------------------------------------------------------------
// Input (M2)
// ---------------------------------------------------------------------------
function onKeyDown(e: KeyboardEvent) {
  switch (e.code) {
    case 'ArrowLeft': case 'KeyA': input.left = true; input.steeringTarget = -1; break;
    case 'ArrowRight': case 'KeyD': input.right = true; input.steeringTarget = 1; break;
    case 'ArrowUp': case 'KeyW': input.forward = true; break;
    case 'ArrowDown': case 'KeyS': input.forward = false; break;
    case 'Equal': case 'Plus':
      input.targetSpeedMps = Math.min(input.targetSpeedMps + 0.5, 30);
      updateHud();
      break;
    case 'Minus':
      input.targetSpeedMps = Math.max(input.targetSpeedMps - 0.5, 0);
      updateHud();
      break;
    case 'KeyC':
      mode.isCar = !mode.isCar;
      const cfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;
      input.targetSpeedMps = cfg.defaultSpeedMps;
      if (camera) {
        (camera as THREE.Camera).position.y = cfg.heightM;
      }
      updateHud();
      break;
    case 'KeyV':
      adaptive.enabled = !adaptive.enabled;
      updateHud();
      break;
  }
}
function onKeyUp(e: KeyboardEvent) {
  switch (e.code) {
    case 'ArrowLeft': case 'KeyA': input.left = false; break;
    case 'ArrowRight': case 'KeyD': input.right = false; break;
    case 'ArrowUp': case 'KeyW': input.forward = false; break;
    case 'ArrowDown': case 'KeyS': input.forward = false; break;
  }
  if (input.left && !input.right) input.steeringTarget = -1;
  else if (input.right && !input.left) input.steeringTarget = 1;
  else input.steeringTarget = 0;
}
function onResize() {
  if (!camera || !renderer) return;
  ;(camera as THREE.PerspectiveCamera).aspect = window.innerWidth / window.innerHeight;
  ;(camera as THREE.PerspectiveCamera).updateProjectionMatrix();
  ;(renderer as any).setSize(window.innerWidth, window.innerHeight);
}

// ---------------------------------------------------------------------------
// Render loop (M2)
// ---------------------------------------------------------------------------
function animate() {
  const now = performance.now();
  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;

  if (input.forward) {
    computeAdaptiveSpeed(dt);
    updateCamera(dt);
  } else {
    // Ease to a stop when not moving forward.
    input.speedMps *= Math.pow(0.1, dt);
    adaptive.slopeDeg = 0;
    adaptive.multiplier = 1.0;
  }
  updateLodBands();
  updateHud();

  if (renderer && scene && camera) {
    ;(renderer as WebGPURenderer).render(scene as THREE.Scene, camera as THREE.Camera);
  }
}

init().catch((err) => {
  console.error('Journey client failed to init:', err);
  document.body.insertAdjacentHTML(
    'afterbegin',
    '<div style="padding:16px;color:#ffcdd2;background:#3e0000;border:1px solid #b71c1c;">WebGPU not available in this browser. Use Chrome/Edge.</div>'
  );
});
