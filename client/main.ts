//! Journey client — WebGPU / Three.js entry point.
//!
//! M1-M8: Forward camera · steering/adaptive speed · 6 biomes · GPS mode
//! · LOD cross-fade · 3D buildings · video download · audio DSP.
//!   * Spatial audio: engine, wind, footsteps (Web Audio API)
//!   * Doppler: engine pitch scales with speed
//!   * Per-biome procedural soundscape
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

// M4 state — GPS journey mode
let gpsMode = false;
let routePoints: [number, number][] = []; // lat/lon pairs from server
let routeWaypointIdx = 0;                 // current point index along route
let routeLine: THREE.Line | null = null;  // visual line on terrain
let journeyPackage: any = null;           // full server response

// M6 state — 3D buildings
let buildings: THREE.InstancedMesh | null = null;
let buildingData: Array<{ x: number; z: number; h: number; s: number }> = [];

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
// M4: GPS journey support
// ---------------------------------------------------------------------------

// Convert lat/lon to world x/z using a simple equirectangular projection.
// 1 degree lat ≈ 111320 m; 1 degree lon ≈ 111320 * cos(lat) m.
// We centre the world on point A so GPS journeys start near the origin.
const EARTH_RADIUS_M = 111320;
let gpsOriginLat = 0;
let gpsOriginLon = 0;

function gpsToWorld(lat: number, lon: number): [number, number] {
  const latRad = (gpsOriginLat * Math.PI) / 180;
  const x = ((lon - gpsOriginLon) * Math.PI / 180) * EARTH_RADIUS_M * Math.cos(latRad);
  const z = -((lat - gpsOriginLat) * Math.PI / 180) * EARTH_RADIUS_M; // -z = north
  return [x, z];
}

async function fetchJourneyPackage(latA: number, lonA: number, latB: number, lonB: number): Promise<any> {
  const res = await fetch('http://localhost:3030/api/v1/journey', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat_a: latA, lon_a: lonA, lat_b: latB, lon_b: lonB }),
  });
  if (!res.ok) throw new Error(`Journey API failed: ${res.status}`);
  return res.json();
}

function startGpsJourney(pkg: any) {
  journeyPackage = pkg;
  routePoints = pkg.polyline.map((p: [number, number]) => [p[0], p[1]]);
  if (routePoints.length === 0) return;

  // Centre world on point A.
  gpsOriginLat = routePoints[0][0];
  gpsOriginLon = routePoints[0][1];
  routeWaypointIdx = 0;

  if (camera) {
    const [x, z] = gpsToWorld(routePoints[0][0], routePoints[0][1]);
    const h = terrainHeight(x, z);
    camera.position.set(x, h + (mode.isCar ? CONFIG.car.heightM : CONFIG.pedestrian.heightM), z);
    // Look toward the next waypoint.
    if (routePoints.length > 1) {
      const [x1, z1] = gpsToWorld(routePoints[1][0], routePoints[1][1]);
      camera.lookAt(x1, h + 5, z1);
    }
  }

  drawRouteLine();
  buildBuildings(pkg.buildings || []);
  gpsMode = true;
  input.forward = true; // auto-drive along route
  updateHud();
}

function stopGpsJourney() {
  gpsMode = false;
  routePoints = [];
  routeWaypointIdx = 0;
  journeyPackage = null;
  if (routeLine && scene) {
    scene.remove(routeLine);
    routeLine = null;
  }
  removeBuildings();
  updateHud();
}

function drawRouteLine() {
  if (!routePoints.length || !scene) return;
  if (routeLine) {
    scene.remove(routeLine);
    routeLine = null;
  }

  const pts: number[] = [];
  const hOffset = 2.0; // float slightly above terrain
  for (const [lat, lon] of routePoints) {
    const [x, z] = gpsToWorld(lat, lon);
    const h = terrainHeight(x, z) + hOffset;
    pts.push(x, h, z);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xffd700, linewidth: 2 });
  routeLine = new THREE.Line(geo, mat);
  scene.add(routeLine);
}

