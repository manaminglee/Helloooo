import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxy = process.env.HELLOOOO_API_PROXY || 'http://127.0.0.1:3000';

/* Test-only (Playwright sets HELLOOOO_TEST_CF_COOKIE=1): stand in for
   Cloudflare by turning an `hl_test_cf` cookie into CF-Connecting-IP on every
   proxied request, websocket upgrades included — browsers cannot add headers
   to a WebSocket handshake themselves. Never active in builds. */
const testCf = process.env.HELLOOOO_TEST_CF_COOKIE === '1';
function injectTestCf(proxy) {
  if (!testCf) return;
  const set = (proxyReq, req) => {
    const m = String(req.headers.cookie || '').match(/(?:^|;\s*)hl_test_cf=([0-9a-fA-F.:]+)/);
    if (m) proxyReq.setHeader('cf-connecting-ip', m[1]);
  };
  proxy.on('proxyReq', set);
  proxy.on('proxyReqWs', set);
}

export default defineConfig({
  // Custom domain (helloooo.site) serves from root — not /RepoName/
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: apiProxy, changeOrigin: true, configure: injectTestCf },
      '/socket.io': { target: apiProxy, ws: true, configure: injectTestCf },
    },
  },
  build: {
    // Production must minify — previously `minify: false` shipped huge JS.
    minify: 'esbuild',
    sourcemap: false,
    cssCodeSplit: true,
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Every heavy dependency gets its own chunk. Lumping them into one
        // catch-all `vendor` meant the landing page, which only needs
        // socket.io, also downloaded LiveKit, MediaPipe and Supabase because
        // Rollup cannot split a chunk the entry already depends on.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('three')) return 'vendor-three';
          // Keep React + scheduler + Framer Motion together — avoids vendor ↔ vendor-react circular chunks.
          if (
            id.includes('react-dom') ||
            id.includes('node_modules/react/') ||
            id.includes('scheduler') ||
            id.includes('framer-motion') ||
            id.includes('motion-dom') ||
            id.includes('motion-utils')
          ) return 'vendor-react';
          if (id.includes('react-turnstile')) return 'vendor-turnstile';
          if (id.includes('livekit')) return 'vendor-livekit';
          if (id.includes('@mediapipe')) return 'vendor-mediapipe';
          if (id.includes('@supabase')) return 'vendor-supabase';
          if (id.includes('socket.io') || id.includes('engine.io')) return 'vendor-socket';
          return 'vendor';
        },
      },
    },
  },
});
