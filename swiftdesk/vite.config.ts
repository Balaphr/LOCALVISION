import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base './' allows SwiftDesk to run cleanly BOTH at '/'
// AND under any subpath like 'https://balasoftware.in/swiftdesk/'
// without colliding with an existing root app (e.g. camera app).
// LOCALVISION repo: Vite dev port 5175 (LOCALVISION=5173, DriveSelf=5174)
// and backend port 3045 (DriveSelf=3046) so all three apps run side-by-side.
const BACKEND = 'http://127.0.0.1:3045';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      // Keep the original Host header: the backend builds absolute installer /
      // WebSocket URLs from it, and a rewritten 127.0.0.1 host would be wrong
      // for the browser (and for sandbox previews).
      '/swiftdesk/api': { target: BACKEND },
      '/swiftdesk/ws': { target: 'ws://127.0.0.1:3045', ws: true },
      // Root-path development (and sandbox previews) hit the same backend.
      '/api': { target: BACKEND },
      '/ws': { target: 'ws://127.0.0.1:3045', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
