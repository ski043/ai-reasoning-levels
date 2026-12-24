import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  root: 'web',
  publicDir: '../public',
  plugins: [preact()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2023' },
  server: { proxy: { '/api': `http://localhost:${process.env.PORT || 3000}` } },
});
