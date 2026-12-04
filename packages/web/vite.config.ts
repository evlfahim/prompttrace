import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  server: {
    port: 5175,
    proxy: { '/api': 'http://localhost:5174' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node'
  }
});
