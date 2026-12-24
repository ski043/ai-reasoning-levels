import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ root: 'web', plugins: [react()], build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500, target: 'es2022' }, worker: { format: 'es' }, server: { proxy: { '/api': 'http://localhost:3000', '/fonts': 'http://localhost:3000' } } });
