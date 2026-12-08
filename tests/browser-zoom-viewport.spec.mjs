import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Execute shipped script bodies, not a JS reimplementation of the Kotlin logic.
// This checks DOM/MutationObserver ownership, not Android WebView scale rendering.
const engine = await readFile(new URL('../app/src/main/java/com/linbox/apps/browser/BrowserEngine.kt', import.meta.url), 'utf8');
const zoomLayout = await readFile(new URL('../app/src/main/java/com/linbox/apps/browser/ZoomPinchLayout.kt', import.meta.url), 'utf8');
const desktopScripts = [...engine.matchAll(/private const val DESKTOP_MODE_SCRIPT\s*=\s*"""([\s\S]*?)"""/g)].map(match => match[1]);
if (desktopScripts.length !== 2) throw new Error('Expected both production desktop viewport script entry points');

function kotlinStringConcatenation(source) {
  const expression = source.replace(/^\s*\/\/.*$/gm, '').trim();
  const literal = /"(?:\\.|[^"\\])*"/g;
  const strings = [...expression.matchAll(literal)].map(match => JSON.parse(match[0]));
  const residue = expression.replace(literal, '').replace(/[\s+;]/g, '');
  if (!strings.length || residue) throw new Error(`Unexpected production Kotlin string expression: ${residue}`);
  return strings.join('');
}

const zoomMatch = zoomLayout.match(/fun zoomScript\(zoom: Float\): String\s*\{\s*return if \(zoom >= ([\d.]+)f\) RESET_SCRIPT\s*else\s*([\s\S]*?)\n        \}/);
const resetMatch = zoomLayout.match(/const val RESET_SCRIPT: String\s*=([\s\S]*?)\n    \}/);
if (!zoomMatch || !resetMatch) throw new Error('Cannot extract production zoom/reset script expressions');
const zoomTemplate = kotlinStringConcatenation(zoomMatch[2]);
const resetScript = kotlinStringConcatenation(resetMatch[1]);
const resetThreshold = Number(zoomMatch[1]);
function productionZoomScript(zoom) {
  if (zoom >= resetThreshold) return resetScript;
  if (!zoomTemplate.includes('$zoom')) throw new Error('Production zoom interpolation not found');
  return zoomTemplate.replace(/\$zoom\b/g, String(zoom));
}

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function fixture(page, content) {
  await page.setContent(`<!doctype html><html><head>${content == null ? '' : '<meta name="viewport">'}</head><body style="margin:0"><main style="width:1800px;height:2400px">Viewport arbitration fixture</main></body></html>`);
  await page.evaluate(content => {
    if (content != null) document.querySelector('meta[name="viewport"]').setAttribute('content', content);
    window.originalMeta = document.querySelector('meta[name="viewport"]');
    const NativeMutationObserver = window.MutationObserver;
    const stats = window.desktopObserverStats = { instances: 0, callbacks: 0 };
    window.MutationObserver = class extends NativeMutationObserver {
      constructor(callback) {
        stats.instances++;
        super((records, observer) => { stats.callbacks++; callback(records, observer); });
      }
    };
  }, content);
}

async function viewportState(page) {
  return page.evaluate(() => ({
    content: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? null,
    metas: document.querySelectorAll('meta[name="viewport"]').length,
    zoomActive: Boolean(window.__az),
    stats: { ...window.desktopObserverStats },
  }));
}

function options(content) {
  return Object.fromEntries(content.split(',').map(part => part.trim().split('=')));
}

async function expectObserverSettled(page) {
  await settle(page);
  const first = await viewportState(page);
  await settle(page);
  expect((await viewportState(page)).stats).toEqual(first.stats);
  expect(first.stats.instances).toBe(1);
  return first;
}

test('document-start and fallback desktop viewport scripts retain identical arbitration', () => {
  const normalize = script => script.trim().replace(/^\s+/gm, '');
  expect(normalize(desktopScripts[0])).toBe(normalize(desktopScripts[1]));
});

