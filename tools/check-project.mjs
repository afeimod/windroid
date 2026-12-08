import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.join(projectRoot, 'app/src/main/assets/www');
const assetsRoot = path.join(webRoot, 'assets');
const manifestPath = path.join(assetsRoot, 'sources.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const failures = [];

for (const item of manifest.assets ?? []) {
  const target = path.resolve(assetsRoot, item.file);
  if (!target.startsWith(assetsRoot + path.sep)) {
    failures.push(`unsafe asset path: ${item.file}`);
    continue;
  }
  try {
    const [metadata, bytes] = await Promise.all([stat(target), readFile(target)]);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (!metadata.isFile()) failures.push(`not a file: ${item.file}`);
    if (bytes.length !== item.bytes) failures.push(`size mismatch: ${item.file}`);
    if (hash !== item.sha256) failures.push(`SHA-256 mismatch: ${item.file}`);
  } catch {
    failures.push(`missing/unreadable: ${item.file}`);
  }
}

const html = await readFile(path.join(webRoot, 'index.html'), 'utf8');
for (const localResource of ['legacy-storage-migration.js', 'assets/branding/winoid-icon.png', 'minesweeper-model.js', 'minesweeper-game.js', 'minesweeper-game.css', 'card-game-models.js', 'card-games.js', 'card-games.css', 'assets/sysgame/pinball/game-data.js', 'pinball-game.js', 'pinball-game.css', 'games-catalog.js', 'games-catalog.css', 'desktop-controls.js', 'desktop-controls.css', 'desktop-permissions.js', 'shell.css', 'apps.css', 'assets/vendor/xp-controls.css', 'theme-overrides.css', 'shell.js', 'browser-host.js', 'apps.js', 'xp-features.js', 'xp-features.css', 'desktop-services.js', 'desktop-services.css', 'wordpad.js', 'wordpad.css', 'phone-apps.js', 'phone-apps.css', 'camera-app.js', 'camera-app.css', 'desktop-picker.js', 'desktop-picker.css', 'desktop-scrollbars.js', 'desktop-scrollbars.css', 'image-app.js', 'image-app.css', 'media-app.js', 'media-app.css', 'background-app.js', 'background-app.css', 'music-app.js', 'music-app.css', 'launch-feedback.js', 'launch-feedback.css']) {
  if (!html.includes(localResource)) failures.push(`index.html does not load ${localResource}`);
  try { if (!(await stat(path.join(webRoot, localResource))).isFile()) throw new Error(); }
  catch { failures.push(`missing local resource: ${localResource}`); }
}
for (const [first, second] of [['legacy-storage-migration.js', 'shell.js'], ['minesweeper-model.js', 'minesweeper-game.js'], ['card-game-models.js', 'card-games.js'], ['assets/sysgame/pinball/game-data.js', 'pinball-game.js']]) {
  if (html.indexOf(`src="${first}"`) >= html.indexOf(`src="${second}"`)) failures.push(`script order: ${first} must precede ${second}`);
}
if (!/script-src\s+'self'/.test(html)) failures.push('local CSP must restrict scripts to bundled sources');
if (/script-src[^;]*unsafe-inline/.test(html)) failures.push('local CSP must not permit inline scripts');

const sysgameRoot = path.join(assetsRoot, 'sysgame');
const sysgame = JSON.parse(await readFile(path.join(sysgameRoot, 'manifest.json'), 'utf8'));
if (!sysgame.outputs?.length) failures.push('missing extracted game output hashes');
for (const item of sysgame.outputs ?? []) {
  const target = path.resolve(sysgameRoot, item.file);
  if (!target.startsWith(sysgameRoot + path.sep)) { failures.push(`unsafe game asset path: ${item.file}`); continue; }
  try {
    const bytes = await readFile(target);
    if (bytes.length !== item.bytes || createHash('sha256').update(bytes).digest('hex') !== item.sha256) failures.push(`game asset mismatch: ${item.file}`);
  } catch { failures.push(`missing game asset: ${item.file}`); }
}
for (const id of ['minesweeper', 'solitaire', 'freecell', 'hearts', 'spider', 'pinball']) {
  if (!(sysgame.outputs ?? []).some(item => item.file === `${id}/app-icon.png`)) failures.push(`missing original game icon: ${id}`);
}
const suppliedIcon = await readFile(path.join(assetsRoot, 'branding/winoid-user-icon.webp'));
if (createHash('sha256').update(suppliedIcon).digest('hex') !== 'a7eb3bad3ff3b9d6289311362365c99b1d48644fda753ab7c72ba4f97725060b') failures.push('supplied application icon differs from the user attachment');

const workflow = await readFile(path.join(projectRoot, '.github/workflows/android.yml'), 'utf8');
if (!/^\s*workflow_dispatch\s*:/m.test(workflow)) failures.push('Android workflow must support manual workflow_dispatch');
if (/^\s*(?:push|pull_request|schedule)\s*:/m.test(workflow)) failures.push('Android workflow must not run automatically');

if (failures.length) {
  console.error(`Project check failed (${failures.length} issue(s)):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Project check passed: ${manifest.assets.length} existing assets and ${sysgame.outputs.length} extracted game assets verified by size/SHA-256; supplied icon, script order, offline CSP and manual-only Android workflow confirmed.`);
}
