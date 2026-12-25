import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// `vite` for development proxies the API to the running server; `vite build` writes
// web/dist, which the server serves.
const server = `http://127.0.0.1:${process.env.PORT || 3000}`;

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    target: 'es2023',
    chunkSizeWarningLimit: 1200,
  },
  server: {
    // Object form keeps the browser's Host header: the server refuses writes whose Origin
    // does not match it.
    proxy: { '/api': { target: server }, '/fonts': { target: server } },
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
  },
});
