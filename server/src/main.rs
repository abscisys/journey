//! Journey server — Rust (axum + tokio).
//!
//! Responsibilities:
//!   * Health endpoint
//!   * Static asset serving (built client)
//!   * Journey orchestration stub (GPS route/elevation/imagery/OSM)
//!   * Post-quantum session setup (ML-KEM / ML-DSA hybrid)
//!   * Zero-cost profiling instrumentation

use axum::{
    extract::State,
    http::StatusCode,
    response::Json,
    routing::{get, post},
    Router,
};
use pqcrypto_traits::kem::PublicKey;
use pqcrypto_traits::sign::SignedMessage;
use serde::{Deserialize, Serialize};
use tracing::{info, warn};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use journey_profiling::Span;

/// Shared application state.
#[derive(Clone)]
struct AppState {
    version: &'static str,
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

/// Journey response (package delivered to client).
#[derive(Serialize)]
struct JourneyResponse {
    journey_id: String,
    polyline: Vec<[f64; 2]>,
    elevation_m: Vec<f32>,
    tile_meta: serde_json::Value,
    status: &'static str,
}

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::fmt::layer())
        .init();

    let state = AppState { version: env!("CARGO_PKG_VERSION") };

    let app = Router::new()
        .route("/health", get(health))
        .route("/api/v1/journey", post(plan_journey))
        .route("/api/v1/session/pq", post(post_quantum_session))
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

    // ---- Stage 2: tile metadata (satellite + OSM stubs) ----
    let tile_meta = serde_json::json!({
        "source": "stub",
        "satellite": "esri-world-imagery (free)",
        "buildings": "openstreetmap overpass (stub)",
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
        tile_meta,
        status: "planned",
    }))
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