for (const [index, desktopScript] of desktopScripts.entries()) {
  const entry = index === 0 ? 'document-start' : 'fallback on-page script';

  test(`${entry}: desktop mode yields to production pinch zoom, then resumes after exact snapshot restoration`, async ({ page }) => {
    await fixture(page, 'width=device-width, initial-scale=0.8, minimum-scale=0.2, maximum-scale=7, viewport-fit=cover');
    await page.evaluate(desktopScript);
    const desktop = await viewportState(page);
    expect(options(desktop.content)).toEqual({ width: '1280', 'initial-scale': '0.8', 'minimum-scale': '0.2', 'maximum-scale': '7', 'viewport-fit': 'cover' });

    for (const zoom of [0.5, 0.3, 0.75]) {
      await page.evaluate(productionZoomScript(zoom));
      await settle(page);
      const snapshot = await page.evaluate(() => ({ content: __az.content, cw: __az.cw, scale: __az.s0 }));
      expect(snapshot.content).toBe(desktop.content);
      const zoomed = await viewportState(page);
      expect(zoomed.zoomActive).toBe(true);
      expect(options(zoomed.content)).toEqual({ width: String(Math.round(snapshot.cw / zoom)), 'minimum-scale': String(snapshot.scale * zoom), 'maximum-scale': String(snapshot.scale * zoom), 'user-scalable': 'yes' });
      // A repeated fallback injection must neither overwrite zoom nor install another observer.
      await page.evaluate(desktopScript);
      expect((await viewportState(page)).content).toBe(zoomed.content);
    }

    const restoredSynchronously = await page.evaluate(reset => {
      (0, eval)(reset);
      return { content: document.querySelector('meta[name="viewport"]').getAttribute('content'), snapshot: window.__az };
    }, productionZoomScript(1));
    expect(restoredSynchronously).toEqual({ content: desktop.content, snapshot: null });
    const restored = await expectObserverSettled(page);
    expect(restored.content).toBe(desktop.content);
    expect(restored.zoomActive).toBe(false);
    expect(restored.metas).toBe(1);
    expect(await page.evaluate(() => originalMeta === document.querySelector('meta[name="viewport"]'))).toBe(true);

    // After reset, normal site rewrites are once again constrained to desktop width.
    await page.evaluate(() => document.querySelector('meta[name="viewport"]').setAttribute('content', 'width=640, initial-scale=0.9, maximum-scale=9'));
    const resumed = await expectObserverSettled(page);
    expect(options(resumed.content)).toEqual({ width: '1280', 'initial-scale': '0.9', 'maximum-scale': '9' });
  });

  test(`${entry}: installing desktop mode during an existing zoom preserves the original site viewport until reset`, async ({ page }) => {
    const original = 'width=640, initial-scale=0.8, maximum-scale=7, viewport-fit=cover';
    await fixture(page, original);
    await page.evaluate(productionZoomScript(0.5));
    const zoomed = await viewportState(page);
    await page.evaluate(desktopScript);
    await settle(page);
    expect((await viewportState(page)).content).toBe(zoomed.content);
    expect(await page.evaluate(() => __az.content)).toBe(original);
    const immediate = await page.evaluate(reset => {
      (0, eval)(reset);
      return document.querySelector('meta[name="viewport"]').getAttribute('content');
    }, resetScript);
    expect(immediate).toBe(original);
    const reset = await expectObserverSettled(page);
    expect(options(reset.content)).toEqual({ width: '1280', 'initial-scale': '0.8', 'maximum-scale': '7', 'viewport-fit': 'cover' });
    expect(reset.zoomActive).toBe(false);
  });

  test(`${entry}: zoom-created viewport is removed on reset and desktop enforcement recreates only its own viewport`, async ({ page }) => {
    await fixture(page, null);
    await page.evaluate(productionZoomScript(0.5));
    expect(await page.evaluate(() => __az.created)).toBe(true);
    const zoomed = await viewportState(page);
    await page.evaluate(desktopScript);
    await settle(page);
    expect((await viewportState(page)).content).toBe(zoomed.content);
    const removedSynchronously = await page.evaluate(reset => {
      (0, eval)(reset);
      return document.querySelectorAll('meta[name="viewport"]').length;
    }, resetScript);
    expect(removedSynchronously).toBe(0);
    const resumed = await expectObserverSettled(page);
    expect(resumed.content).toBe('width=1280');
    expect(resumed.metas).toBe(1);
    expect(resumed.zoomActive).toBe(false);
  });
}
