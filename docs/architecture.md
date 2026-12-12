# Journey — High-Level Architecture

**Stack:** Rust server + WebGPU client (Three.js / WGSL)  
**Goal:** Define what runs on the webpage vs servers, how work is parallelized, and the technology rationale.

---

## 1. Technology selection (adopted)

| Layer | Technology | Rationale |
|-------|------------|-----------|
| Client rendering | **WebGPU** via Three.js `WebGPURenderer` + WGSL shaders | Modern, low-overhead GPU compute; ideal for the dot→mesh→gray→full-colour LOD pipeline; compute shaders for tile culling and noise |
| Client app | TypeScript + vanilla Three.js (no heavy framework) | Minimal bundle, full WebGPU control |
| Client workers | Web Workers (tile decode, audio DSP) | Off-main-thread work; render thread stays at 60 fps |
| Server | **Rust** | Memory safety, performance, `pqcrypto`/`ring` for post-quantum, Rayon for parallel tile processing, WASM potential |
| Server API | REST + WebSocket (tokio + axum) | Async concurrency for tile/route/imagery fetching |
| Data format | Protobuf (compact) + JSON (debug) | Efficient tile/geometry payloads |
| Video encoding | Server-side (Rust ffmpeg wrapper or `rusty_ffmpeg`) or client WebCodecs | Downloadable journey video |
| Post-quantum crypto | ML-KEM (Kyber) / ML-DSA (Dilithium) via `pqcrypto` or `liboqs` | Hybrid PQ + classical TLS for session setup |
| Profiling | Custom Rust profiling library, `#[cfg(not(debug_assertions))]` zero-cost | Zero overhead in release builds |

---

## 2. Client vs server responsibilities

### Client (webpage)
- Camera locomotion (forward / left / right / speed / adaptive slope)
- WebGPU render loop: LOD band selection, instanced dots/mesh, PBR full-colour foreground
- Post-processing (tonemapping, bloom per biome, fog)
- Audio DSP (spatial footsteps/engine/wind, Doppler)
- UI (terrain/biome picker, GPS inputs, speed slider, record/download)
- Optional client-side video capture (WebCodecs → MP4/WebM fallback)
- **Does NOT** fetch raw satellite/OSM data directly (privacy + rate limits + CORS)

### Server (Rust)
- GPS route resolution (OSRM/Valhalla/ORS)
- Elevation sampling (OpenTopoData/SRTM)
- Satellite tile fetching + caching (Esri/Bing/Mapbox)
- Street imagery keyframe fetch (Mapillary/KartaView)
- OSM building footprint fetch + 3D extrusion (glTF or instancing params)
- Tile pyramid packaging & delivery to client
- Post-quantum authenticated session establishment
- Optional server-side video encoding from client frame stream
- Rate-limit & quota management per free API

---

## 3. Data flow (GPS journey)

```
User: GPS A + GPS B
    │
    ▼
[Rust Server] Route API (OSRM) ──► polyline
    │
    ├─► Elevation API ──► ele per point ──► adaptive speed profile
    ├─► Satellite tiles ──► cached texture pyramid ──► client
    ├─► Overpass (OSM buildings) ──► extrude ──► glTF/instancing ──► client
    └─► Street imagery ──► project on facades ──► client textures
    │
    ▼
Journey package (protobuf): route + tiles + geometry + audio cues
    │
    ▼ (HTTPS + PQ session)
[Client] WebGPU render ──► live canvas OR frame stream ──► video encode ──► download
```

---

## 4. Parallelization strategy

| Domain | Parallelism mechanism |
|--------|----------------------|
| Server tile fetching | Rayon thread pool; concurrent HTTP clients per API; per-tile independent |
| Server route/elevation/imagery | Independent async tasks (tokio `join!`) |
| Client LOD culling | WebGPU compute shader (GPU-side frustum + distance culling) |
| Client render | WebGPU separate queue from compute copy |
| Client audio DSP | Dedicated Web Worker (audio worklet where available) |
| Client video encode | Web Worker + WebCodecs off main thread |
| UI / input | Main thread only (throttled to render frame) |

The client render thread never blocks on I/O; all data arrives via worker messages into GPU buffers.

---

## 5. Architecture diagram (Mermaid)

```mermaid
flowchart TD
    U[User browser]:::client
    RS[(Rust server)]:::server

    subgraph Client [Client — WebGPU / Three.js]
    direction TB
    CAM[Camera & locomotion]
    UI[UI: biome, GPS, speed, record]
    WGPU[WebGPU render pipeline]
    LOD[LOD bands: dots/mesh/gray/full]
    DSP[Audio DSP worker]
    VID[Video encode worker]
    end

    subgraph Server [Server — Rust / axum / tokio]
    direction TB
    ROUTE[Route resolver OSRM/ORS]
    ELEV[Elevation OpenTopoData/SRTM]
    IMG[Satellite tiles Esri/Bing]
    OSM[Buildings Overpass → extrusion]
    STR[Street imagery Mapillary/KartaView]
    CACHE[Tile & geometry cache]
    PQ[Post-quantum session ML-KEM/ML-DSA]
    ENC[Video encoder ffmpeg/Rust]
    end

    U -->|GPS A→B + options| RS
    ROUTE & ELEV & IMG & OSM & STR --> CACHE
    CACHE -->|Journey package protobuf| U
    PQ -.->|secure channel| RS & U
    UI --> CAM
    CAM --> WGPU
    WGPU --> LOD
    DSP --> WGPU
    WGPU -.->|frames| VID
    VID -->|download| U

    classDef client fill:#e1f5fe,stroke:#01579b;
    classDef server fill:#fff3e0,stroke:#e65100;
```

---

## 6. Why Rust + WebGPU (decision record)

- **Server Rust:** The GPS fusion pipeline makes many independent external HTTP calls and CPU-heavy extrusion/culling. Rust's async (tokio) + data parallelism (Rayon) gives the highest requests-per-core on the smallest instance, critical when consuming rate-limited free APIs. Memory safety eliminates a whole class of server vulnerabilities. `pqcrypto` gives native post-quantum KEM/signatures without external C dependencies.
- **Client WebGPU:** The signature feature (distance-based LOD with 4 distinct representations) requires fine GPU control — compute shaders for culling, instanced drawing for dots and buildings, WGSL for per-band shaders. WebGL cannot match WebGPU's compute + multi-draw-indirect efficiency. Three.js `WebGPURenderer` keeps the codebase maintainable while exposing WGSL where needed.
- **Risk:** WebGPU is not yet in Safari/Firefox stable (as of late 2026, support is Chrome/Edge primary). Mitigation: graceful degradation path to WebGLRenderer documented as a fast-follow; the server remains unchanged.

---

## 7. Security posture (post-quantum, summarised)

- Hybrid X25519ML-KEM768 key exchange for any server-client session beyond static asset serving.
- ML-DSA signatures for video-download tokens and server-signed journey packages.
- GPS coordinates never persisted; request-scoped only.
- WASM modules (if used) sandboxed; no file-system access.
- Dependency auditing in CI (`cargo audit`, `npm audit`), SBOM generation.
- Rate limiting per free API to avoid upstream abuse and key exhaustion.
