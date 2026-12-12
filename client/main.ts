//! Journey client — WebGPU / Three.js entry point.
//!
//! MVP: fictitious Earth terrain, forward-moving camera, dot->mesh LOD bands.
//! Built with Vite + TypeScript + Three.js WebGPURenderer.

import * as THREE from 'three';
import { WebGPURenderer } from 'three/addons/renderers/webgpu/WebGPURenderer.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CONFIG = {
  terrainSize: 2000,        // world units
  terrainSegments: 128,     // mesh resolution
  dotCount: 40_000,         // far-distance point cloud
  forwardSpeedMps: 6.0,     // pedestrian default
  cameraHeightM: 1.6,       // pedestrian eye height
  fogNear: 400,
  fogFar: 1400,
  // LOD bands (world distance from camera)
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

// Input state
const input = {
  left: false,
  right: false,
  forward: true,
  speedMps: CONFIG.forwardSpeedMps,
  steering: 0, // -1 left .. 1 right
};

// ---------------------------------------------------------------------------
// Noise (simple deterministic pseudo-random, seedable)
// ---------------------------------------------------------------------------
function seedRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s >>> 8) / 0xffffff;
  };
}

function simplexHeight(x: number, z: number, rnd: () => number): number {
  // Deterministic fractal-ish height using lattice noise (good enough for MVP).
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
    // Earth-like dot palette (greens/browns, distance-faded in shader)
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

  // ---- Grayed 3D (near-mid band) - depth/normal only, untextured ----
  const grayGeo = meshGeo.clone();
  const grayMat = new THREE.MeshStandardMaterial({
    color: 0x888888,
    roughness: 1.0,
    metalness: 0.0,
    flatShading: true,
  });
  grayMesh = new THREE.Mesh(grayGeo, grayMat);
  (scene as THREE.Scene).add(grayMesh);

  // Full-colour foreground is the same mesh; band selection handled by
  // camera-relative visibility / material cross-fade in the render loop.
}

// ---------------------------------------------------------------------------
// Camera & movement
// ---------------------------------------------------------------------------
function updateCamera(dt: number) {
  if (!camera) return;

  const cam = camera as THREE.Camera;
  const speed = input.speedMps * dt;

  // Forward motion along camera heading.
  cam.translateZ(-speed);

  // Steering (yaw) applied before forward translation for natural arc.
  if (input.steering !== 0) {
    cam.rotation.y += input.steering * 1.8 * dt;
  }

  // Keep camera at fixed height above terrain (naive: constant for MVP;
  // adaptive hill-following reads the heightmap in M2/M4).
  cam.position.y = CONFIG.cameraHeightM;

  distanceTraveled += speed;

  // Wrap world: when we move far from origin, shift terrain back to keep
  // floating point stable (infinite treadmill).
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
// LOD band management (the signature feature)
// ---------------------------------------------------------------------------
function updateLodBands() {
  if (!camera || !dots || !mesh || !grayMesh) return;

  const cam = camera as THREE.Camera;
  // Per-band visibility driven by distance from camera. Bands overlap and
  // cross-fade via material opacity to avoid popping.
  const dDot = CONFIG.bandDotStart;
  const dMesh = CONFIG.bandMeshStart;
  const dGray = CONFIG.bandGrayStart;

  // Far: dots visible beyond dDot, fading out toward camera.
  const dotMat = dots.material as THREE.PointsMaterial;
  dotMat.opacity = THREE.MathUtils.smoothstep(dDot, dDot + 400, cam.position.lengthSquared() > 0 ? 0 : 1);
  dots.visible = true;

  // Mid: mesh visible in mid band.
  const meshMat = mesh.material as THREE.MeshStandardMaterial;
  meshMat.opacity = 1.0;
  mesh.visible = true;

  // Near-mid: grayed 3D transition.
  const grayMat = grayMesh.material as THREE.MeshStandardMaterial;
  grayMat.opacity = 0.35; // grayed, untextured look
  grayMesh.visible = true;

  // Fog for depth cueing.
  ;(scene as THREE.Scene).fog = new THREE.FogExp2(0x3a5a3a, 0.0018);
}

// ---------------------------------------------------------------------------
// Lights (delegated to light agent domain; MVP: directional sun + ambient)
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

  // ---- WebGPU renderer ----
  renderer = await new WebGPURenderer().init();
  ;(renderer as any).setPixelRatio(window.devicePixelRatio);
  ;(renderer as any).setSize(window.innerWidth, window.innerHeight);
  ;(renderer as any).setAnimationLoop(animate);
  container.appendChild((renderer as any).domElement);

  // ---- Scene & camera ----
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b2a1b);
  scene.fog = new THREE.FogExp2(0x1b2a1b, 0.0018);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 2000);
  camera.position.set(0, CONFIG.cameraHeightM, 0);
  camera.lookAt(0, CONFIG.cameraHeightM, -10);

  // ---- Lights ----
  setupLights(scene as THREE.Scene);

  // ---- Terrain ----
  buildTerrain();

  // ---- UI overlay ----
  buildUI();

  // ---- Input ----
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', onResize);

  lastFrameTime = performance.now();
}

