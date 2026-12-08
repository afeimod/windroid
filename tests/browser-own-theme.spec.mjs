import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';

const browserRoot = new URL('../app/src/main/java/com/linbox/apps/browser/', import.meta.url);
const readBrowser = name => readFile(new URL(name, browserRoot), 'utf8');

// These are source integration guards. They do not claim to render Android Compose.
test('browser theme restores its persisted theme chain without changing desktop state', async () => {
  const source = await readBrowser('BrowserTheme.kt');
  for (const setting of ['themeManager.activeTheme', 'settingsStore.appColorMode', 'settingsStore.appAccent', 'settingsStore.fontColor']) {
    expect(source).toContain(`${setting}.collectAsState`);
  }
  expect(source).toContain('ThemeOverlay.apply(it, mode)');
  expect(source).toContain('ThemeOverlay.applyAccent(it, accent)');
  expect(source).toContain('ThemeOverlay.applyFontColor(it, fontColor)');
  expect(source).toContain('LocalWinTheme provides theme');
  expect(source).toContain('MaterialTheme(colorScheme = scheme)');
  expect(source).not.toContain('ShellThemeState.');
  expect(source).not.toContain('setDesktopAppearance');
});

test('browser page and all local portals share one own-theme scope', async () => {
  const shell = await readFile(new URL('../app/src/main/java/com/linbox/shellui/BrowserShell.kt', import.meta.url), 'utf8');
  expect(shell.indexOf('BrowserTheme {')).toBeLessThan(shell.indexOf('BrowserOverlayHost {'));
  expect(shell).not.toContain('LinBoxMaterialTheme');
  expect(shell).not.toContain('XPTheme');
  expect(shell).toContain('BrowserPermissionPrompt()');
  expect(shell).toContain('BrowserJavaScriptDialog()');
  const dialogs = await readBrowser('BrowserDialogs.kt');
  expect(dialogs).toContain('LocalBrowserModalVisible provides entries.isNotEmpty()');
  expect(dialogs).toContain('FocusRequester.Cancel');
  expect(dialogs).toContain('shape = MaterialTheme.shapes.extraLarge');
  expect(dialogs).toContain('color = containerColor');
  expect(dialogs).not.toContain('XPDialogPanel');
  expect(dialogs).not.toMatch(/\b(?:AlertDialog|Dialog)\s*\(/);
});

test('browser visual controls and scrollbar drawing no longer force XP palette', async () => {
  const files = (await readdir(browserRoot)).filter(name => name.endsWith('.kt'));
  for (const name of files) {
    const source = await readBrowser(name);
    expect(source, name).not.toMatch(/import com\.linbox\.core\.theme\.XP(?:Button|TextButton|OutlinedTextField|Checkbox|RadioButton|Slider|IconButton|Colors|Theme|DialogPanel)\b/);
    expect(source, name).not.toContain('.xpBevel(');
    expect(source, name).not.toContain('XPColors.');
  }
  const scrollbar = await readBrowser('BrowserScrollbar.kt');
  expect(scrollbar).toContain('val colors = browserScrollbarColors()');
  expect(scrollbar).toContain('val scheme = androidx.compose.material3.MaterialTheme.colorScheme');
  expect(scrollbar).not.toContain('XpScrollbar');
  expect(scrollbar).not.toContain('Color(0x');
  expect(scrollbar).toContain('input.handle(if (modalVisible) "cancel" else action');
  expect(scrollbar).toContain('PointerEventPass.Initial');
});

test('browser appearance remains reachable and writes original persisted stores', async () => {
  const settings = await readBrowser('BrowserSettingsPanel.kt');
  expect(settings).toContain('OptionsGroup("浏览器外观") { BrowserAppearanceSettings() }');
  const theme = await readBrowser('BrowserTheme.kt');
  expect(theme).toContain('app.themeManager.setTheme(variant)');
  expect(theme).toContain('app.settingsStore.setAppColorMode(value)');
  expect(theme).toContain('app.settingsStore.setAppAccent(value)');
  const content = await readBrowser('BrowserApp.kt');
  expect(content).toContain('BrowserScrollbarOverlay(tab = tab, inputBlocked = scrollbarInputBlocked || inVideoFullscreen)');
  expect(content).toContain('HomePageBgLayer(bgSpec)');
});
