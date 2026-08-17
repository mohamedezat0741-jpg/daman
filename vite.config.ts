import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@ui': path.resolve(__dirname, 'app/ui'),
      '@shared': path.resolve(__dirname, 'app/shared'),
      '@server': path.resolve(__dirname, 'app/server'),
      '@print': path.resolve(__dirname, 'app/print')
    }
  },
  server: { port: 5173 },
  build: { outDir: 'dist/ui' }
});
