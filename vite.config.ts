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
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'rapier',
              test: /@dimforge\/rapier3d-compat|@react-three\/rapier/,
              priority: 40,
            },
            {
              name: 'vrm',
              test: /@pixiv\/three-vrm/,
              priority: 30,
            },
            {
              name: 'three',
              test: /\/node_modules\/three\/|three-stdlib|three-mesh-bvh/,
              priority: 20,
            },
            {
              name: 'r3f',
              test: /@react-three\/fiber|@react-three\/drei|@pinkaphant\/ecctrl|@khr3\//,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
