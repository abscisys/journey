# Journey — Data Sources & Free APIs

**Stack:** Rust server + WebGPU client (Three.js / WGSL)  
**Purpose:** Catalogue every external data dependency, its cost tier, fallback strategy, and integration point.

---

## 1. Principle

Prefer **no external dependency** where possible (procedural fictitious terrain). For GPS-driven realism, fuse multiple free/open sources into a single georeferenced pipeline. Every external call is cached on the Rust server with TTL, rate-limited, and authenticated post-quantum where credentials exist.

---

## 2. Source catalogue by journey mode

### A. Fictitious landscape (procedural — zero external API)

| Data | Generator | Implementation |
|------|-----------|----------------|
| Heightmap / terrain | Simplex / FBM noise (3D) | Rust `noise-rs` or WASM port; deterministic seed per biome |
| Colour palette | Biome preset (JSON) | Embedded in client/server assets |
| Skybox / spacebox | Procedural gradient or cubemap | Embedded textures (NASA public domain for Mars/Moon/Saturn) |
| Features (craters, dunes, buildings) | Noise-driven placement + instancing | Client-side instanced rendering |

**External dependency: none.** NASA planetary imagery (PDS / USGS Astrogeology) used as static texture assets, bundled at build time (public domain).

---

### B. GPS-driven journey (fusion pipeline)

| Pipeline stage | Free source / API | Tier | Fallback |
|----------------|-------------------|------|----------|
| **Route computation** (GPS A → B polyline) | OSRM (self-hosted, free) or Valhalla (self-hosted, free); OpenRouteService free tier as fallback | Free / self-hosted | Straight-line great-circle interpolation |
| **Elevation along route** | OpenTopoData (free tier, ~10k req/month); SRTM / ASTER GDEM public tiles | Free tier | Flat terrain / synthetic slope from noise |
| **Satellite / aerial imagery tiles** | Esri World Imagery (free, no key); Bing Maps (free dev tier); Mapbox (free tier) | Free / freemium | Procedural land-use colour from OSM tags |
| **Street-level imagery** | Mapillary, KartaView (open, free, API key optional) | Free | Nearby tile average / procedural facade |
| **Map data, building footprints, heights** | OpenStreetMap via Overpass API (free) | Free | Simple extruded blocks from road buffer |
| **Sun position / light direction** | NOAA solar position algorithm (public domain formulas) | Free | Fixed noon sun |
| **Timezone / place names** | TimeZoneDB / GeoNames (free tier) | Free tier | UTC offset 0 |

---

## 3. Quotas & rate limits (indicative, verify at integration)

| Source | Free tier limit | Mitigation |
|--------|----------------|------------|
| OpenTopoData | ~10,000 requests/month | Cache per route polyline; batch elevation points |
| OpenRouteService | ~2,500 requests/day (free) | Cache routes; fallback to OSRM self-hosted |
| Bing Maps | 125,000 transactions/year (free dev) | Pre-fetch tile pyramid per journey; LRU cache |
| Mapillary | Rate-limited; auth via client token | Fetch keyframes only along route; fallback to KartaView |
| Overpass API | No hard key; usage policy (fair use) | Cache building footprints per bounding box; request only needed tags |

---

## 4. Data formats & client consumption

- **Route:** GeoJSON LineString + duration (seconds).
- **Elevation:** array of {lat, lon, ele, dist} sampled every N meters.
- **Imagery:** Web Mercator (EPSG:3857) or WGS84 tiles (z/x/y), served as GPU textures.
- **Buildings:** GeoJSON Polygon + `height`/`building:levels` → extruded boxes on server, delivered as glTF or procedural instancing params to client.
- **Street imagery:** equirectangular or perspective keyframes with GPS pose → projected onto facade geometry.

The Rust server owns fetching, caching, and re-projecting; the client receives ready-to-render textures and geometry over HTTPS/PQ.

---

## 5. Privacy & licensing notes

- OSM data: ODbL — attribution required on the webpage.
- NASA/USGS planetary imagery: public domain — no attribution strictly required, recommended.
- Mapillary/KartaView: check per-image license; blur faces/plates if redistributing in video.
- GPS coordinates: treated as user PII; never logged server-side beyond the request lifetime; PQ-encrypted in transit.
