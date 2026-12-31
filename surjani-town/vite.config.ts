import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { offline } from './pwa.ts';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), offline()],
  worker: { format: 'es' },
  build: {
    assetsDir: 'play/assets', // below /play/, where the service worker rules
    rollupOptions: { input: { site: 'index.html', play: 'play/index.html' } },
    target: 'es2022', chunkSizeWarningLimit: 6500,
  },
});
