import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({ plugins: [react()], build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 2000 }, server: { proxy: { '/api': 'http://localhost:3000', '/fonts': 'http://localhost:3000' } } });
