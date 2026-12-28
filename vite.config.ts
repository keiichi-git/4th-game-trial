import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  // どのサブパスに置いても動くよう相対パスにする
  base: './',
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        index: page('index.html'),
        baseline: page('baseline.html'),
        enhanced: page('enhanced.html'),
        polished: page('polished.html'),
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
