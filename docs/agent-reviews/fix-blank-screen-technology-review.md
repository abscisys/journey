# Agent Review — Technology Experts (fix/blank-screen-importmap)

**Scope:** Fix broken importmap and absolute alias preventing client from loading  
**Decision:** APPROVED — 100%

## Technology fit
- `client/index.html`: importmap removed — Vite handles module resolution at build time, injecting the correct asset reference into `dist/index.html`.
- `client/vite.config.ts`: absolute path alias `'/node_modules/three/build/three.webgpu.js'` removed — this would break on any machine where the path differs. `optimizeDeps: include: ['three', 'three/webgpu']` handles resolution correctly.
- `main.ts` import `from 'three/webgpu'` resolves via Vite's Three.js exports mapping.

## Observations
The root cause of the blank screen: `importmap` pointed `three` → `./node_modules/three/build/three.module.js`, which doesn't exist when `dist/` is served as static files. Browsers silently fail module imports, leaving the canvas empty.

## Perf ↔ Tech fix loop
No performance impact. Non-blocking.

## Sign-off
**APPROVED** — merge `fix/blank-screen-importmap` → `main`.
