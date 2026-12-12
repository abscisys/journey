# Journey — Detailed Synopsis

**Project:** Journey — Open-World / Open-Word Journey Generator  
**Repo:** git@github.com:abscisys/journey.git  
**Stack:** Rust server + WebGPU client (Three.js / WGSL)  
**Status:** Specification (pre-MVP)

---

## 1. Vision

Journey is a browser-based "open word generator" that renders a first-person journey through a landscape. The camera moves forward, left, and right exactly as a pedestrian or car driver would. Rendering fidelity is a function of distance from the camera, creating a continuous level-of-detail (LOD) transition:

| Distance band | Visual representation | Use case |
|---------------|----------------------|----------|
| Far forward (horizon) | Dots / point cloud | Distant terrain, stars (space modes) |
| Far middle | 3D mesh (low poly, culled) | Mid-distance hills, city blocks |
| Near middle | Grayed 3D image (untextured / depth-only) | Approaching structures, transition zone |
| Immediate / near | Fully colourised 3D rendering (PBR, textures, lighting) | Foreground the user walks/drives past |

The user chooses between two journey sources:

1. **Fictitious landscape** — procedural terrain with a selectable biome: Earth city, field, campagne (countryside), Mars, Moon, Saturn.
2. **GPS-driven journey** — a real-world trip between two GPS coordinates, reconstructed as realistically as possible from satellite imagery, street-level pictures, 3D building models, and map data.

The user also chooses the **output mode**: live rendering on the webpage, or download of a rendered video file. Finally, the user sets the **movement speed** (constant or adaptive — e.g. slowing when walking up a hill, speeding on flat road).

---

## 2. Core experience

### 2.1 Camera / locomotion model
- First-person camera (pedestrian eye height ~1.6 m, or car driver ~1.1 m).
- Forward motion along a spline / GPS track.
- Left/right steering input (keyboard, gamepad, or touch).
- Speed control: fixed m/s or adaptive (terrain slope → walk speed modulation; road type → car speed).
- Optional "autopilot" for GPS journeys (follows the computed route).

### 2.2 Distance-based LOD pipeline (the signature feature)
A custom WGSL / WebGPU render pipeline selects the representation per distance band:
- **Dots**: GPU point cloud, size attenuated with distance, colour from biome palette.
- **Mesh**: instanced / clustered low-poly geometry, frustum + distance culled.
- **Grayed 3D**: depth / normal pre-pass rendered to a grayscale texture (no albedo), used as a transition.
- **Full colour**: PBR materials, albedo maps from satellite / procedural textures, directional + ambient lighting, shadows.

The bands overlap and cross-fade to avoid popping.

### 2.3 Journey sources
- **Fictitious**: noise-based terrain (Perlin / Simplex / FBM) sculpted by biome parameters. Biome presets control colour palette, ground texture, skybox, gravity feel (for speed adaptation), and feature density (buildings, craters, dunes, rings for Saturn).
- **GPS**: route computed between two coordinates (OSRM / Valhalla free tier or self-hosted OpenRouteService). Elevation from OpenTopoData / SRTM. Imagery from satellite tiles (Esri, Bing free tier, or Mapbox). Street view from Mapillary / KartaView (free) where available. Building footprints + heights from OpenStreetMap (overpass API) extruded into simple 3D models.

### 2.4 Output
- **Live**: WebGPU canvas fills the page; UI overlay for speed, terrain, GPS input, record toggle.
- **Video download**: server-side or client-side (WebCodecs / MediaRecorder where available) encodes the render pass to MP4/WebM; user downloads the file.

---

## 3. Specialized agent domains (the harness)

The project is steered by a harness of autonomous specialist agents:

