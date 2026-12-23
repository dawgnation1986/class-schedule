/**
 * 主题预设档位系统
 * - 自定义: 玩家自己搭配(界面模式 + 亮/深 + 背景图), 切走时自动快照, 切回自动还原
 * - 内置档位: 纯白 / 纯黑 / 墨夜 / 护眼米黄 / 淡雅蓝
 * - 导出/导入: JSON 写入 /Class/主题预设 (含背景图文件), 可跨设备分享
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

import { DIR_PRESET, classCopy, classCopyFrom, classDelete, hasClassAccess, listNames, readText, writeText } from '@/lib/storage/class-folder';
import { getBackground, setBgSetting, type BgSetting } from '@/lib/appearance/background';
import { getThemeMode, saveThemeMode, type ThemeMode } from '@/lib/appearance/theme';
import { getUiMode, saveUiMode, type UiMode } from '@/lib/appearance/ui-mode';

export type PresetId = 'custom' | 'pure-white' | 'pure-black' | 'night' | 'sepia' | 'azure' | 'clay';

export type PresetDef = {
  id: PresetId;
  name: string;
  desc: string;
  /** 预览双色块 [底色, 元素色] */
  swatch: [string, string];
  icon: string;
  uiMode: UiMode;
  scheme: 'light' | 'dark';
  /** 亮色模式下的自定义调色板(护眼米黄/淡雅蓝/轻拟物) */
  palette?: 'sepia' | 'azure' | 'clay';
};

export const PRESETS: PresetDef[] = [
  { id: 'custom', name: '自定义', desc: '自己搭配的界面与背景', swatch: ['#2563eb', '#93C5FD'], icon: 'color-palette-outline', uiMode: 'original', scheme: 'light' },
  { id: 'pure-white', name: '纯白', desc: '经典白底, 清晰直白', swatch: ['#FFFFFF', '#F0F0F3'], icon: 'sunny-outline', uiMode: 'original', scheme: 'light' },
  { id: 'pure-black', name: '纯黑', desc: '纯黑底色, 省电护眼', swatch: ['#000000', '#212225'], icon: 'moon-outline', uiMode: 'original', scheme: 'dark' },
  { id: 'sepia', name: '护眼米黄', desc: '暖米纸感, 长时间阅读不累', swatch: ['#F7F1E3', '#EFE7D3'], icon: 'book-outline', uiMode: 'original', scheme: 'light', palette: 'sepia' },
  { id: 'azure', name: '淡雅蓝', desc: '浅蓝清爽, 蓝色点缀', swatch: ['#F3F8FD', '#E4EEF8'], icon: 'water-outline', uiMode: 'original', scheme: 'light', palette: 'azure' },
  { id: 'clay', name: '轻拟物', desc: '低饱和同色系 · 柔和双向阴影', swatch: ['#E7ECF4', '#EDF2F9'], icon: 'cube-outline', uiMode: 'glass', scheme: 'light', palette: 'clay' },
];

const KEY = 'theme-preset-v1';
const SNAP_KEY = 'theme-appearance-snap-v1';

/** 自定义外观快照(切到内置档位前保存, 切回"自定义"时还原) */
type AppearanceSnap = { uiMode: UiMode; themeMode: ThemeMode; bg: BgSetting };

let cache: { presetId: PresetId; snap: AppearanceSnap | null; customPalette?: CustomPaletteId; accent?: string; customHex?: CustomHex } = { presetId: 'custom', snap: null };
let loaded = false;
const subs = new Set<() => void>();

function notify() {
  subs.forEach((cb) => cb());
}

/** 启动预热(_layout 调用) */
export async function primeThemePreset(): Promise<void> {
  if (loaded) return;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const id = raw as PresetId | null;
    if (id && PRESETS.some((p) => p.id === id)) cache.presetId = id;
    const snapRaw = await AsyncStorage.getItem(SNAP_KEY);
    if (snapRaw) cache.snap = JSON.parse(snapRaw) as AppearanceSnap;
    const cpRaw = await AsyncStorage.getItem(CPALETTE_KEY);
    if (cpRaw && CUSTOM_PALETTES.some((p) => p.id === cpRaw)) cache.customPalette = cpRaw as CustomPaletteId;
    cache.accent = (await AsyncStorage.getItem(ACCENT_KEY)) ?? undefined;
    primeCustomHex(await AsyncStorage.getItem(CHEX_KEY));
  } catch {
    // 保持默认
  }
  loaded = true;
  notify();
}

