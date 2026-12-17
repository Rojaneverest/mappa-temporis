import { defineConfig } from 'vite';
import { rose, RULE } from './src/marks.ts';

// BASE_PATH is set by the GitHub Pages workflow ("/mappa-temporis/"); locally the site lives at "/".
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: { target: 'es2022' },
  server: {
    port: 5317,
    // The explorer imports shared code straight from packages/.
    fs: { allow: ['../..'] },
  },
  worker: { format: 'es' },
  optimizeDeps: { include: ['canvaskit-wasm', 'flatbush'] },
  // The title page stands before any script has run, so the marks it wears are set into the page itself.
  plugins: [{ name: 'marks', transformIndexHtml: (html) => html.replace('<!-- rose -->', rose(60)).replace('<!-- rose, large -->', rose(112)).replace('<!-- rule -->', RULE) }],
});
