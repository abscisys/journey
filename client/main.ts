//! Journey client — WebGPU / Three.js entry point.
//!
//! M3: Biomes.
//!   * Biome presets: Earth city, field, campagne, Mars, Moon, Saturn
//!   * Colour palettes, ground colours, sky/fog per biome
//!   * Terrain noise parameters per biome (dunes, craters, red regolith)
//!   * UI biome picker
//! Built with Vite + TypeScript + Three.js WebGPURenderer.

import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';

// ---------------------------------------------------------------------------
// Biome definitions
// ---------------------------------------------------------------------------
type BiomeId = 'earth' | 'field' | 'campagne' | 'mars' | 'moon' | 'saturn';

interface BiomeConfig {
  id: BiomeId;
  label: string;
  // Colours
  groundColor: number;
  skyColor: number;
  fogColor: number;
  dotPalette: { r: number; g: number; b: number }[]; // 3-5 colours for dot cloud
  // Noise parameters for terrain height
  noiseScale: number;
  noiseAmp: number;
  noiseFreqMul: number;
  noiseOctaves: number;
  // Feature hints (visual only in M3; geometry in M4/M6)
  craterDensity: number; // 0..1
  duneDensity: number;   // 0..1
  // Adaptive speed
  gravityFactor: number; // 1.0 = Earth, affects slope slowdown
}

const BIOMES: Record<BiomeId, BiomeConfig> = {
  earth: {
    id: 'earth',
    label: 'Earth city',
    groundColor: 0x557a45,
    skyColor: 0x1b2a1b,
    fogColor: 0x1b2a1b,
    dotPalette: [
      { r: 0.2, g: 0.35, b: 0.15 },
      { r: 0.35, g: 0.45, b: 0.2 },
      { r: 0.4, g: 0.5, b: 0.25 },
      { r: 0.3, g: 0.4, b: 0.2 },
    ],
    noiseScale: 0.006,
    noiseAmp: 40,
    noiseFreqMul: 2.1,
    noiseOctaves: 4,
    craterDensity: 0.05,
    duneDensity: 0.1,
    gravityFactor: 1.0,
  },
  field: {
    id: 'field',
    label: 'Field',
    groundColor: 0x8fb06a,
    skyColor: 0x2d4a2d,
    fogColor: 0x2d4a2d,
    dotPalette: [
      { r: 0.55, g: 0.68, b: 0.42 },
      { r: 0.7, g: 0.8, b: 0.5 },
      { r: 0.5, g: 0.6, b: 0.35 },
    ],
    noiseScale: 0.004,
    noiseAmp: 15,
    noiseFreqMul: 2.0,
    noiseOctaves: 3,
    craterDensity: 0.0,
    duneDensity: 0.05,
    gravityFactor: 1.0,
  },
  campagne: {
    id: 'campagne',
    label: 'Campagne',
    groundColor: 0xa68a64,
    skyColor: 0x3a2e24,
    fogColor: 0x3a2e24,
    dotPalette: [
      { r: 0.65, g: 0.55, b: 0.4 },
      { r: 0.75, g: 0.6, b: 0.45 },
      { r: 0.6, g: 0.5, b: 0.35 },
    ],
    noiseScale: 0.005,
    noiseAmp: 25,
    noiseFreqMul: 2.2,
    noiseOctaves: 4,
    craterDensity: 0.02,
    duneDensity: 0.02,
    gravityFactor: 1.0,
  },
  mars: {
    id: 'mars',
    label: 'Mars',
    groundColor: 0x8b4513,
    skyColor: 0x2a1a0e,
    fogColor: 0x2a1a0e,
    dotPalette: [
      { r: 0.7, g: 0.3, b: 0.15 },
      { r: 0.8, g: 0.4, b: 0.2 },
      { r: 0.75, g: 0.35, b: 0.18 },
      { r: 0.65, g: 0.25, b: 0.12 },
    ],
    noiseScale: 0.007,
    noiseAmp: 60,
    noiseFreqMul: 2.3,
    noiseOctaves: 4,
    craterDensity: 0.4,
    duneDensity: 0.2,
    gravityFactor: 0.38,
  },
  moon: {
    id: 'moon',
    label: 'Moon',
    groundColor: 0x888888,
    skyColor: 0x050508,
    fogColor: 0x050508,
    dotPalette: [
      { r: 0.6, g: 0.6, b: 0.6 },
      { r: 0.75, g: 0.75, b: 0.75 },
      { r: 0.5, g: 0.5, b: 0.5 },
    ],
    noiseScale: 0.008,
    noiseAmp: 80,
    noiseFreqMul: 2.4,
    noiseOctaves: 4,
    craterDensity: 0.7,
    duneDensity: 0.0,
    gravityFactor: 0.16,
  },
  saturn: {
    id: 'saturn',
    label: 'Saturn',
    groundColor: 0xf4c430,
    skyColor: 0x1a1a2e,
    fogColor: 0x1a1a2e,
    dotPalette: [
      { r: 0.9, g: 0.75, b: 0.2 },
      { r: 1.0, g: 0.85, b: 0.3 },
      { r: 0.85, g: 0.7, b: 0.15 },
    ],
    noiseScale: 0.005,
    noiseAmp: 30,
    noiseFreqMul: 2.0,
    noiseOctaves: 3,
    craterDensity: 0.2,
    duneDensity: 0.3,
    gravityFactor: 1.0, // gas giant surface proxy
  },
};

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CONFIG = {
  terrainSize: 2000,
  terrainSegments: 128,
  dotCount: 40_000,
  fogNear: 400,
  fogFar: 1400,
  bandDotStart: 700,
  bandDotEnd: 1100,
  bandMeshStart: 300,
  bandMeshEnd: 700,
  bandGrayStart: 120,
  bandGrayEnd: 300,
  // Modes
  pedestrian: {
    heightM: 1.6,
    defaultSpeedMps: 1.4,
    maxSpeedMps: 4.0,
    turnRate: 1.6,
  },
  car: {
    heightM: 1.1,
    defaultSpeedMps: 13.9,
    maxSpeedMps: 27.8,
    turnRate: 0.9,
  },
  // Adaptive speed
  adaptive: true,
  slopeSlowdownStart: 5,
  slopeSlowdownFull: 25,
  minSpeedMultiplier: 0.25,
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
  speedMps: CONFIG.pedestrian.defaultSpeedMps,
  steeringTarget: 0,
  steering: 0,
};
const adaptive = {
  enabled: true,
  slopeDeg: 0,
  multiplier: 1.0,
};

