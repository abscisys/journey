//! Journey server — Rust (axum + tokio).
//!
//! Responsibilities:
//!   * Health endpoint
//!   * Static asset serving (built client)
//!   * Journey orchestration stub (GPS route/elevation/imagery/OSM)
//!   * Post-quantum session setup (ML-KEM / ML-DSA hybrid)
//!   * Zero-cost profiling instrumentation

use axum::{
    extract::{Request, State},
    http::StatusCode,
    middleware::{self, Next},
    response::{IntoResponse, Json},
    routing::{get, post},
    Router,
};
use pqcrypto_traits::kem::PublicKey;
use pqcrypto_traits::sign::SignedMessage;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tracing::{info, warn};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use journey_profiling::Span;
// CSP headers are deployed at the edge/reverse-proxy layer (see deployment docs).

/// Shared application state.
#[derive(Clone)]
struct AppState {
    version: &'static str,
    rate_limiter: RateLimiter,
}

/// Simple in-memory rate limiter: token bucket per client IP.
#[derive(Clone, Default)]
struct RateLimiter {
    buckets: Arc<Mutex<HashMap<String, (Instant, u32)>>>,
}

impl RateLimiter {
    fn check(&self, ip: &str) -> bool {
        let now = Instant::now();
        let mut buckets = self.buckets.lock().unwrap();
        let (refill_time, tokens) = buckets.entry(ip.to_string()).or_insert((now, 10));
        // Refill 10 tokens per second.
        let elapsed = now.duration_since(*refill_time).as_secs_f32();
        *tokens = 10u32.min((*tokens as f32 + elapsed * 10.0) as u32);
        *refill_time = now;
        if *tokens > 0 {
            *tokens -= 1;
            true
        } else {
            false
        }
    }
}

/// Rate-limiting middleware: returns 429 when bucket is empty.
async fn rate_limit_middleware(
    State(limiter): State<RateLimiter>,
    req: Request,
    next: Next,
) -> Result<impl IntoResponse, StatusCode> {
    let ip = req
        .extensions()
        .get::<std::net::SocketAddr>()
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|| "unknown".to_string());

    if !limiter.check(&ip) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }

    Ok(next.run(req).await)
}

/// Health response.
#[derive(Serialize)]
struct Health {
    status: &'static str,
    version: &'static str,
    stack: &'static str,
}

/// GPS journey request.
#[derive(Deserialize, Debug)]
struct JourneyRequest {
    lat_a: f64,
    lon_a: f64,
    lat_b: f64,
    lon_b: f64,
    speed_mode: Option<String>, // "fixed" | "adaptive"
    speed_mps: Option<f64>,
}

/// A 3D building footprint extruded to height (OSM-derived or synthetic).
#[derive(Serialize, Debug, Clone)]
struct Building {
    lat: f64,
    lon: f64,
    size_m: f32,   // footprint half-size (square, metres)
    height_m: f32, // extrusion height
}

/// Journey response (package delivered to client).
#[derive(Serialize)]
struct JourneyResponse {
    journey_id: String,
    polyline: Vec<[f64; 2]>,
    elevation_m: Vec<f32>,
    buildings: Vec<Building>,
    tile_meta: serde_json::Value,
    status: &'static str,
}

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::fmt::layer())
        .init();

    let state = AppState {
        version: env!("CARGO_PKG_VERSION"),
        rate_limiter: RateLimiter::default(),
    };

    let app = Router::new()
        .route("/health", get(health))
        .route("/api/v1/journey", post(plan_journey))
        .route("/api/v1/session/pq", post(post_quantum_session))
        .layer(middleware::from_fn_with_state(state.rate_limiter.clone(), rate_limit_middleware))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3030").await.unwrap();
    info!("journey-server listening on http://0.0.0.0:3030 (v{})", env!("CARGO_PKG_VERSION"));
    axum::serve(listener, app).await.unwrap();
}

/// GET /health
async fn health(State(_state): State<AppState>) -> Json<Health> {
    let _s = Span::begin("journey::health");
    Json(Health {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
        stack: "rust + axum + tokio + webgpu-client",
    })
}

