import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: [
      'react',
      'react-dom',
      'three',
      '@react-three/fiber',
      '@react-three/drei',
      '@react-three/rapier',
      '@dimforge/rapier3d-compat',
      '@pinkaphant/ecctrl',
      '@khr3/core',
      '@khr3/body',
      '@khr3/launchers',
      'zustand',
    ],
  },
  build: {
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@dimforge/rapier3d-compat')) return 'rapier-wasm';
          if (id.includes('node_modules/@pixiv/three-vrm')) return 'three-vrm';
          if (
            id.includes('node_modules/@react-three/') ||
            id.includes('node_modules/@pinkaphant/ecctrl') ||
            id.includes('node_modules/@khr3/')
          ) {
            return 'r3f-khr-ecosystem';
          }
          if (id.includes('node_modules/three/')) return 'three-core';
          return undefined;
        },
      },
    },
  },
});