| Agent | Responsibility |
|-------|----------------|
| **Movie realisation** | Cinematic language: camera paths, shot composition, pacing, cut-free continuous journey, "directing" the viewer's eye through the landscape. |
| **Light management** | Directional sun/moon light, ambient occlusion, skybox per biome (Earth sky vs Mars butterscotch vs Saturn ringshine), time-of-day, shadow maps. |
| **3D mapping** | GPS→route→elevation→imagery→3D model pipeline; tile management; georeferencing; OSM building extrusion. |
| **3D rendering** | WebGPU/WGSL pipeline, LOD bands, instancing, PBR, post-processing, dot/mesh/gray/full-colour transitions. |
| **Execution performance** | Frame budget, GPU/CPU profiling, memory budget, tile streaming culling, WASM/JS boundary cost, zero-cost release profiling. |
| **DSP** | Audio spatialisation (engine/footsteps/wind), audio LOD, Doppler for speed, procedural soundscape per biome, audio stream synchronisation with video export. |
| **Architecture** | Client/server split, data flow, parallelization, API contracts, technology coherence. |
| **Security (post-quantum)** | PQ key exchange / signatures for any server-client auth, signed video downloads, API rate-limiting, GPS privacy, WASM sandboxing, dependency scanning. |

---

## 4. Data sources & free APIs

| Need | Free source / API | Notes |
|------|-------------------|-------|
| Routing (GPS A→B) | OSRM (self-hosted, free), Valhalla (self-hosted), OpenRouteService (free tier) | Returns polyline + duration |
| Elevation | OpenTopoData (free tier), SRTM / ASTER GDEM (public) | Elevation along route for adaptive speed |
| Satellite / aerial imagery | Esri World Imagery (free tiles), Bing Maps (free dev tier), Mapbox (free tier) | Texture source for near/far bands |
| Street-level imagery | Mapillary, KartaView (open, free) | Realistic ground-level textures |
| Map data / buildings | OpenStreetMap (Overpass API) | Footprints + heights for 3D extrusion |
| Terrain / heightmaps (fictitious) | Procedural (Simplex/FBM noise in WASM/Rust) | No external dependency |
| Planetary data (Mars/Moon/Saturn) | NASA PDS, USGS astrogeology, NASA planetary imagery | Public domain texture/height maps |
| Time / sun position | NOAA Solar Calculator algorithms (public domain) | Light direction per location/time |

No single source covers everything; the GPS mode is a **fusion pipeline** (route + elevation + imagery + OSM buildings), which the harness orchestrates.

---

## 5. High-level architecture (summary)

- **Client (browser):** Three.js + WebGPU (WGSL) renderer. Handles camera, input, LOD band selection, live rendering, optional client-side video encoding (WebCodecs). UI in vanilla TS/React-lite.
- **Server (Rust):** Journey orchestration: GPS route resolution, elevation/imagery/OSM tile fetching and caching, 3D model generation (building extrusion), tile packing, PQ-authenticated API, optional server-side video encoding (ffmpeg/Rust codec).
- **Parallelism:** Tile fetch/decode in parallel (Rayon on server; Web Workers + GPU queues on client). Render, audio DSP, and video encode run on separate threads/workers.
- **Communications:** HTTPS + post-quantum KEM (Kyber) wrapped session or standard TLS 1.3 with PQ hybrid; Protobuf/JSON over REST/WebSocket.

---

## 6. Milestones (parallelism-favouring)

1. **MVP** — Fictitious Earth terrain, forward-only camera, dot→mesh LOD, live WebGPU render, Rust health server.
2. **Milestone 2** — Left/right steering + speed control (fixed & adaptive slope).
3. **Milestone 3** — Biome selection (field, campagne, Mars, Moon, Saturn) with palettes/skyboxes.
4. **Milestone 4** — GPS mode: route + elevation + satellite texture fusion.
5. **Milestone 5** — Grayed 3D transition band + full-colour foreground PBR.
6. **Milestone 6** — 3D building extrusion from OSM + street imagery textures.
7. **Milestone 7** — Video download (server-side encode).
8. **Milestone 8** — Audio DSP soundscape + spatialisation.
9. **Milestone 9** — Hardening: PQ security, perf profiling, perf <-> tech expert fix loop.

Each milestone after MVP can be developed on its own feature branch in parallel.