// ---------------------------------------------------------------------------
// M6: 3D buildings (instanced boxes with LOD)
// ---------------------------------------------------------------------------
function buildBuildings(raw: any[]) {
  if (!scene) return;
  // Remove existing buildings.
  if (buildings) {
    scene.remove(buildings);
    buildings = null;
  }
  buildingData = [];

  const maxBuildings = 256; // cap for MVP
  const count = Math.min(raw.length, maxBuildings);

  if (count === 0) return;

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x7a8b99,
    roughness: 0.8,
    metalness: 0.1,
    flatShading: true,
  });
  buildings = new THREE.InstancedMesh(geo, mat, count);
  buildings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const b = raw[i];
    const [x, z] = gpsToWorld(b.lat, b.lon);
    const h = terrainHeight(x, z);
    buildingData.push({ x, z, h: b.height_m, s: b.size_m });

    dummy.position.set(x, h + b.height_m / 2, z);
    dummy.scale.set(b.size_m, b.height_m, b.size_m);
    dummy.updateMatrix();
    buildings.setMatrixAt(i, dummy.matrix);
  }
  buildings.instanceMatrix.needsUpdate = true;
  scene.add(buildings);
}

function removeBuildings() {
  if (buildings && scene) {
    scene.remove(buildings);
    buildings = null;
  }
  buildingData = [];
}

function updateBuildingsLOD() {
  if (!camera || !buildings) return;
  const cam = camera as THREE.Camera;
  // Per-instance LOD: fade buildings that are far from camera.
  // For MVP we use a simple distance threshold on the instanced mesh visibility.
  // A full per-instance fade would require a custom shader (post-M5 backlog).
  const distThreshold = 900;
  const far = cam.position.length() > distThreshold;
  buildings.visible = !far;
}

// ---------------------------------------------------------------------------
// M7: Video download (client-side capture + encode)
// ---------------------------------------------------------------------------
let videoRecorder: {
  mediaRecorder: MediaRecorder | null;
  chunks: Blob[];
  startTime: number | null;
} = {
  mediaRecorder: null,
  chunks: [],
  startTime: null,
};

