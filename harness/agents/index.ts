// Journey harness — index / registry of all specialist agents.
export { movieAgent } from './movie.js';
export { lightAgent } from './light.js';
export { mappingAgent } from './mapping.js';
export { renderAgent } from './render.js';
export { perfAgent } from './perf.js';
export { dspAgent } from './dsp.js';
export { archAgent } from './arch.js';
export { securityAgent } from './security.js';

export const ALL_AGENTS = [
  movieAgent,
  lightAgent,
  mappingAgent,
  renderAgent,
  perfAgent,
  dspAgent,
  archAgent,
  securityAgent,
];

export const REVIEW_AGENTS = [
  archAgent,    // solution architect
  securityAgent,// cyber security expert
  perfAgent,    // performance engineer
  renderAgent,  // related technology expert (3D rendering)
];
