import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist/web',
    target: 'es2022',
    cssCodeSplit: false,
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom', 'react-dom/client', 'zustand', 'immer'] } },
    },
  },
  server: { proxy: { '/api': 'http://localhost:3000' } },
})