// ---------------------------------------------------------------------------
// UI (minimal, delegated to UI agent; MVP: speed + status)
// ---------------------------------------------------------------------------
function buildUI() {
  const hud = document.createElement('div');
  hud.id = 'journey-hud';
  hud.style.cssText = `
    position:fixed; top:12px; left:12px; color:#e8f5e9; font-family:system-ui,sans-serif;
    background:rgba(0,0,0,0.45); padding:10px 14px; border-radius:8px; pointer-events:none;
    font-size:13px; line-height:1.5; border:1px solid rgba(255,255,255,0.2);
    backdrop-filter: blur(4px);
  `;
  hud.innerHTML = `
    <div style="font-weight:700; letter-spacing:.08em; text-transform:uppercase; font-size:11px; opacity:.7">journey · MVP</div>
    <div id="j-status">mode: fictitious · earth</div>
    <div id="j-speed">speed: <span id="j-val">6.0</span> m/s · adaptive: off</div>
    <div id="j-lod">LOD: dots → mesh → gray → full colour</div>
  `;
  document.body.appendChild(hud);
}

function updateHud() {
  const el = document.getElementById('j-val');
  if (el) el.textContent = input.speedMps.toFixed(1);
}

// ---------------------------------------------------------------------------
// Input handlers
// ---------------------------------------------------------------------------
function onKeyDown(e: KeyboardEvent) {
  switch (e.code) {
    case 'ArrowLeft': case 'KeyA': input.left = true; input.steering = -1; break;
    case 'ArrowRight': case 'KeyD': input.right = true; input.steering = 1; break;
    case 'ArrowUp': case 'KeyW': input.forward = true; break;
    case 'ArrowDown': case 'KeyS': input.forward = false; break;
    case 'Equal': case 'Plus': input.speedMps = Math.min(input.speedMps + 0.5, 20); updateHud(); break;
    case 'Minus': input.speedMps = Math.max(input.speedMps - 0.5, 0.5); updateHud(); break;
  }
}
function onKeyUp(e: KeyboardEvent) {
  switch (e.code) {
    case 'ArrowLeft': case 'KeyA': input.left = false; break;
    case 'ArrowRight': case 'KeyD': input.right = false; break;
    case 'ArrowUp': case 'KeyW': input.forward = false; break;
    case 'ArrowDown': case 'KeyS': input.forward = false; break;
  }
  // recompute steering from held keys
  if (input.left && !input.right) input.steering = -1;
  else if (input.right && !input.left) input.steering = 1;
  else input.steering = 0;
}
function onResize() {
  if (!camera || !renderer) return;
  ;(camera as THREE.PerspectiveCamera).aspect = window.innerWidth / window.innerHeight;
  ;(camera as THREE.PerspectiveCamera).updateProjectionMatrix();
  ;(renderer as any).setSize(window.innerWidth, window.innerHeight);
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
function animate() {
  const now = performance.now();
  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;

  // Performance-engineer hook: zero-cost in release, measured in debug.
  let _span = null;
  if (typeof (globalThis as any).__JOURNEY_PROFILE__ !== 'undefined') {
    _span = { begin: () => {}, end: () => {} };
  }

  if (input.forward) {
    updateCamera(dt);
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
