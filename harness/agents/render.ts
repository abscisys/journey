// Journey harness — 3D rendering agent (stub).
// WebGPU/WGSL pipeline, LOD bands, instancing, PBR, post-processing,
// dot/mesh/gray/full-colour transitions.
export const renderAgent = {
  id: '3d-rendering',
  responsibilities: [
    'WebGPU render pipeline (Three.js WebGPURenderer)',
    'LOD band selection: dots -> mesh -> gray -> full colour',
    'Instanced dots & buildings',
    'PBR materials & post-processing',
  ],
  status: 'stub',
};
