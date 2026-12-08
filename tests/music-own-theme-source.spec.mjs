import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const source = path.resolve('app/src/main/java/com/anwindmusic/music');

test('music source retains independent Material controls and exposes every original slider section', () => {
  const files = readdirSync(source).filter(name => name.endsWith('.kt'));
  for (const name of files) {
    const text = readFileSync(path.join(source, name), 'utf8');
    expect(text, name).not.toMatch(/import com\.linbox\.core\.theme\.XP|com\.linbox\.core\.theme\.XP\w+\(/);
    expect(text, name).not.toContain('val sch = adaptiveScheme(false, null)');
  }
  const settings = readFileSync(path.join(source, 'MusicSettingsPage.kt'), 'utf8');
  expect(settings).toContain('import androidx.compose.material3.Slider');
  expect(settings).toContain('import androidx.compose.material3.Switch');
  expect(settings).not.toContain('LocalMusicSettingsTab');
  for (const label of ['主页背景', '歌词秀背景', '3D 歌词', '歌词词源', '本地扫描', '桌面歌词']) {
    expect(settings).toContain(`SettingsSection("${label}")`);
  }
  for (const key of ['wallTiltX', 'wallRotateY', 'tilt3d', 'lineYaw3d', 'lyricFontSize', 'homeImageDim', 'coverBlur', 'lyricBgDim', 'desktopLyricsFontSize', 'desktopLyricsOpacity']) {
    expect(settings).toContain(`${key} = it`);
  }
  expect(settings).toContain('.height(48.dp)');
  expect(settings).toContain('.keyboardAware(');
  const player = readFileSync(path.join(source, 'MusicPlayerApp.kt'), 'utf8');
  expect(player).toContain('MusicTheme(scheme)');
  expect(player).toContain('LocalAdaptiveScheme provides scheme');
  expect(player).not.toContain('PlaybackServiceController.start');
});
