// Lets Vite read the engine packages (packages/*) from their TypeScript source, so they need no build of
// their own. Used by vite.config.js and by every build() in demo/build.mjs, which don't load that config.
// "zb-source" is a name of our own in the packages' "exports": a plain "source" could clash with other
// libraries. Setting conditions replaces Vite's own list, so that list is repeated here.
import { defaultClientConditions } from 'vite';

export const packageSource = () => ({
  name: 'zboard-package-source',
  config: () => ({ resolve: { conditions: ['zb-source', ...defaultClientConditions] } }),
});
