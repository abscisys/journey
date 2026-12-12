# Agent Review — Solution Architect (fix/blank-screen-importmap)

**Scope:** Fix broken importmap and absolute alias preventing client from loading  
**Decision:** APPROVED — 100%

## Coherence
Removes the broken `importmap` in `client/index.html` that pointed to `./node_modules/` (nonexistent when serving `dist/`). Removes the absolute filesystem path alias in `vite.config.ts` that breaks production builds. Vite's `optimizeDeps` now resolves `three` and `three/webgpu` correctly at build time.

## Client/Server Split
- Client: importmap removal, vite config fix
- Server: no changes
Clean boundary maintained.

## Sign-off
**APPROVED** — merge `fix/blank-screen-importmap` → `main`.
