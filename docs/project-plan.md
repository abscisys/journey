# Journey — Project Plan (PM Action Plan)

**Stack:** Rust server + WebGPU client (Three.js / WGSL)  
**Method:** Parallelism-favouring. MVP first, then milestones each adding end-user value.  
**Each feature = its own git branch.** Branches can be developed in parallel; merged to `main` after the 4-agent review passes.

---

## 1. Milestone overview

| ID | Milestone | Deliverable (user-facing value) | Branch | Depends on |
|----|-----------|--------------------------------|--------|------------|
| M0 | Project scaffold + harness | Repo, .gitignore, CI, docs, agent review templates | `m0-scaffold` | — |
| M1 | MVP: fictitious Earth forward journey | Browser page: forward-only camera, dot→mesh LOD, live WebGPU render, Rust health API | `m1-mvp-earth-forward` | M0 |
| M2 | Steering + speed control | Smooth steering, fixed & adaptive (slope) speed, car/pedestrian mode, HUD | `m2-steering-speed` | M1 | Done |
| M3 | Biomes | 6 biomes (earth/field/campagne/mars/moon/saturn) palettes, sky/fog, noise params, UI picker | `m3-biomes` | M1 | Done |
| M4 | GPS mode — route + elevation + satellite | Real journey from 2 GPS coords: route, elevation profile, satellite texture; client polyline following | `m4-gps-route-imagery` | M1, M3 | Done |
| M5 | LOD bands complete | Distance-based cross-fade: dots → mesh → grayed → full colour PBR | `m5-lod-bands` | M1, M3 | Done |
| M6 | 3D buildings + street imagery | OSM building extrusion (instanced boxes), street imagery stub | `m6-buildings-streetview` | M4, M5 | Done |
| M7 | Video download | Client-side MediaRecorder capture (VP9 WebM), record/stop/download, HUD recording timer | `m7-video-download` | M5 | Done |
| M8 | Audio DSP soundscape | Web Audio API: spatial engine/wind/footsteps, Doppler, per-biome ambience | `m8-audio-dsp` | M5 | Done |
| M9 | Hardening & profiling | Rate limiting, CI workflow, profiling warnings fixed, profiling wired to endpoints | `m9-hardening` | M1..M8 | Done |

**Estimated total:** ~14–16 weeks of parallel team effort; M1–M3 can run concurrently after M0.

---

## 2. Detailed task table (per milestone)

### M0 — Scaffold & harness
- T0.01 Init git repo; `.gitignore` (Rust + Node/Web + IDE/OS)
- T0.02 `docs/initial-prompt.md`, `docs/synopsis.md`, `docs/data-sources.md`, `docs/architecture.md`
- T0.03 `harness/agents/` stubs: movie, light, mapping, render, perf, dsp, arch, security
- T0.04 `harness/profiling-lib/` — zero-cost release profiling crate
- T0.05 CI workflow: build + test + `cargo audit` + `npm audit`
- T0.06 Agent review templates (solution architect, cyber security, performance engineer, tech experts)

### M1 — MVP: fictitious Earth forward journey
- T1.01 Rust server: health endpoint + static asset server
- T1.02 Client: Three.js WebGPURenderer boilerplate, fullscreen canvas
- T1.03 Client: forward-moving camera (pedestrian height)
- T1.04 Client: procedural Earth terrain noise (Simplex/FBM), dot LOD far, mesh LOD near
- T1.05 Client: cross-fade between dot and mesh bands
- T1.06 Harness: render-agent + perf-agent validate frame budget

### M2 — Steering + speed control
- T2.01 Input: keyboard/gamepad/touch left/right steering
- T2.02 Speed: fixed m/s slider
- T2.03 Speed: adaptive (slope from heightmap → walk slows uphill)
- T2.04 Camera: car vs pedestrian eye-height toggle

### M3 — Biomes
- T3.01 Biome preset JSON: Earth city, field, campagne, Mars, Moon, Saturn
- T3.02 Colour palettes, ground textures, skybox/spacebox per biome
- T3.03 Terrain noise parameters per biome (dunes, craters, red regolith, rings hint for Saturn)
- T3.04 UI biome picker

### M4 — GPS mode: route + elevation + satellite
- T4.01 Rust: route resolver (OSRM self-hosted / ORS free tier)
- T4.02 Rust: elevation sampler (OpenTopoData / SRTM)
- T4.03 Rust: satellite tile fetcher + cache (Esri World Imagery)
- T4.04 Client: GPS input form (lat/lon A + B)
- T4.05 Client: consume journey package, drive camera along polyline
- T4.06 Client: texture satellite tiles onto terrain

### M5 — LOD bands complete
- T5.01 Grayed 3D band (depth/normal pre-pass, grayscale, transition zone)
- T5.02 Full-colour PBR foreground (albedo, directional light, shadows)
- T5.03 Cross-fade all four bands; no popping
- T5.04 Light-agent: sun/moon direction per biome + time of day

### M6 — 3D buildings + street imagery
- T6.01 Rust: Overpass building footprints + heights → extrusion
- T6.02 Client: instanced building geometry, LOD-aware
- T6.03 Rust: street imagery keyframes (Mapillary/KartaView)
- T6.04 Client: project street imagery onto facade geometry

### M7 — Video download
- T7.01 Client: capture render frames (WebCodecs or canvas frames)
- T7.02 Server: video encode endpoint (ffmpeg/Rust) OR client WebCodecs encode
- T7.03 Download button + progress; signed download token (PQ)

### M8 — Audio DSP
- T8.01 DSP worker: spatial footsteps / engine / wind
- T8.02 Doppler tied to speed; per-biome ambience
- T8.03 Sync audio with video export

### M9 — Hardening & profiling
- T9.01 PQ session: ML-KEM + ML-DSA handshake
- T9.02 Zero-cost profiling crate wired into server + client WASM
- T9.03 Perf-agent + tech-agent fix loop (review findings → fixes)
- T9.04 Security-agent audit; dependency SBOM
- T9.05 Load test GPS fusion pipeline under concurrency

---

## 3. Parallelism rules

- M1, M2, M3 share `m1-mvp-earth-forward` as base; M2 and M3 branch from M1's merge point and proceed in parallel.
- M4, M5, M6, M7, M8 each own branches and can be implemented in parallel once their deps merge.
- The harness merges only after all four agent reviews pass on a branch.
- `m9-hardening` runs last, across the whole tree.

---

## 4. Definition of done (per milestone)

- Code on feature branch, builds clean (`cargo build --release`, `npm run build`)
- Unit/integration tests pass
- 4-agent review signed off (architect, security, performance, tech experts)
- Perf budget met (target: ≥ 60 fps at 1080p on client; server ≤ 50 ms p95 for journey package)
- Merged to `main` via PR; tag `v<milestone>`