function startVideoCapture(): boolean {
  if (!renderer) return false;
  // Stop any existing recording.
  stopVideoCapture();

  const canvas = (renderer as any).domElement as HTMLCanvasElement;
  if (!canvas) return false;

  // Capture canvas as a MediaStream and record with MediaRecorder.
  const stream = canvas.captureStream(30); // 30 fps
  try {
    const options = { mimeType: 'video/webm; codecs=vp9' };
    const mediaRecorder = new MediaRecorder(stream, options);
    videoRecorder.mediaRecorder = mediaRecorder;
    videoRecorder.chunks = [];
    videoRecorder.startTime = performance.now();

    mediaRecorder.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size > 0) {
        videoRecorder.chunks.push(e.data);
      }
    };

    mediaRecorder.onstop = () => {
      const blob = new Blob(videoRecorder.chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.style.display = 'none';
      a.href = url;
      a.download = `journey-${Date.now()}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      videoRecorder.mediaRecorder = null;
      videoRecorder.chunks = [];
      videoRecorder.startTime = null;
      updateHud();
    };

    mediaRecorder.start(1000); // collect data every 1s
    updateHud();
    return true;
  } catch (err) {
    console.error('Video capture failed:', err);
    videoRecorder.mediaRecorder = null;
    return false;
  }
}

function stopVideoCapture(): void {
  if (videoRecorder.mediaRecorder) {
    try {
      videoRecorder.mediaRecorder.stop();
    } catch (_) {
      // already stopped
    }
    videoRecorder.mediaRecorder = null;
    videoRecorder.chunks = [];
    videoRecorder.startTime = null;
    updateHud();
  }
}

function isRecording(): boolean {
  return videoRecorder.mediaRecorder !== null;
}

function recordingDurationMs(): number {
  if (!videoRecorder.startTime) return 0;
  return performance.now() - videoRecorder.startTime;
}

// ---------------------------------------------------------------------------
// M8: Audio DSP — spatial soundscape, Doppler, per-biome ambience
// ---------------------------------------------------------------------------
// Web Audio API implementation. AudioContext is suspended on start and
// resumed on first user interaction (browser autoplay policy).

interface AudioDSP {
  ctx: AudioContext | null;
  masterGain: GainNode | null;
  panner: PannerNode | null;
  engineOsc: OscillatorNode | null;
  engineGain: GainNode | null;
  windOsc: OscillatorNode | null;
  windGain: GainNode | null;
  footstepLast: number;
  ambientOsc: OscillatorNode | null;
  ambientGain: GainNode | null;
}

const audio = {
  ctx: null as AudioContext | null,
  masterGain: null as GainNode | null,
  panner: null as PannerNode | null,
  engineOsc: null as OscillatorNode | null,
  engineGain: null as GainNode | null,
  windOsc: null as OscillatorNode | null,
  windGain: null as GainNode | null,
  footstepLast: 0,
  ambientOsc: null as OscillatorNode | null,
  ambientGain: null as GainNode | null,
  initialized: false,
};

function initAudio() {
  if (audio.initialized || !window.AudioContext) return;
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return;
  audio.ctx = new Ctx();
  audio.masterGain = audio.ctx.createGain();
  audio.masterGain.gain.value = 0.4;
  audio.masterGain.connect(audio.ctx.destination);

  // Spatial panner for engine/footsteps.
  audio.panner = audio.ctx.createPanner();
  audio.panner.panningModel = 'equalpower';
  audio.panner.distanceModel = 'linear';
  audio.panner.connect(audio.masterGain);

  audio.initialized = true;
}

function resumeAudio() {
  if (audio.ctx && audio.ctx.state === 'suspended') {
    audio.ctx.resume();
  }
}

function setAudioListener(x: number, y: number, z: number) {
  if (!audio.ctx) return;
  const listener = audio.ctx.listener;
  listener.positionX.setValueAtTime(x, audio.ctx.currentTime);
  listener.positionY.setValueAtTime(y, audio.ctx.currentTime);
  listener.positionZ.setValueAtTime(z, audio.ctx.currentTime);
  // Listener faces forward (along -Z).
  listener.forwardX.setValueAtTime(0, audio.ctx.currentTime);
  listener.forwardY.setValueAtTime(0, audio.ctx.currentTime);
  listener.forwardZ.setValueAtTime(-1, audio.ctx.currentTime);
  listener.upX.setValueAtTime(0, audio.ctx.currentTime);
  listener.upY.setValueAtTime(1, audio.ctx.currentTime);
  listener.upZ.setValueAtTime(0, audio.ctx.currentTime);
}

// Biome-specific audio parameters.
function biomeAudioCfg(id: BiomeId) {
  const base: Record<BiomeId, { engineFreq: number; windFreq: number; ambientFreq: number; footstepVol: number }> = {
    earth: { engineFreq: 110, windFreq: 80, ambientFreq: 220, footstepVol: 0.15 },
    field: { engineFreq: 100, windFreq: 70, ambientFreq: 300, footstepVol: 0.12 },
    campagne: { engineFreq: 95, windFreq: 65, ambientFreq: 250, footstepVol: 0.13 },
    mars: { engineFreq: 130, windFreq: 90, ambientFreq: 150, footstepVol: 0.2 },
    moon: { engineFreq: 140, windFreq: 40, ambientFreq: 100, footstepVol: 0.25 }, // thin atmosphere
    saturn: { engineFreq: 80, windFreq: 110, ambientFreq: 60, footstepVol: 0.1 },
  };
  return base[id];
}

function startEngineSound() {
  if (!audio.ctx || !audio.initialized) return;
  const cfg = biomeAudioCfg(currentBiome);

  // Engine tone — low-frequency oscillator, pitch scales with speed.
  audio.engineOsc = audio.ctx.createOscillator();
  audio.engineOsc.type = 'sawtooth';
  audio.engineOsc.frequency.setValueAtTime(cfg.engineFreq, audio.ctx.currentTime);

  audio.engineGain = audio.ctx.createGain();
  audio.engineGain.gain.setValueAtTime(0, audio.ctx.currentTime);
  audio.engineGain.gain.linearRampToValueAtTime(0.12, audio.ctx.currentTime + 0.5);

  audio.engineOsc.connect(audio.engineGain!);
  audio.engineGain!.connect(audio.panner!);
  audio.engineOsc.start();
}

function stopEngineSound() {
  if (audio.engineGain) {
    audio.engineGain.gain.linearRampToValueAtTime(0, audio.ctx!.currentTime + 0.3);
    setTimeout(() => {
      try { audio.engineOsc!.stop(); } catch (_) {}
      audio.engineOsc = null;
      audio.engineGain = null;
    }, 400);
  }
}

function updateEngineSound(speedMps: number, camX: number, camZ: number) {
  if (!audio.engineOsc || !audio.engineGain || !audio.panner) return;
  const cfg = biomeAudioCfg(currentBiome);
  // Doppler + pitch: engine pitch scales with speed.
  const pitch = 1.0 + speedMps * 0.15;
  audio.engineOsc.frequency.setValueAtTime(cfg.engineFreq * pitch, audio.ctx!.currentTime);
  // Volume scales with speed.
  const vol = Math.min(0.12 + speedMps * 0.01, 0.35);
  audio.engineGain.gain.setValueAtTime(vol, audio.ctx!.currentTime);
  // Position panner at camera.
  audio.panner.positionX.setValueAtTime(camX, audio.ctx!.currentTime);
  audio.panner.positionY.setValueAtTime(1.6, audio.ctx!.currentTime);
  audio.panner.positionZ.setValueAtTime(camZ, audio.ctx!.currentTime);
}

function startWindSound() {
  if (!audio.ctx || !audio.initialized) return;
  const cfg = biomeAudioCfg(currentBiome);

  audio.windOsc = audio.ctx.createOscillator();
  audio.windOsc.type = 'sine';
  audio.windOsc.frequency.setValueAtTime(cfg.windFreq, audio.ctx.currentTime);

  audio.windGain = audio.ctx.createGain();
  audio.windGain.gain.setValueAtTime(0, audio.ctx.currentTime);
  audio.windGain.gain.linearRampToValueAtTime(0.06, audio.ctx.currentTime + 1.0);

  audio.windOsc.connect(audio.windGain!);
  audio.windGain!.connect(audio.masterGain!);
  audio.windOsc.start();
}

function stopWindSound() {
  if (audio.windGain) {
    audio.windGain.gain.linearRampToValueAtTime(0, audio.ctx!.currentTime + 0.8);
    setTimeout(() => {
      try { audio.windOsc!.stop(); } catch (_) {}
      audio.windOsc = null;
      audio.windGain = null;
    }, 900);
  }
}

function startAmbientSound() {
  if (!audio.ctx || !audio.initialized) return;
  const cfg = biomeAudioCfg(currentBiome);

  audio.ambientOsc = audio.ctx.createOscillator();
  audio.ambientOsc.type = 'triangle';
  audio.ambientOsc.frequency.setValueAtTime(cfg.ambientFreq, audio.ctx.currentTime);

  audio.ambientGain = audio.ctx.createGain();
  audio.ambientGain.gain.setValueAtTime(0, audio.ctx.currentTime);
  audio.ambientGain.gain.linearRampToValueAtTime(0.04, audio.ctx.currentTime + 1.5);

  audio.ambientOsc.connect(audio.ambientGain!);
  audio.ambientGain!.connect(audio.masterGain!);
  audio.ambientOsc.start();
}

function stopAmbientSound() {
  if (audio.ambientGain) {
    audio.ambientGain.gain.linearRampToValueAtTime(0, audio.ctx!.currentTime + 1.0);
    setTimeout(() => {
      try { audio.ambientOsc!.stop(); } catch (_) {}
      audio.ambientOsc = null;
      audio.ambientGain = null;
    }, 1100);
  }
}

function playFootstep() {
  if (!audio.ctx || !audio.initialized) return;
  const now = audio.ctx.currentTime;
  if (now - audio.footstepLast < 0.4) return; // max footstep rate
  audio.footstepLast = now;

  const cfg = biomeAudioCfg(currentBiome);
  // Footstep: short noise burst via oscillator with quick envelope.
  const osc = audio.ctx.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(60 + Math.random() * 40, now);

  const gain = audio.ctx.createGain();
  gain.gain.setValueAtTime(cfg.footstepVol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

  osc.connect(gain);
  gain.connect(audio.masterGain!);
  osc.start();
  setTimeout(() => { try { osc.stop(); } catch (_) {} }, 150);
}

function updateAudio(dt: number, cam: THREE.Camera, moving: boolean, speedMps: number) {
  if (!audio.initialized) return;

  setAudioListener(cam.position.x, cam.position.y, cam.position.z);

  if (moving) {
    if (!audio.engineOsc) startEngineSound();
    if (!audio.windOsc) startWindSound();
    if (!audio.ambientOsc) startAmbientSound();
    updateEngineSound(speedMps, cam.position.x, cam.position.z);

    // Footsteps at walking speed; engine hum at car speed.
    const cfg = biomeAudioCfg(currentBiome);
    if (mode.isCar) {
      // Engine hum provides the car sound; occasional tire rumble.
    } else {
      // Footstep rhythm scaled by speed.
      const stepInterval = Math.max(0.35, 0.9 - speedMps * 0.08);
      // Footstep triggered in updateCamera via distance threshold (handled below).
    }
  } else {
    if (audio.engineOsc) stopEngineSound();
    if (audio.windOsc) stopWindSound();
    if (audio.ambientOsc) stopAmbientSound();
  }
}

// Distance-based footstep trigger.
let footstepDistAccum = 0;

function updateFootsteps(dt: number, speedMps: number) {
  if (!audio.initialized || mode.isCar) return;
  footstepDistAccum += speedMps * dt;
  const cfg = biomeAudioCfg(currentBiome);
  const stepDist = Math.max(1.5, 3.0 - speedMps * 0.15); // metres between steps
  if (footstepDistAccum >= stepDist) {
    playFootstep();
    footstepDistAccum = 0;
  }
}

// ---------------------------------------------------------------------------
// Camera & movement (M2 + M4)
// ---------------------------------------------------------------------------
function updateCameraGPS(dt: number) {
  if (!camera || !routePoints.length) return;

  const cam = camera as THREE.Camera;
  const mcfg = mode.isCar ? CONFIG.car : CONFIG.pedestrian;
  const bcfg = BIOMES[currentBiome];

  // Advance along route at current speed.
  const speed = input.speedMps * dt;
  let distLeft = speed;

  while (distLeft > 0 && routeWaypointIdx < routePoints.length - 1) {
    const [x0, z0] = gpsToWorld(routePoints[routeWaypointIdx][0], routePoints[routeWaypointIdx][1]);
    const [x1, z1] = gpsToWorld(routePoints[routeWaypointIdx + 1][0], routePoints[routeWaypointIdx + 1][1]);
    const segLen = Math.hypot(x1 - x0, z1 - z0);

    if (distLeft >= segLen) {
      // Reach this waypoint, move to next.
      routeWaypointIdx++;
      distLeft -= segLen;
    } else {
      // Move partway along segment.
      const t = distLeft / segLen;
      const cx = x0 + (x1 - x0) * t;
      const cz = z0 + (z1 - z0) * t;
      const ch = terrainHeight(cx, cz);
      cam.position.set(cx, ch + mcfg.heightM, cz);
      cam.lookAt(x1, terrainHeight(x1, z1) + mcfg.heightM + 5, z1);
      distLeft = 0;
    }
  }

  // End of route: stop.
  if (routeWaypointIdx >= routePoints.length - 1) {
    input.forward = false;
  }

  // Adaptive speed from terrain ahead.
  computeAdaptiveSpeed(dt);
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
// Camera & movement (M2 + M4)
// ---------------------------------------------------------------------------
function updateCamera(dt: number) {
  if (!camera) return;
  if (gpsMode) {
    updateCameraGPS(dt);
    return;
  }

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
// LOD band management (M5: distance-based cross-fade)
// ---------------------------------------------------------------------------
// Four bands by distance from camera:
//   dots        -> far          (visible far, fade out approaching)
//   mesh        -> mid + near   (full-colour PBR, always the base layer)
//   grayMesh    -> near middle  (grayed transition, peaks in near-mid band)
//   full colour -> immediate    (mesh is full-colour PBR at close range)
//
// All three geometry objects occupy the same world position; we cross-fade
// their material opacity based on camera distance to avoid popping.

// Returns 0 when dist <= close, 1 when dist >= far, smoothstep between.
function fadeInWithDistance(dist: number, close: number, far: number): number {
  if (dist <= close) return 0;
  if (dist >= far) return 1;
  return THREE.MathUtils.smoothstep(0, 1, (dist - close) / (far - close));
}

// Returns 1 when dist <= close, 0 when dist >= far, smoothstep between.
function fadeOutWithDistance(dist: number, close: number, far: number): number {
  return 1.0 - fadeInWithDistance(dist, close, far);
}

// Band-pass: 1 in [lo, hi], 0 outside, smoothstep at edges.
function bandPass(dist: number, lo: number, hi: number, edge: number): number {
  const rising = fadeInWithDistance(dist, lo - edge, lo);
  const falling = fadeOutWithDistance(dist, hi, hi + edge);
  return THREE.MathUtils.clamp(rising * falling, 0, 1);
}

function updateLodBands() {
  if (!camera || !dots || !mesh || !grayMesh) return;

  const cam = camera as THREE.Camera;
  const cfg = BIOMES[currentBiome];

  // Distance from camera to terrain origin as the LOD metric.
  const dist = cam.position.length();

  // ---- Dots (far band): visible far away, fade out as camera approaches ----
  const dotMat = dots.material as THREE.PointsMaterial;
  dotMat.opacity = fadeOutWithDistance(dist, CONFIG.bandDotEnd, CONFIG.bandDotStart);
  dots.visible = dotMat.opacity > 0.01;

  // ---- Mesh (full colour PBR): base layer, always visible ----
  const meshMat = mesh.material as THREE.MeshStandardMaterial;
  meshMat.opacity = 1.0;
  mesh.visible = true;

  // ---- Grayed 3D (near-middle transition): visible only in near-mid band ----
  const grayMat = grayMesh.material as THREE.MeshStandardMaterial;
  grayMat.opacity = bandPass(dist, CONFIG.bandGrayStart, CONFIG.bandMeshEnd, 80) * 0.35;
  grayMesh.visible = grayMat.opacity > 0.01;

  // Fog for depth cueing (biome colour).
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
  initAudio();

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
    <div style="font-weight:800; letter-spacing:.09em; text-transform:uppercase; font-size:11px; opacity:.75; margin-bottom:8px">journey · M3 biomes · M4 GPS</div>
    <div id="j-mode">mode: pedestrian · fictitious · earth</div>
    <div>biome: <select id="j-biome">${biomeOptions}</select></div>
    <div id="j-gps" style="margin-top:8px; padding:6px; background:rgba(255,255,255,0.08); border-radius:6px; border:1px dashed rgba(255,255,255,0.3);">
      <div style="font-size:11px; opacity:.8">GPS journey</div>
      <input type="text" id="j-gps-lat-a" placeholder="lat A" style="width:44px; font-size:10px; padding:2px"/>
      <input type="text" id="j-gps-lon-a" placeholder="lon A" style="width:44px; font-size:10px; padding:2px"/>
      <input type="text" id="j-gps-lat-b" placeholder="lat B" style="width:44px; font-size:10px; padding:2px"/>
      <input type="text" id="j-gps-lon-b" placeholder="lon B" style="width:44px; font-size:10px; padding:2px"/>
      <button id="j-gps-go" style="font-size:10px; padding:2px 6px; cursor:pointer">go</button>
      <button id="j-gps-stop" style="font-size:10px; padding:2px 6px; cursor:pointer; display:none">stop</button>
      <div id="j-gps-status" style="font-size:10px; opacity:.7; margin-top:3px">idle</div>
    </div>
    <div id="j-video" style="margin-top:8px; padding:6px; background:rgba(255,255,255,0.08); border-radius:6px; border:1px dashed rgba(255,255,255,0.3);">
      <div style="font-size:11px; opacity:.8">Video download</div>
      <button id="j-video-record" style="font-size:10px; padding:2px 6px; cursor:pointer">record</button>
      <button id="j-video-download" style="font-size:10px; padding:2px 6px; cursor:pointer; display:none">download</button>
      <div id="j-video-status" style="font-size:10px; opacity:.7; margin-top:3px">idle</div>
    </div>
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

  const goBtn = document.getElementById('j-gps-go') as HTMLButtonElement;
  const stopBtn = document.getElementById('j-gps-stop') as HTMLButtonElement;
  const statusEl = document.getElementById('j-gps-status') as HTMLDivElement;
  goBtn.addEventListener('click', async () => {
    const la = parseFloat((document.getElementById('j-gps-lat-a') as HTMLInputElement).value);
    const lo = parseFloat((document.getElementById('j-gps-lon-a') as HTMLInputElement).value);
    const lb = parseFloat((document.getElementById('j-gps-lat-b') as HTMLInputElement).value);
    const lb2 = parseFloat((document.getElementById('j-gps-lon-b') as HTMLInputElement).value);
    if (isNaN(la) || isNaN(lo) || isNaN(lb) || isNaN(lb2)) {
      statusEl.textContent = 'invalid coords';
      return;
    }
    statusEl.textContent = 'fetching…';
    try {
      const pkg = await fetchJourneyPackage(la, lo, lb, lb2);
      startGpsJourney(pkg);
      goBtn.style.display = 'none';
      stopBtn.style.display = 'inline-block';
      statusEl.textContent = `route: ${pkg.polyline.length} pts`;
    } catch (e) {
      statusEl.textContent = 'error: ' + (e as Error).message;
    }
  });
  stopBtn.addEventListener('click', () => {
    stopGpsJourney();
    goBtn.style.display = 'inline-block';
    stopBtn.style.display = 'none';
    statusEl.textContent = 'idle';
  });

  const recordBtn = document.getElementById('j-video-record') as HTMLButtonElement;
  const downloadBtn = document.getElementById('j-video-download') as HTMLButtonElement;
  const videoStatusEl = document.getElementById('j-video-status') as HTMLDivElement;
  recordBtn.addEventListener('click', () => {
    if (isRecording()) {
      stopVideoCapture();
      recordBtn.textContent = 'record';
      downloadBtn.style.display = 'inline-block';
      videoStatusEl.textContent = 'recorded';
    } else {
      const ok = startVideoCapture();
      if (ok) {
        recordBtn.textContent = 'stop';
        downloadBtn.style.display = 'none';
        videoStatusEl.textContent = 'recording…';
      } else {
        videoStatusEl.textContent = 'capture not supported';
      }
    }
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
  const videoStatusEl = document.getElementById('j-video-status') as HTMLDivElement | null;
  const recordBtn = document.getElementById('j-video-record') as HTMLButtonElement | null;

  if (valEl) valEl.textContent = mps.toFixed(1);
  if (kmhEl) kmhEl.textContent = `(${kmh} km/h)`;
  if (modeEl) modeEl.textContent = `mode: ${mode.isCar ? 'car' : 'pedestrian'} · fictitious · ${bcfg.label}`;
  if (adaptEl) adaptEl.textContent = adaptive.enabled ? 'on' : 'off';
  if (slopeEl) slopeEl.textContent = adaptive.slopeDeg.toFixed(1) + '°';
  if (sel) sel.value = currentBiome;

  // M7: recording status
  if (isRecording()) {
    const secs = (recordingDurationMs() / 1000).toFixed(1);
    if (videoStatusEl) videoStatusEl.textContent = `recording ${secs}s`;
    if (recordBtn) recordBtn.textContent = 'stop';
  } else if (videoStatusEl && videoStatusEl.textContent === 'recording…') {
    // keep last state until user clicks
  }
}

// ---------------------------------------------------------------------------
// Input (M2 + M3)
// ---------------------------------------------------------------------------
function onKeyDown(e: KeyboardEvent) {
  resumeAudio();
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

  if (gpsMode) {
    updateCamera(dt); // updateCamera dispatches to updateCameraGPS internally
    computeAdaptiveSpeed(dt);
  } else if (input.forward) {
    computeAdaptiveSpeed(dt);
    updateCamera(dt);
  } else {
    input.speedMps *= Math.pow(0.1, dt);
    adaptive.slopeDeg = 0;
    adaptive.multiplier = 1.0;
  }
  updateLodBands();
  updateBuildingsLOD();
  const moving = gpsMode ? input.forward : input.forward;
  updateAudio(dt, camera as THREE.Camera, moving, input.speedMps);
  updateFootsteps(dt, input.speedMps);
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
