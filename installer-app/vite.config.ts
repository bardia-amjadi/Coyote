import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The setup shares Studio's theme engine (../studio-next/src/theme.ts) so both look the same.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1421, strictPort: true, fs: { allow: ['..'] } },
  build: { target: 'es2021', sourcemap: false },
});
