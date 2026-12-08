/* One-way compatibility for desktop data saved before the winoid internal rename. */
(function () {
  'use strict';
  if (window.WinoidStorageMigration) { window.WinoidStorageMigration.run(); return; }
  const oldSettings = 'windroid.setting.';
  const newSettings = 'winoid.setting.';
  const oldFiles = 'windroid.fs.v1';
  const newFiles = 'winoid.fs.v1';
  const completionKey = 'winoid.storageMigration.v1';
  const retryDelays = [100, 500, 1500, 5000, 15000];
  let retryIndex = 0, retryTimer = null, completed = false;

  function run() {
    if (completed) return true;
    let storage;
    try {
      storage = window.localStorage;
      if (storage.getItem(completionKey) === 'complete') { completed = true; return true; }
      // Snapshot before copying: writes change Storage.length/key ordering.
      const sources = [];
      for (let index = 0, length = storage.length; index < length; index++) {
        const key = storage.key(index);
        if (key === oldFiles || (typeof key === 'string' && key.startsWith(oldSettings))) sources.push(key);
      }
      let failed = false;
      for (const source of sources) {
        try {
          const destination = source === oldFiles ? newFiles : newSettings + source.slice(oldSettings.length);
          // Current values, including empty values, always win over the retained backup.
          if (storage.getItem(destination) !== null) continue;
          const value = storage.getItem(source);
          if (value === null) continue;
          storage.setItem(destination, value);
          if (storage.getItem(destination) !== value) failed = true;
        } catch (_) { failed = true; }
      }
      if (failed) return false;
      storage.setItem(completionKey, 'complete');
      completed = storage.getItem(completionKey) === 'complete';
      return completed;
    } catch (_) { return false; }
    // Legacy keys are deliberately never removed: they remain a recovery backup.
  }

  function attempt() {
    if (run()) {
      if (retryTimer !== null) { window.clearTimeout(retryTimer); retryTimer = null; }
      return true;
    }
    if (retryTimer === null && retryIndex < retryDelays.length) {
      retryTimer = window.setTimeout(function () { retryTimer = null; attempt(); }, retryDelays[retryIndex++]);
    }
    return false;
  }
  window.WinoidStorageMigration = Object.freeze({ run: attempt });
  // Run synchronously before shell.js reads language/settings or apps.js loads C:.
  attempt();
  window.addEventListener('pageshow', attempt);
  window.addEventListener('focus', attempt);
  window.addEventListener('storage', attempt);
})();
