/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error: gewoon JavaScript-bestand zonder typedefinities
import { productProxyPlugin } from './server/productProxy.mjs';
// @ts-expect-error: gewoon JavaScript-bestand zonder typedefinities
import { aiPlugin } from './server/ai.mjs';

export default defineConfig({
  plugins: [react(), productProxyPlugin(), aiPlugin()],
  base: './',
  build: {
    chunkSizeWarningLimit: 2500,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
