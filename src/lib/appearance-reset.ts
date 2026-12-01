/**
 * 恢复默认外观: 极简模式开启时调用, 把个性化设置一次性清干净
 * - 纯白档(原版界面 + 浅色) + 无背景图 + 控件不透明
 * - 清空"自定义"快照与自定义配色/主色, 之后切回"自定义"也不会复活旧外观
 * - 关闭 SuperGlass / 玻璃皮肤 / 墨夜玻璃开关, 底栏回到默认奶白液态胶囊
 */
import { setBgSetting } from './background';
import { saveThemeMode } from './theme';
import { saveUiMode } from './ui-mode';
import { applyPreset, clearAppearanceSnapshot, resetCustomHex, setAccentColor, setCustomPaletteId } from './theme-preset';
import { setSuperGlass } from './super-glass';
import { setGlassSkin } from './glass-skin';
import { setNightGlassDisabled } from './night-glass';
import { setTabBarLook } from './tab-bar-style';

const DEFAULT_ACCENT = '#2563eb';
const DEFAULT_BG = { uri: null, opacity: 0.25, ctrl: false };
const DEFAULT_TAB_BAR = { color: '#F7F3EA', seeThrough: true, alpha: 0.06, liquid: true };

export async function resetAppearanceToDefault(): Promise<void> {
  // 预设档先落盘(会顺带清背景图并把外观切到 原版界面 + 浅色)
  await applyPreset('pure-white');
  await setBgSetting(DEFAULT_BG);
  // 不留旧快照: 之后手动选"自定义"也不会恢复玻璃/深色等旧设置
  await clearAppearanceSnapshot();
  await setCustomPaletteId('default');
  await setAccentColor(DEFAULT_ACCENT);
  await resetCustomHex();
  await saveUiMode('original');
  await saveThemeMode('light');
  // 材质类开关全部回默认
  setSuperGlass(false);
  await setGlassSkin(false);
  await setNightGlassDisabled(false);
  await setTabBarLook(DEFAULT_TAB_BAR);
}
