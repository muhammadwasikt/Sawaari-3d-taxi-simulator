import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    rollupOptions: { input: { site: 'index.html', play: 'play/index.html' } },
    target: 'es2022', chunkSizeWarningLimit: 6500,
  },
});
