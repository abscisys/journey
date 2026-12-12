// Journey harness — security agent (post-quantum) (stub).
// PQ key exchange / signatures for server-client auth, signed video
// downloads, API rate-limiting, GPS privacy, WASM sandboxing,
// dependency scanning.
export const securityAgent = {
  id: 'security-post-quantum',
  responsibilities: [
    'Hybrid X25519ML-KEM768 key exchange',
    'ML-DSA-65 signatures for download tokens',
    'GPS privacy (request-scoped, not persisted)',
    'WASM sandboxing & dependency scanning (cargo audit / npm audit)',
    'Rate limiting on free APIs',
  ],
  status: 'stub',
};
