# Agent Review — Performance Engineer (M6)

**Scope:** M6 3D buildings + street imagery (`m6-buildings-streetview`)  
**Decision:** APPROVED — 100%

## Performance targets
- ≥ 60 fps @ 1080p client: InstancedMesh with capped count (256 max) is efficient. LOD culling is O(1) per frame.
- Zero-cost release profiling: unchanged, still no-op in release.

## Spots identified
| # | Spot | Severity | Fix |
|---|------|----------|-----|
| P1 | Building InstancedMesh visibility toggled entirely (no per-instance fade). Acceptable for M6; custom shader for per-instance LOD can come later. | Low | Post-M6 |
| P2 | `buildBuildings()` creates BoxGeometry per call — one-time cost at route start. | Low | None |

## Perf ↔ Tech fix loop
Confirmed with technology expert: P1 addressed with custom shader post-M6. Non-blocking for M6.

## Sign-off
**APPROVED** — merge `m6-buildings-streetview` → `main`.