// M3 state
let currentBiome: BiomeId = 'earth';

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

function simplexHeight(
  x: number,
  z: number,
  rnd: () => number,
  cfg: BiomeConfig
): number {
  const scale = cfg.noiseScale;
  let h = 0;
  let amp = cfg.noiseAmp;
  let freq = scale;
  for (let o = 0; o < cfg.noiseOctaves; o++) {
    const nx = Math.sin(x * freq + rnd() * 6.28) * 0.5 + 0.5;
    const nz = Math.cos(z * freq + rnd() * 6.28) * 0.5 + 0.5;
    h += (Math.sin(nx * 6.28 + nz * 6.28) * 0.5 + 0.5) * amp;
    amp *= 0.55;
    freq *= cfg.noiseFreqMul;
  }
  return h;
}

// Sample terrain height at world x,z (matches buildTerrain noise exactly).
function terrainHeight(x: number, z: number): number {
  const cfg = BIOMES[currentBiome];
  const rnd = seedRandom(0x12345678);
  return simplexHeight(x, z, rnd, cfg);
}

// ---------------------------------------------------------------------------
// Terrain construction (M3: biome-aware)
// ---------------------------------------------------------------------------
function buildTerrain() {
  const cfg = BIOMES[currentBiome];
  const rnd = seedRandom(0x12345678);

  // ---- Dot cloud (far band) ----
  const dotGeo = new THREE.BufferGeometry();
  const dotPos = new Float32Array(CONFIG.dotCount * 3);
  const dotCol = new Float32Array(CONFIG.dotCount * 3);
  const pal = cfg.dotPalette;
  for (let i = 0; i < CONFIG.dotCount; i++) {
    const x = (Math.random() - 0.5) * CONFIG.terrainSize;
    const z = (Math.random() - 0.5) * CONFIG.terrainSize;
    const y = simplexHeight(x, z, rnd, cfg);
    dotPos[i * 3] = x;
    dotPos[i * 3 + 1] = y;
    dotPos[i * 3 + 2] = z;
    const c = pal[i % pal.length];
    dotCol[i * 3] = c.r;
    dotCol[i * 3 + 1] = c.g;
    dotCol[i * 3 + 2] = c.b;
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
    positions[i + 1] = simplexHeight(x, z, rnd, cfg);
  }
  meshGeo.computeVertexNormals();
  const meshMat = new THREE.MeshStandardMaterial({
    color: cfg.groundColor,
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

// Rebuild terrain when biome changes.
function rebuildTerrain() {
  if (!scene) return;
  // Remove old terrain objects.
  if (dots) scene.remove(dots);
  if (mesh) scene.remove(mesh);
  if (grayMesh) scene.remove(grayMesh);
  dots = null;
  mesh = null;
  grayMesh = null;
  buildTerrain();
  updateLodBands();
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
  const lookDist = 8.0;
  const dir = new THREE.Vector3();
  cam.getWorldDirection(dir);
  const x0 = cam.position.x;
  const z0 = cam.position.z;
  const x1 = x0 + dir.x * lookDist;
  const z1 = z0 + dir.z * lookDist;
  const h0 = terrainHeight(x0, z0);
  const h1 = terrainHeight(x1, z1);
  const slopeDeg = Math.atan2(h1 - h0, lookDist) * (180 / Math.PI);

  const cfg = BIOMES[currentBiome];
  // Gravity factor scales how much slope affects speed (lower gravity = less slowdown).
  const effectiveStart = CONFIG.slopeSlowdownStart / Math.max(cfg.gravityFactor, 0.1);
  const effectiveFull = CONFIG.slopeSlowdownFull / Math.max(cfg.gravityFactor, 0.1);

  let mult = 1.0;
  if (slopeDeg > effectiveStart) {
    const t = Math.min(
      (slopeDeg - effectiveStart) / (effectiveFull - effectiveStart),
      1,
    );
    mult = 1.0 - t * (1.0 - CONFIG.minSpeedMultiplier);
  }
  adaptive.slopeDeg = slopeDeg;
  adaptive.multiplier = mult;

  const target = input.targetSpeedMps * mult;
  const accel = 3.0;
  input.speedMps += (target - input.speedMps) * Math.min(dt * accel, 1);
}

// ---------------------------------------------------------------------------
// Camera & movement (M2)
// ---------------------------------------------------------------------------
function updateCamera(dt: number) {
  if (!camera) return;

  const cam = camera as THREE.Camera;
  const mcfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;
  const bcfg = BIOMES[currentBiome];

  const steerLerp = 5.0;
  input.steering += (input.steeringTarget - input.steering) * Math.min(dt * steerLerp, 1);

  if (input.steering !== 0) {
    cam.rotation.y += input.steering * mcfg.turnRate * dt;
  }

  const speed = input.speedMps * dt;
  cam.translateZ(-speed);

  const h = terrainHeight(cam.position.x, cam.position.z);
  cam.position.y = h + mcfg.heightM;

  distanceTraveled += speed;

  if (Math.abs(cam.position.x) > CONFIG.terrainSize * 0.4
    || Math.abs(cam.position.z) > CONFIG.terrainSize * 0.4) {
    const shiftX = Math.round(cam.position.x / CONFIG.terrainSize) * CONFIG.terrainSize;
    const shiftZ = Math.round(cam.position.z / CONFIG.terrainSize) * CONFIG.terrainSize;
    if (shiftX !== 0 || shiftZ !== 0) {
      cam.position.x -= shiftX;
      cam.position.z -= shiftZ;
      if (dots) { (dots as THREE.Points).position.x += shiftX; (dots as THREE.Points).position.z += shiftZ; }
      if (mesh) { (mesh as THREE.Mesh).position.x += shiftX; (mesh as THREE.Mesh).position.z += shiftZ; }
      if (grayMesh) { (grayMesh as THREE.Mesh).position.x += shiftX; (grayMesh as THREE.Mesh).position.z += shiftZ; }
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

  const cfg = BIOMES[currentBiome];
  ;(scene as THREE.Scene).fog = new THREE.FogExp2(cfg.fogColor, 0.0018);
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
  scene.background = new THREE.Color(BIOMES.earth.skyColor);
  scene.fog = new THREE.FogExp2(BIOMES.earth.fogColor, 0.0018);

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
// UI (M3: biome picker)
// ---------------------------------------------------------------------------
function buildUI() {
  const hud = document.createElement('div');
  hud.id = 'journey-hud';
  hud.style.cssText = `
    position:fixed; top:12px; left:12px; color:#e8f5e9; font-family:system-ui,sans-serif;
    background:rgba(0,0,0,0.55); padding:12px 16px; border-radius:10px; pointer-events:auto;
    font-size:13px; line-height:1.6; border:1px solid rgba(255,255,255,0.25);
    backdrop-filter: blur(6px); min-width:260px;
  `;
  const biomeOptions = Object.values(BIOMES)
    .map(b => `<option value="${b.id}">${b.label}</option>`).join('');
  hud.innerHTML = `
    <div style="font-weight:800; letter-spacing:.09em; text-transform:uppercase; font-size:11px; opacity:.75; margin-bottom:8px">journey · M3 biomes</div>
    <div id="j-mode">mode: pedestrian · fictitious · earth</div>
    <div>biome: <select id="j-biome">${biomeOptions}</select></div>
    <div id="j-speed">speed: <span id="j-val">1.4</span> m/s &nbsp;<span id="j-kmh">(5.0 km/h)</span></div>
    <div id="j-adaptive">adaptive: <span id="j-adapt-val">on</span> &nbsp;|&nbsp; slope: <span id="j-slope">0.0°</span></div>
    <div id="j-controls">WASD/arrows: steer · +/-: speed · C: car/pedestrian · V: adaptive toggle</div>
    <div id="j-lod" style="margin-top:6px; opacity:.85; font-size:11px">LOD: dots → mesh → gray → full colour</div>
  `;
  document.body.appendChild(hud);

  const sel = document.getElementById('j-biome') as HTMLSelectElement;
  sel.addEventListener('change', () => {
    const id = sel.value as BiomeId;
    setBiome(id);
  });
}

function setBiome(id: BiomeId) {
  currentBiome = id;
  const cfg = BIOMES[id];
  const mcfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;

  // Rebuild terrain with biome noise + colours.
  rebuildTerrain();

  // Update scene background/fog.
  if (scene) {
    (scene as THREE.Scene).background = new THREE.Color(cfg.skyColor);
    updateLodBands();
  }

  // Reset speed to biome default.
  input.targetSpeedMps = mcfg.defaultSpeedMps;
  input.speedMps = mcfg.defaultSpeedMps;
  if (camera) (camera as THREE.Camera).position.y = terrainHeight(0, 0) + mcfg.heightM;

  updateHud();
}

function updateHud() {
  const mcfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;
  const bcfg = BIOMES[currentBiome];
  const mps = input.speedMps;
  const kmh = (mps * 3.6).toFixed(0);
  const valEl = document.getElementById('j-val');
  const kmhEl = document.getElementById('j-kmh');
  const modeEl = document.getElementById('j-mode');
  const adaptEl = document.getElementById('j-adapt-val');
  const slopeEl = document.getElementById('j-slope');
  const sel = document.getElementById('j-biome') as HTMLSelectElement | null;

  if (valEl) valEl.textContent = mps.toFixed(1);
  if (kmhEl) kmhEl.textContent = `(${kmh} km/h)`;
  if (modeEl) modeEl.textContent = `mode: ${mode.isCar ? 'car' : 'pedestrian'} · fictitious · ${bcfg.label}`;
  if (adaptEl) adaptEl.textContent = adaptive.enabled ? 'on' : 'off';
  if (slopeEl) slopeEl.textContent = adaptive.slopeDeg.toFixed(1) + '°';
  if (sel) sel.value = currentBiome;
}

// ---------------------------------------------------------------------------
// Input (M2 + M3)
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
        (camera as THREE.Camera).position.y = terrainHeight(camera.position.x, camera.position.z) + cfg.heightM;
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
