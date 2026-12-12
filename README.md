# Journey — Open-World / Open-Word Journey Generator

**Repo:** git@github.com:abscisys/journey.git  
**Stack:** Rust server (axum + tokio) + WebGPU client (Three.js / WGSL)  
**License:** MIT

## Vision
A browser-based journey generator where the camera moves forward/left/right like a pedestrian or car driver. Rendering fidelity varies by distance: far = dots, far-middle = 3D mesh, near-middle = grayed 3D, immediate = full colour PBR. Supports fictitious landscapes (Earth/city/field/campagne/Mars/Moon/Saturn) and GPS-driven journeys between two coordinates using satellite imagery, street pictures, OSM buildings, and maps. Output: live on the webpage or downloadable video.

## Stack (adopted — Prop 1)
| Layer | Tech |
|-------|------|
| Client renderer | WebGPU via Three.js `WebGPURenderer` + WGSL |
| Client app | TypeScript + Vite |
| Server | Rust + axum + tokio |
| Post-quantum crypto | ML-KEM-768 / ML-DSA-65 (`pqcrypto`) |
| Profiling | Custom zero-cost release lib (`harness/profiling-lib`) |

## Harness agents
Movie realisation · light management · 3D mapping · 3D rendering · execution performance · DSP · architecture · security (post-quantum).

## Quick start

### Prerequisites
- **Node.js** (for the client)
- **Rust** toolchain (for the server)

### Client — live preview (dev server)
```bash
cd client
npm install
npm run dev          # http://localhost:5173
```
Open Chrome/Edge (WebGPU required). Controls: WASD/arrows steer, +/- speed, C = car/pedestrian, V = adaptive toggle, dropdown = biome.

### Client — production build
```bash
cd client
npm run build        # output: ../dist/ (repo root)
```
Then serve `dist/` with any static server, e.g. `npx serve dist` from the repo root.

### Server
```bash
cargo run --release  # runs from repo root; binary at target/release/journey-server
                     # listens on http://0.0.0.0:3030
```

### Full journey experience (M1–M6)
1. Start the server: `cargo run --release` (or run `target/release/journey-server.exe`)
2. Serve the client: `npx serve dist` (from repo root) → `http://localhost:5000`
3. Open `http://localhost:5000` in Chrome/Edge (WebGPU required)
4. GPS mode: enter lat/lon A + lat/lon B, click **go**; camera auto-drives along the route

### Endpoints
- `GET /health`
- `POST /api/v1/journey` — returns `{ journey_id, polyline, elevation_m, buildings[], tile_meta }`
- `POST /api/v1/session/pq` — post-quantum Kyber-1024 + Dilithium-5 hybrid session setup

## Project plan
See `docs/project-plan.md` — MVP first, then parallel milestones, each feature on its own branch, merged after 4-agent review (architect, security, performance, tech experts).

## Docs
- `docs/initial-prompt.md` — original request
- `docs/synopsis.md` — detailed synopsis
- `docs/data-sources.md` — free APIs & data sources
- `docs/architecture.md` — client/server split, parallelization
- `docs/project-plan.md` — PM action plan
