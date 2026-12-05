import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri expects a fixed dev port; the build goes to ./dist (see src-tauri/tauri.conf.json).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'es2021', chunkSizeWarningLimit: 6000, sourcemap: false },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
