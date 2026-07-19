import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  worker: { format: 'es' },
  // three.js alone is ~600 kB minified; the real budget is plan §15 (< 4–6 MB initial).
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1000 },
});
