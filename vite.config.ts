import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  server: {
    port: 5000,
    // Local only: never expose the dev server on the network by default.
    host: '127.0.0.1',
    allowedHosts: ['localhost', '127.0.0.1'],
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