/** 备份恢复后重新读取: 主题预设/配色/主色都可能有内存缓存 */
export async function reloadThemePreset(): Promise<void> {
  cache = { presetId: 'custom', snap: null };
  loaded = false;
  await primeThemePreset();
}

export function getPresetId(): PresetId {
  return loaded ? cache.presetId : 'custom';
}

export function usePresetId(): PresetId {
  // 组件侧订阅由 hooks/use-preset-id 提供; 此处仅同步读取
  return getPresetId();
}

export function subscribePreset(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

async function setPresetId(id: PresetId): Promise<void> {
  cache.presetId = id;
  await AsyncStorage.setItem(KEY, id).catch(() => {});
  notify();
}

async function snapshotCustom(): Promise<void> {
  const snap: AppearanceSnap = { uiMode: getUiMode(), themeMode: getThemeMode(), bg: getBackground() };
  cache.snap = snap;
  await AsyncStorage.setItem(SNAP_KEY, JSON.stringify(snap)).catch(() => {});
}

/** 应用预设档位 */
export async function applyPreset(id: PresetId): Promise<void> {
  if (id === 'custom') {
    const snap = cache.snap;
    if (snap) {
      await saveUiMode(snap.uiMode);
      await saveThemeMode(snap.themeMode);
      await setBgSetting(snap.bg);
    }
    await setPresetId('custom');
    return;
  }
  const def = PRESETS.find((p) => p.id === id);
  if (!def) return;
  if (cache.presetId === 'custom') await snapshotCustom();
  await saveUiMode(def.uiMode);
  await saveThemeMode(def.scheme);
  // 内置档位不使用背景图: 清除(自定义档的背景已在快照中, 切回"自定义"时自动还原)
  await setBgSetting({ ...getBackground(), uri: null });
  await setPresetId(id);
}

/** 选背景图后调用: 非自定义档自动归入"自定义"档(背景图只属于自定义档) */
export async function adoptCustomForBackground(): Promise<void> {
  if (cache.presetId !== 'custom') await setPresetId('custom');
}

/** 清空"自定义"外观快照(恢复默认外观时用: 之后切回"自定义"不会复活旧外观) */
export async function clearAppearanceSnapshot(): Promise<void> {
  cache.snap = null;
  await AsyncStorage.removeItem(SNAP_KEY).catch(() => {});
  notify();
}

/** 非自定义档下修改配色类设置时, 保持背景清除(背景图只属于自定义档) */
async function clearBgIfNotCustom(): Promise<void> {
  if (cache.presetId !== 'custom' && getBackground().uri) {
    await setBgSetting({ ...getBackground(), uri: null });
  }
}

/** 是否处于自定义调色板预设(护眼米黄/淡雅蓝) */
export function presetPalette(id: PresetId): 'sepia' | 'azure' | 'clay' | null {
  return PRESETS.find((p) => p.id === id)?.palette ?? null;
}

// ---------- 自定义配色(仅"自定义"档生效, 覆盖浅色/深色底色) ----------

export type CustomPaletteId = 'default' | 'sepia' | 'azure' | 'green' | 'pink' | 'violet';

type PaletteOverride = {
  text: string;
  background: string;
  backgroundElement: string;
  backgroundSelected: string;
  textSecondary: string;
};

export const CUSTOM_PALETTES: { id: CustomPaletteId; label: string; swatch: string; light: PaletteOverride; dark: PaletteOverride }[] = [
  { id: 'default', label: '默认', swatch: '#E0E1E6', light: { text: '#000000', background: '#ffffff', backgroundElement: '#F0F0F3', backgroundSelected: '#E0E1E6', textSecondary: '#60646C' }, dark: { text: '#ffffff', background: '#000000', backgroundElement: '#212225', backgroundSelected: '#2E3135', textSecondary: '#B0B4BA' } },
  { id: 'sepia', label: '米黄', swatch: '#F7F1E3', light: { text: '#3E3423', background: '#F7F1E3', backgroundElement: '#EFE7D3', backgroundSelected: '#E3D9BF', textSecondary: '#857A61' }, dark: { text: '#EFE7D3', background: '#1C1913', backgroundElement: '#2A251B', backgroundSelected: '#38311F', textSecondary: '#A99F86' } },
  { id: 'azure', label: '浅蓝', swatch: '#CFE0F0', light: { text: '#1B3A5C', background: '#F3F8FD', backgroundElement: '#E4EEF8', backgroundSelected: '#CFE0F0', textSecondary: '#5B7B9E' }, dark: { text: '#DCE8F5', background: '#0F1620', backgroundElement: '#1A2330', backgroundSelected: '#24334A', textSecondary: '#8FA6C0' } },
  { id: 'green', label: '浅绿', swatch: '#CFE4D1', light: { text: '#1F3A26', background: '#F1F8F2', backgroundElement: '#E2EFE3', backgroundSelected: '#CFE4D1', textSecondary: '#5F7D68' }, dark: { text: '#DCEBDC', background: '#101710', backgroundElement: '#1A261A', backgroundSelected: '#243324', textSecondary: '#93A893' } },
  { id: 'pink', label: '樱花粉', swatch: '#F2D5DF', light: { text: '#43242F', background: '#FDF3F6', backgroundElement: '#F9E6EC', backgroundSelected: '#F2D5DF', textSecondary: '#96687A' }, dark: { text: '#F5DCE4', background: '#1B1013', backgroundElement: '#2A1A20', backgroundSelected: '#38222B', textSecondary: '#B293A0' } },
  { id: 'violet', label: '淡紫', swatch: '#DFD7F1', light: { text: '#2C2350', background: '#F6F3FD', backgroundElement: '#ECE7F9', backgroundSelected: '#DFD7F1', textSecondary: '#71679B' }, dark: { text: '#E6DDF7', background: '#14101E', backgroundElement: '#201A30', backgroundSelected: '#2B2340', textSecondary: '#A296BF' } },
];

const CPALETTE_KEY = 'theme-custom-palette-v1';

/** 取当前自定义配色(默认/未设置时为 'default') */
export function getCustomPaletteId(): CustomPaletteId {
  return cache.customPalette ?? 'default';
}

/** 切换自定义配色(仅"自定义"档使用; 其他档位会忽略) */
export async function setCustomPaletteId(id: CustomPaletteId): Promise<void> {
  cache.customPalette = id;
  await AsyncStorage.setItem(CPALETTE_KEY, id).catch(() => {});
  await clearBgIfNotCustom();
  notify();
}

/** 自定义配色改动也走同一订阅通道(usePresetId 会刷新) */
export function subscribeCustomPalette(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

// ---------- 控件主色(accent): 全局按钮/链接/高亮色 ----------

export const ACCENT_PRESETS: { label: string; hex: string }[] = [
  { label: '默认蓝', hex: '#2563eb' },
  { label: '青', hex: '#0891b2' },
  { label: '绿', hex: '#16a34a' },
  { label: '紫', hex: '#7c3aed' },
  { label: '橙', hex: '#ea580c' },
  { label: '粉', hex: '#db2777' },
  { label: '红', hex: '#dc2626' },
  { label: '黑', hex: '#1f2937' },
];

const ACCENT_KEY = 'theme-accent-v1';

/** 校验 #RRGGBB, 支持缩写 #RGB */
export function normalizeHex(v: string): string | null {
  const s = v.trim();
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(s);
  if (!m) return null;
  const raw = m[1];
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw;
  return `#${full.toLowerCase()}`;
}

/** 当前控件主色(默认 #2563eb) */
export function getAccentColor(): string {
  return cache.accent ?? '#2563eb';
}

export async function setAccentColor(hex: string): Promise<void> {
  const clean = normalizeHex(hex);
  if (!clean) return;
  cache.accent = clean;
  await AsyncStorage.setItem(ACCENT_KEY, clean).catch(() => {});
  await clearBgIfNotCustom();
  notify();
}

// ---------- 自定义颜色: 在"自定义"档下覆盖所选配色的任意一项 ----------

export type CustomHex = Partial<{
  text: string;
  background: string;
  backgroundElement: string;
  backgroundSelected: string;
  textSecondary: string;
}>;

const CHEX_KEY = 'theme-custom-hex-v1';

export function getCustomHex(): CustomHex {
  return cache.customHex ?? {};
}

export async function setCustomHex(hex: CustomHex): Promise<void> {
  const next: CustomHex = { ...(cache.customHex ?? {}) };
  for (const [k, v] of Object.entries(hex) as [keyof CustomHex, string | undefined][]) {
    const clean = v ? normalizeHex(v) : null;
    if (clean) next[k] = clean;
    else delete next[k];
  }
  cache.customHex = next;
  await AsyncStorage.setItem(CHEX_KEY, JSON.stringify(cache.customHex)).catch(() => {});
  await clearBgIfNotCustom();
  notify();
}

/** 清空全部自定义颜色(真正删除覆盖, 回到所选配色的默认值) */
export async function resetCustomHex(): Promise<void> {
  cache.customHex = {};
  await AsyncStorage.removeItem(CHEX_KEY).catch(() => {});
  await clearBgIfNotCustom();
  notify();
}

function primeCustomHex(raw: string | null) {
  if (!raw) return;
  try {
    const v = JSON.parse(raw) as CustomHex;
    if (v && typeof v === 'object') cache.customHex = v;
  } catch {
    // 忽略损坏数据
  }
}

// ---------- 导出 / 导入 ----------

export type ThemeExport = {
  app: 'class-schedule-theme';
  version: 1;
  name: string;
  at: string;
  uiMode: UiMode;
  scheme: ThemeMode;
  bgOpacity: number;
  bgCtrl: boolean;
  /** 同目录的背景图文件名(无背景图时缺省) */
  bgFile?: string;
};

export type PresetFile = {
  file: string;
  data: ThemeExport;
};

/** 当前主题是否可导出(需要 /Class 权限) */
export async function canExportTheme(): Promise<boolean> {
  return hasClassAccess();
}

/** 导出当前主题到 /Class/主题预设/<名称>.theme.json (背景图一并复制) */
export async function exportTheme(name: string): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (!(await hasClassAccess())) return { ok: false, error: '需要授权访问手机 Class 文件夹才能导出到 /Class' };
  const clean = name.trim().replace(/[\\/:*?"<>|]/g, '') || '我的主题';
  const bg = getBackground();
  const exp: ThemeExport = {
    app: 'class-schedule-theme',
    version: 1,
    name: clean,
    at: new Date().toISOString(),
    uiMode: getUiMode(),
    scheme: getThemeMode() === 'dark' ? 'dark' : 'light',
    bgOpacity: bg.opacity,
    bgCtrl: !!bg.ctrl,
  };
  if (bg.uri) {
    const ext = bg.uri.split('.').pop()?.toLowerCase() || 'jpg';
    if (/^(jpg|jpeg|png|webp)$/.test(ext)) {
      const bgName = `${clean}.bg.${ext}`;
      try {
        await classCopy(bg.uri, `${DIR_PRESET}${bgName}`);
        exp.bgFile = bgName;
      } catch {
        // 背景图复制失败则不带图导出
      }
    }
  }
  const path = `${DIR_PRESET}${clean}.theme.json`;
  const ok = await writeText(path, JSON.stringify(exp, null, 2));
  return ok ? { ok: true, path } : { ok: false, error: '写入文件失败' };
}

/** 列出 /Class/主题预设 下可导入的主题 */
export async function listThemeFiles(): Promise<PresetFile[]> {
  if (!(await hasClassAccess())) return [];
  const names = await listNames(DIR_PRESET, '.theme.json');
  const out: PresetFile[] = [];
  for (const file of names) {
    const raw = await readText(`${DIR_PRESET}${file}`);
    if (!raw) continue;
    try {
      const j = JSON.parse(raw) as ThemeExport;
      if (j?.app === 'class-schedule-theme' && typeof j.name === 'string') out.push({ file, data: j });
    } catch {
      // 跳过损坏文件
    }
  }
  return out.sort((a, b) => (a.data.at < b.data.at ? 1 : -1));
}

/** 应用导入的主题(外观写入, 归入"自定义"档) */
export async function applyThemeFile(item: PresetFile): Promise<void> {
  const exp = item.data;
  if (cache.presetId === 'custom') await snapshotCustom();
  await saveUiMode(exp.uiMode);
  await saveThemeMode(exp.scheme === 'dark' ? 'dark' : exp.scheme === 'light' ? 'light' : 'light');
  let bg: BgSetting = { uri: null, opacity: exp.bgOpacity, ctrl: exp.bgCtrl };
  if (exp.bgFile) {
    const src = `${DIR_PRESET}${exp.bgFile}`;
    const ext = exp.bgFile.split('.').pop()?.toLowerCase() || 'jpg';
    // 展示主副本放应用私有目录(零权限依赖), /Class/主题预设 原文件保留
    const dest = `${FileSystem.documentDirectory}imported-bg.${ext}`;
    try {
      await classCopyFrom(src, dest);
      bg = { ...bg, uri: dest };
    } catch {
      // 找不到背景图文件则无图
    }
  }
  await setBgSetting(bg);
  await setPresetId('custom');
}

/** 删除 /Class/主题预设 下的主题文件(连同背景图) */
export async function deleteThemeFile(item: PresetFile): Promise<void> {
  await classDelete(`${DIR_PRESET}${item.file}`);
  if (item.data.bgFile) {
    await classDelete(`${DIR_PRESET}${item.data.bgFile}`);
  }
}
