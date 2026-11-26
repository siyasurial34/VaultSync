import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development, requests to /api are forwarded to the Express server (proxy).
// The browser thinks everything comes from one address, so no CORS problem appears while developing.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    proxy: { '/api': { target: 'http://localhost:5000', changeOrigin: true } }
  }
});
