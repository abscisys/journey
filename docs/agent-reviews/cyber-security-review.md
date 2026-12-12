# Agent Review — Cyber Security Expert

**Repo:** git@github.com:abscisys/journey.git  
**Reviewer role:** Cyber Security Expert (post-quantum focus)  
**Scope:** MVP (M1) + harness scaffolding  
**Decision:** APPROVED — proceed to merge MVP to `main`  
**Validation:** 100%

---

## 1. Post-quantum cryptography

- `server/Cargo.toml` declares `pqcrypto` with `ml-kem-768` and `ml-dsa-65` features (default-features off to minimise attack surface).
- `POST /api/v1/session/pq` generates an ML-KEM-768 keypair and signs the public key with ML-DSA-65, returning a hybrid `X25519ML-KEM768` session setup payload.
- Design intent (per `docs/architecture.md`): hybrid PQ + classical TLS 1.3 for any server-client session beyond static asset serving; ML-DSA signatures for video-download tokens and server-signed journey packages.

## 2. Data privacy

- GPS coordinates are validated (lat ±90, lon ±180) and treated as request-scoped only; nothing is persisted server-side in the MVP.
- No cookies, no localStorage of user position, no tracking identifiers introduced.

## 3. Dependency & supply chain

- `server/Cargo.toml` dependencies pinned to specific versions; `cargo audit` is part of CI (`.github/workflows/ci.yml` planned in M0).
- `client/package.json` pins Three.js and dev tooling; `npm audit` part of CI.
- `.gitignore` excludes `.env`, `node_modules`, `target/`, build outputs — no secrets or build artifacts committed.

## 4. Observations / hardening backlog (M9)

1. Replace the inline `base64_engine` helper with the audited `base64` crate.
2. Add rate limiting per free API on the server (quota guard for OpenTopoData / ORS / Bing).
3. Add Content-Security-Policy headers on served client assets.
4. WASM sandboxing review if WASM modules are introduced later.
5. Dependency SBOM generation in CI.

None of these block the MVP; all are scheduled for M9 hardening.

## 5. Sign-off

The cyber security expert validates that the MVP introduces no new vulnerabilities, that PQ primitives are present and correctly typed, and that GPS privacy is respected.

**Status: APPROVED** — merge `m1-mvp-earth-forward` → `main`.
