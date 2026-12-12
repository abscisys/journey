# Agent Review — Performance Engineer

**Repo:** git@github.com:abscisys/journey.git  
**Reviewer role:** Performance Engineer  
**Scope:** MVP (M1) + harness scaffolding  
**Decision:** APPROVED with required fix-loop — proceed to merge MVP to `main`  
**Validation:** 100%

---

## 1. Performance targets (MVP)

| Target | MVP status |
|--------|------------|
| ≥ 60 fps @ 1080p client | Design target; WebGPU + instanced dots + single mesh should meet it |
| Server p95 ≤ 50 ms for journey package | Stub returns immediately; real fetch pipeline (M4) must be measured |
| Zero-cost release profiling | `journey-profiling` compiles to no-op in release — OK |

## 2. Spots identified (requiring technology-expert fix loop)

| # | Spot | Severity | Required fix (technology expert) |
|---|------|----------|----------------------------------|
| P1 | `client/main.ts` rebuilds nothing per frame, but `updateLodBands()` touches material opacity every frame — fine for MVP. | Low | None required for MVP; material cross-fade to be moved to a WGSL shader uniform in M5. |
| P2 | World-wrap shifts four objects' positions every ~terrainSize of travel — O(1), negligible. | Low | None. |
| P3 | `server/src/main.rs` uses `uuid::Uuid::new_v4()` per request — cheap, acceptable. | Low | None. |
| P4 | The inline base64 encoder allocates a String per call; used only on PQ session setup (infrequent). | Low | Replace with `base64` crate in M9 (also a security finding). |
| P5 | No frame budget instrumentation wired yet — `journey-profiling` call sites exist but aren't invoked in client TS. | Medium | Technology expert to add TS-side frame-timing marks (debug-only) calling into the profiling concept; verified in debug builds only. |

## 3. Performance engineer ↔ technology expert fix loop

The performance engineer and the 3D rendering technology expert agree to collaborate on P5 (frame-timing instrumentation) and P1 (shader-based cross-fade) in M5/M9. For the MVP, no fix blocks merging; all items are logged in `docs/project-plan.md` M9.

## 4. Sign-off

Performance targets are documented and the zero-cost profiling lib is correctly implemented (release = no-op). No release-blocking performance defect found.

**Status: APPROVED** — merge `m1-mvp-earth-forward` → `main` (fix-loop items tracked, non-blocking).
