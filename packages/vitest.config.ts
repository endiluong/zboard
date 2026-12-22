import { defineConfig } from 'vitest/config';

// Tests read the packages' TypeScript source, as the web app's build does. The core runs in Node, without a DOM.
export default defineConfig({
  resolve: { conditions: ['zb-source'] },
  ssr: { resolve: { conditions: ['zb-source'], externalConditions: ['zb-source'] } },
  test: { environment: 'node', include: ['**/*.test.ts'] },
});
