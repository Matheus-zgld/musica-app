import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

// Automatically injects ALL built JS/CSS bundles + local woff2 fonts into dist/sw.js PRECACHE_URLS
// so the phone caches 100% of the app immediately on install and boots reliably in Airplane Mode!
function injectSwPrecachePlugin() {
  return {
    name: 'inject-sw-precache',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const extraUrls = [];
      const assetsDir = path.join(distDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        for (const f of fs.readdirSync(assetsDir)) {
          if (f.endsWith('.js') || f.endsWith('.css')) {
            extraUrls.push(`/assets/${f}`);
          }
        }
      }
      const fontsDir = path.join(distDir, 'fonts');
      if (fs.existsSync(fontsDir)) {
        for (const f of fs.readdirSync(fontsDir)) {
          if (f.endsWith('.woff2')) {
            extraUrls.push(`/fonts/${f}`);
          }
        }
      }

      const swSrc = fs.readFileSync(swPath, 'utf8');
      const injected = extraUrls.map((u) => `  '${u}',`).join('\n');
      const nextSrc = swSrc.replace('/*__AUTO_PRECACHE__*/', injected);
      fs.writeFileSync(swPath, nextSrc, 'utf8');
      console.log(`[SW Precache] Injected ${extraUrls.length} offline assets into dist/sw.js`);
    },
  };
}

export default defineConfig({
  root: 'client',
  plugins: [react(), injectSwPrecachePlugin()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3333',
      '/covers': 'http://localhost:3333',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'client/src'),
    },
  },
});
