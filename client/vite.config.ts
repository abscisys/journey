import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    open: true,
  },
  resolve: {
    alias: {
      'three/webgpu': '/node_modules/three/build/three.webgpu.js',
    },
  },
  optimizeDeps: {
    include: ['three', 'three/webgpu'],
  },
});