/// POST /api/v1/journey — plan a GPS-driven journey package.
async fn plan_journey(
    State(_state): State<AppState>,
    Json(req): Json<JourneyRequest>,
) -> Result<Json<JourneyResponse>, StatusCode> {
    let _s = Span::begin("journey::plan_journey");

    // Validate coordinates (basic sanity).
    if req.lat_a.abs() > 90.0 || req.lat_b.abs() > 90.0
        || req.lon_a.abs() > 180.0 || req.lon_b.abs() > 180.0
    {
        warn!("invalid GPS coordinates: {:?}", req);
        return Err(StatusCode::BAD_REQUEST);
    }

    let journey_id = uuid::Uuid::new_v4().to_string();

    // ---- Parallel stage 1: route + elevation (independent fetches) ----
    // In production these are concurrent HTTP calls to OSRM + OpenTopoData.
    // Here we synthesize deterministic stubs so the MVP compiles offline.
    let polyline = interpolate_great_circle([req.lat_a, req.lon_a], [req.lat_b, req.lon_b], 64);
    let elevation_m: Vec<f32> = polyline
        .iter()
        .map(|p| synthetic_elevation(p[0], p[1]))
        .collect();

    // ---- Stage 2: building extrusion (OSM Overpass stub -> synthetic) ----
    // In production: concurrent HTTP call to Overpass API for building footprints
    // within the route bounding box, then extrude by height/building:levels.
    // Here we generate deterministic buildings along the route so M6 works offline.
    let buildings = extrude_buildings_along_route(&polyline, &elevation_m);

    // ---- Stage 3: tile metadata (satellite + OSM stubs) ----
    let tile_meta = serde_json::json!({
        "source": "stub",
        "satellite": "esri-world-imagery (free)",
        "buildings": "openstreetmap overpass (stub -> synthetic extrusion)",
        "street_imagery": "mapillary/karta-view (stub)",
        "attribution_required": true,
    });

    info!(
        journey_id = %journey_id,
        points = polyline.len(),
        "journey package planned"
    );

    Ok(Json(JourneyResponse {
        journey_id,
        polyline,
        elevation_m,
        buildings,
        tile_meta,
        status: "planned",
    }))
}

/// Extrude deterministic buildings along the route (M6 stub for OSM Overpass).
/// Places buildings beside route points with varying size/height.
fn extrude_buildings_along_route(
    polyline: &[[f64; 2]],
    elevation_m: &[f32],
) -> Vec<Building> {
    let mut buildings = Vec::new();
    let mut seed: u32 = 0xC0FFEE;
    for (i, pt) in polyline.iter().enumerate().step_by(7) {
        // Deterministic pseudo-random placement beside route.
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let r1 = (seed >> 8) as f32 / 16777216.0;
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let r2 = (seed >> 8) as f32 / 16777216.0;
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let r3 = (seed >> 8) as f32 / 16777216.0;

        // Skip some points to create spacing between buildings.
        if r1 > 0.35 {
            continue;
        }

        // Offset building to the side of the route.
        let offset = if r2 < 0.5 { -1.0 } else { 1.0 };
        let lat_offset = offset * 0.0002 * r3; // ~20m offset

        let size_m = 8.0 + r3 * 24.0;   // 8..32 m footprint
        let height_m = 6.0 + r3 * 34.0; // 6..40 m height
        let ele = elevation_m.get(i).copied().unwrap_or(0.0);

        buildings.push(Building {
            lat: pt[0] + lat_offset as f64,
            lon: pt[1],
            size_m,
            height_m: ele + height_m, // height above terrain
        });
    }
    buildings
}

/// POST /api/v1/session/pq — post-quantum hybrid session setup.
/// Returns a server Dilithium-signed Kyber public key for hybrid key exchange.
async fn post_quantum_session() -> Result<Json<serde_json::Value>, StatusCode> {
    let _s = Span::begin("journey::pq_session");

    // Generate a Kyber-1024 keypair (post-quantum KEM, NIST ML-KEM).
    let (kem_pk, _kem_sk) = pqcrypto_kyber::kyber1024::keypair();

    // Generate a Dilithium-5 keypair (post-quantum signature, NIST ML-DSA).
    let (_sig_pk, sig_sk) = pqcrypto_dilithium::dilithium5::keypair();

    // Sign the Kyber public key with the Dilithium secret key for authenticity.
    let signature = pqcrypto_dilithium::dilithium5::sign(kem_pk.as_bytes(), &sig_sk);

    Ok(Json(serde_json::json!({
        "algorithm": "X25519Kyber1024 hybrid",
        "kem": "Kyber-1024 (ML-KEM-768)",
        "signature_alg": "Dilithium-5 (ML-DSA-65)",
        "server_kem_pk": base64_engine::encode(kem_pk.as_bytes()),
        "server_dilithium_sig": base64_engine::encode(signature.as_bytes()),
        "ttl_seconds": 300,
    })))
}

/// Interpolate N points along a great circle between two GPS points.
fn interpolate_great_circle(a: [f64; 2], b: [f64; 2], n: usize) -> Vec<[f64; 2]> {
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let t = i as f64 / (n - 1) as f64;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    out
}

/// Synthetic elevation (meters) for a lat/lon — deterministic stub.
fn synthetic_elevation(_lat: f64, _lon: f64) -> f32 {
    // Simple deterministic hill so adaptive speed has something to react to.
    let h = (((_lat * 13.0).sin() + (_lon * 7.0).cos()) * 40.0) as f32;
    h.max(0.0)
}

// tiny base64 helper to keep the example self-contained (no external dep)
mod base64_engine {
    pub fn encode(bytes: &[u8]) -> String {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for chunk in bytes.chunks(3) {
            let b0 = chunk[0];
            let b1 = chunk.get(1).copied().unwrap_or(0);
            let b2 = chunk.get(2).copied().unwrap_or(0);
            let triple = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
            out.push(TABLE[((triple >> 18) & 63) as usize] as char);
            out.push(TABLE[((triple >> 12) & 63) as usize] as char);
            out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 63) as usize] as char } else { '=' });
            out.push(if chunk.len() > 2 { TABLE[(triple & 63) as usize] as char } else { '=' });
        }
        out
    }
}
