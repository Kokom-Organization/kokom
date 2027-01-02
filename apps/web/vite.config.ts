import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
          livekit: ['livekit-client'],
          maps: ['leaflet', 'react-leaflet'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: loadEnv(mode, process.cwd(), 'VITE_').VITE_GATEWAY_URL || 'http://localhost:8080',
      },
      '/ws': {
        target: loadEnv(mode, process.cwd(), 'VITE_').VITE_GATEWAY_URL || 'http://localhost:8080',
        ws: true,
      },
    },
  },
}));
