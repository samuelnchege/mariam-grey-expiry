import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Production-only Content-Security-Policy (dev server needs inline scripts for HMR).
const csp = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml(html) {
    return html.replace(
      '<!--CSP-->',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'">`
    );
  }
};

export default defineConfig({
  base: './',
  plugins: [react(), csp],
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 1048576 },
  server: { port: 5173, strictPort: true }
});
