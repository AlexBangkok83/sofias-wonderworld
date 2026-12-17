import { defineConfig } from 'vite';
import { offline } from './scripts/vite-offline.mjs';

export default defineConfig({
  base: './',
  // Writes dist/sw.js, so the installed app works with no connection.
  plugins: [offline()],
  server: {
    host: true,   // so Sofia can open it on her phone over the local network
    port: 5173,
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    sourcemap: true,
  },
});
