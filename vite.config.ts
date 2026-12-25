import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  server: {
    port: 5000,
    // Local only: never expose the dev server on the network by default.
    host: '127.0.0.1',
    allowedHosts: ['localhost', '127.0.0.1'],
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
