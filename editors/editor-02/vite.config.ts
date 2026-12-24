import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'web', plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 3000, assetsInlineLimit: 0 },
  server: { proxy: { '/fonts': 'http://localhost:' + (process.env.API_PORT ?? 3000), '/api': 'http://localhost:' + (process.env.API_PORT ?? 3000) } },
});
