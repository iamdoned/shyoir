import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const SERVER_PORT = Number(process.env.SERVER_PORT ?? 8787);

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: `ws://localhost:${SERVER_PORT}`, ws: true },
      '/api': { target: `http://localhost:${SERVER_PORT}` },
    },
  },
  build: {
    rollupOptions: {
      input: {
        play: resolve(import.meta.dirname, 'index.html'),
        stage: resolve(import.meta.dirname, 'stage.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        test: resolve(import.meta.dirname, 'test.html'),
        guide: resolve(import.meta.dirname, 'guide.html'),
        follow: resolve(import.meta.dirname, 'follow.html'),
        phone: resolve(import.meta.dirname, 'phone.html'),
        slides: resolve(import.meta.dirname, 'slides.html'),
        crowd: resolve(import.meta.dirname, 'crowd.html'),
      },
    },
  },
});
