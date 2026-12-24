import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Dev only: the fonts work without the API server too. */
const bundledFonts: Plugin = {
  name: 'bundled-fonts',
  configureServer(server) {
    server.middlewares.use('/fonts', (req, res, next) => {
      const file = here('./assets/fonts/') + basename((req.url ?? '').split('?')[0]);
      if (!/\.(woff2|ttf|otf)$/.test(file) || !existsSync(file)) return next();
      res.setHeader('Content-Type', `font/${file.split('.').pop()}`);
      createReadStream(file).pipe(res);
    });
  },
};

export default defineConfig({
  root: here('./src/client'),
  publicDir: here('./src/client/public'),
  resolve: { alias: { '@shared': here('./src/shared') } },
  plugins: [react(), bundledFonts],
  worker: { format: 'es' },
  build: {
    outDir: here('./dist/client'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    // Dev only: `API_PORT=4600 npx vite --port 4700`
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 3000}`, changeOrigin: false },
      '/fonts': { target: `http://127.0.0.1:${process.env.API_PORT ?? 3000}`, changeOrigin: false },
    },
  },
});
