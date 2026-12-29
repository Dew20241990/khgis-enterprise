// Finishes a build: the GitHub Pages fallback page, and the list of files the service worker keeps for offline use.
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

copyFileSync('dist/index.html', 'dist/404.html');
const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));
// Everything reachable from the institutional application, but not the demonstration and its sample layers.
const files = new Set(); const seen = new Set();
const visit = (key) => {
  if (seen.has(key) || key === 'src/DemoRoot.tsx') return; seen.add(key); const c = manifest[key]; if (!c) return;
  [c.file, ...(c.css ?? []), ...(c.assets ?? [])].forEach((f) => files.add(f)); [...(c.imports ?? []), ...(c.dynamicImports ?? [])].forEach(visit);
};
visit('index.html');
readdirSync('dist/icons').forEach((f) => files.add(`icons/${f}`)); files.add('manifest.webmanifest');
const list = [...files].filter((f) => !/\.(geojson|kml|kmz)$/.test(f)).sort();
const version = `oures-${createHash('sha256').update(readFileSync('dist/index.html')).update(list.join()).digest('hex').slice(0, 12)}`;
writeFileSync('dist/sw.js', readFileSync('dist/sw.js', 'utf8').replace('__VERSION__', version).replace('/* __FILES__ */ []', JSON.stringify(list)));
console.log(`service worker ${version}: ${list.length} files`);
