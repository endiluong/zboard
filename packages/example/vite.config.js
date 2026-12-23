import path from 'node:path';
import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import { defaultClientConditions, defineConfig } from 'vite';

const here = import.meta.dirname;
export default defineConfig({
  root: here,
  base: './',
  plugins: [react(), vue()],
  // The packages' TypeScript source, so an example shows what is written now.
  resolve: { conditions: ['zb-source', ...defaultClientConditions] },
  build: { outDir: 'dist', emptyOutDir: true, rolldownOptions: { input: ['react.html', 'vue.html'].map((f) => path.join(here, f)) } },
});
