import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const script = readFileSync(new URL('../app/src/main/assets/www/legacy-storage-migration.js', import.meta.url), 'utf8');
const oldSettings = 'windroid.setting.';
const oldFiles = 'windroid.fs.v1';
const completionKey = 'winoid.storageMigration.v1';

function fixture(entries = {}, failures = {}) {
  const values = new Map(Object.entries(entries));
  const listeners = new Map(), timers = new Map();
  let nextTimer = 0;
  const storage = {
    get length() { if (failures.length) throw Error('blocked length'); return values.size; },
    key(index) { if (failures.key) throw Error('blocked enumeration'); return [...values.keys()][index] ?? null; },
    getItem(key) { if (failures.get?.(key)) throw Error('blocked read'); return values.get(key) ?? null; },
    setItem(key, value) { if (failures.set?.(key)) throw Error('quota'); values.set(key, String(value)); }
  };
  const window = {
    get localStorage() { if (failures.access) throw Error('storage disabled'); return storage; },
    setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, listener) { listeners.set(type, listener); }
  };
  vm.runInNewContext(script, { window });
  return {
    values, timers, failures,
    run: () => window.WinoidStorageMigration.run(),
    event: type => listeners.get(type)?.(),
    tick() { const entry = timers.entries().next().value; if (entry) { timers.delete(entry[0]); entry[1](); } },
    reload() { vm.runInNewContext(script, { window }); }
  };
}

test('copies legacy settings and virtual files exactly and retains every source backup', () => {
  const files = JSON.stringify({ version: 1, nodes: [{ id: 'root' }, { id: 'my-file', content: '我的文件\ntext' }] });
  const data = fixture({ [oldSettings + 'language']: '"en"', [oldSettings + 'uiScale']: '125', [oldFiles]: files });
  expect(data.values.get('winoid.setting.language')).toBe('"en"');
  expect(data.values.get('winoid.setting.uiScale')).toBe('125');
  expect(data.values.get('winoid.fs.v1')).toBe(files);
  expect(data.values.get(oldFiles)).toBe(files);
  expect(data.values.get(oldSettings + 'language')).toBe('"en"');
  expect(data.values.get(completionKey)).toBe('complete');
});

test('never overwrites current settings, current files or empty current values', () => {
  const data = fixture({ [oldSettings + 'language']: '"en"', 'winoid.setting.language': '"zh-CN"', [oldSettings + 'empty']: 'old', 'winoid.setting.empty': '', [oldFiles]: 'old-files', 'winoid.fs.v1': 'current-files' });
  expect(data.values.get('winoid.setting.language')).toBe('"zh-CN"');
  expect(data.values.get('winoid.setting.empty')).toBe('');
  expect(data.values.get('winoid.fs.v1')).toBe('current-files');
});

test('retries a failed file write and preserves unrelated successfully copied values', () => {
  const failures = { set: key => key === 'winoid.fs.v1' };
  const data = fixture({ [oldSettings + 'language']: '"en"', [oldFiles]: 'files' }, failures);
  expect(data.values.get('winoid.setting.language')).toBe('"en"');
  expect(data.values.has(completionKey)).toBe(false);
  expect(data.timers.size).toBe(1);
  data.values.set('winoid.setting.language', '"zh-CN"');
  failures.set = undefined; data.tick();
  expect(data.values.get('winoid.fs.v1')).toBe('files');
  expect(data.values.get('winoid.setting.language')).toBe('"zh-CN"');
  expect(data.values.get(completionKey)).toBe('complete');
  expect(data.timers.size).toBe(0);
});

test('storage disabled at startup can recover on focus without marking migration complete early', () => {
  const failures = { access: true };
  const data = fixture({ [oldSettings + 'inputMode']: '"trackpad"' }, failures);
  expect(data.values.has(completionKey)).toBe(false);
  failures.access = false; data.event('focus');
  expect(data.values.get('winoid.setting.inputMode')).toBe('"trackpad"');
  expect(data.values.get(completionKey)).toBe('complete');
  expect(data.timers.size).toBe(0);
});

test('enumeration and individual read failures remain retryable', () => {
  for (const failures of [{ key: true }, { length: true }, { get: key => key === oldFiles }]) {
    const data = fixture({ [oldFiles]: 'files' }, failures);
    expect(data.values.has(completionKey)).toBe(false);
    failures.key = false; failures.length = false; failures.get = undefined;
    expect(data.run()).toBe(true);
    expect(data.values.get('winoid.fs.v1')).toBe('files');
  }
});

test('failure to write completion marker retries safely without replacing changed current data', () => {
  const failures = { set: key => key === completionKey };
  const data = fixture({ [oldFiles]: 'files' }, failures);
  expect(data.values.get('winoid.fs.v1')).toBe('files');
  expect(data.values.has(completionKey)).toBe(false);
  data.values.set('winoid.fs.v1', 'edited-after-copy');
  failures.set = undefined; data.event('pageshow');
  expect(data.values.get('winoid.fs.v1')).toBe('edited-after-copy');
  expect(data.values.get(completionKey)).toBe('complete');
});

test('completion is idempotent and does not restore intentionally removed current data', () => {
  const data = fixture({ [oldSettings + 'language']: '"en"' });
  data.values.delete('winoid.setting.language');
  data.reload(); data.event('storage');
  expect(data.values.has('winoid.setting.language')).toBe(false);
  expect(data.values.get(oldSettings + 'language')).toBe('"en"');
});

test('only named legacy desktop keys migrate and timed retries are bounded', () => {
  const data = fixture({ 'another.setting.language': 'x', 'windroid.unrelated': 'y', 'linbox': 'z' }, { access: true });
  for (let i = 0; i < 10; i++) data.tick();
  expect(data.timers.size).toBe(0);
  data.failures.access = false; data.event('focus');
  expect([...data.values.entries()]).toEqual([['another.setting.language', 'x'], ['windroid.unrelated', 'y'], ['linbox', 'z'], [completionKey, 'complete']]);
});
