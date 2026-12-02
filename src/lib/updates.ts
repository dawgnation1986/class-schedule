/**
 * 应用内检查更新: 读取 GitHub Releases 最新版并与当前版本比对
 * 仓库: dawgnation1986/class-schedule (公开)
 * 发版约定: tag = v{version} (如 v1.0.0), release 资产里放 APK
 */

import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';

import { getMirrors, testAllMirrors, type Mirror } from './gh-mirrors';
import { IS_MINI } from './variant';

const REPO = 'dawgnation1986/class-schedule';
export { REPO };
// 注意: /releases/latest 不含预发布版本; 列表接口偶发索引滞后(新版本已发布却不在列表里),
// 所以两个接口都查, 取版本号最高的一个
const RELEASES_URL = `https://api.github.com/repos/${REPO}/releases?per_page=10`;
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;

/** 当前版本 (app.json version) */
export function currentVersion(): string {
  return Constants.expoConfig?.version ?? '0.0.0';
}

export type UpdateInfo = {
  hasUpdate: boolean;
  current: string;
  latest: string;
  /** APK 下载直链 (release 资产) */
  apkUrl: string | null;
  /** APK 文件大小 (字节, 未知为 null) */
  sizeHint: number | null;
  /** Release 说明 */
  notes: string;
  publishedAt: string;
  /** 是否为预发布版本 (tag 带 -pre / -rc 等后缀) */
  prerelease: boolean;
};

function parseTag(tag: string): string {
  return tag.replace(/^v/i, '').trim();
}

/** 比较版本号: a > b 返回 1, a < b 返回 -1, 相等返回 0 (支持 1.2.3 数字段比较) */
function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/** 单条 Release 的字段(列表接口与 latest 接口结构一致) */
type ReleaseJson = {
  tag_name?: string;
  body?: string;
  published_at?: string;
  prerelease?: boolean;
  assets?: { name: string; size?: number; browser_download_url: string }[];
};

async function fetchReleaseJson(url: string): Promise<unknown> {
  const r = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'class-schedule-app' },
  });
  if (!r.ok) return null;
  return r.json();
}

function toUpdateInfo(j: ReleaseJson, current: string): UpdateInfo | null {
  if (!j?.tag_name) return null;
  const latest = parseTag(j.tag_name);
  // 同一个 Release 同时挂着完整版与 Mini 的 APK: 完整版跳过 *-mini.apk,
  // Mini 只认 mini 资产(没找到就退到 Releases 页手动下载, 绝不安装完整版)
  const apks = (j.assets ?? []).filter((a) => a.name.toLowerCase().endsWith('.apk'));
  const isMiniAsset = (name: string) =>
    /(^|[-_.])mini([-_.]|$)/i.test(name) || name.toLowerCase().includes('mini');
  const apk = apks.find((a) => (IS_MINI ? isMiniAsset(a.name) : !isMiniAsset(a.name)));
  return {
    hasUpdate: cmpVersion(latest, current) > 0,
    current,
    latest,
    apkUrl: apk?.browser_download_url ?? null,
    sizeHint: apk?.size ?? null,
    notes: j.body ?? '',
    publishedAt: j.published_at ?? '',
    prerelease: j.prerelease ?? /-/.test(latest),
  };
}

/** 查询最新 Release; 网络失败返回 null (不影响使用) */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  try {
    // /releases 列表接口曾出现索引滞后: 新版本已发布, latest 能拿到但列表里没有,
    // 导致旧客户端一直检测不到更新. 这里两个接口并行查, 取版本号最高的一个
    const [one, list] = await Promise.all([
      fetchReleaseJson(LATEST_URL).catch(() => null),
      fetchReleaseJson(RELEASES_URL).catch(() => null),
    ]);
    const candidates: ReleaseJson[] = [];
    if (one && typeof one === 'object' && !Array.isArray(one)) candidates.push(one as ReleaseJson);
    if (Array.isArray(list)) candidates.push(...(list as ReleaseJson[]));
    const valid = candidates.filter((j) => !!j?.tag_name);
    if (!valid.length) return null;
    const current = currentVersion();
    let best: UpdateInfo | null = null;
    for (const j of valid) {
      const info = toUpdateInfo(j, current);
      if (info && (!best || cmpVersion(info.latest, best.latest) > 0)) best = info;
    }
    return best;
  } catch {
    return null;
  }
}

/** 打开 APK 下载 (原生端用系统浏览器; Web 端打开 releases 页) */
export function openDownload(info: UpdateInfo): void {
  const url = info.apkUrl ?? RELEASES_PAGE;
  if (Platform.OS === 'web') {
    void Linking.openURL(RELEASES_PAGE);
  } else {
    void Linking.openURL(url);
  }
}

export { RELEASES_PAGE };

/** 下载事件: log 行 / 进度 */
export type DlEvent =
  | { type: 'log'; line: string }
  | { type: 'progress'; written: number; total: number; speed: number };

export function fmtSize(n: number): string {
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`;
}

/** 秒 → 「1分23秒」, 用于下载剩余时间/耗时 */
export function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0秒';
  const s = Math.round(sec);
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}分${r}秒` : `${m}分`;
}

const SKIP_VERSION_KEY = 'update.skip.version.v1';

/** 用户点过「忽略此版本」的版本号; 启动弹窗遇到它就不再提示 */
export async function getSkippedVersion(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SKIP_VERSION_KEY);
  } catch {
    return null;
  }
}

/** 忽略/恢复某个版本(null 表示恢复提醒) */
export async function setSkippedVersion(v: string | null): Promise<void> {
  try {
    if (v) await AsyncStorage.setItem(SKIP_VERSION_KEY, v);
    else await AsyncStorage.removeItem(SKIP_VERSION_KEY);
  } catch {
    // 存不下不影响更新本身
  }
}

const APK_PATH = `${FileSystem.cacheDirectory}update.apk`;

/** 内置下载 APK: 自动测速排序镜像 → 依次尝试(单源 6 秒内 <200KB/s 判定为慢自动切换) */
export async function downloadApk(
  info: UpdateInfo,
  onEvent: (e: DlEvent) => void,
  cancelled: { current: boolean },
): Promise<string> {
  const apkUrl = info.apkUrl;
  if (!apkUrl) throw new Error('该版本没有 APK 资产');
  await FileSystem.deleteAsync(APK_PATH, { idempotent: true }).catch(() => {});

  onEvent({ type: 'log', line: '正在测试镜像连通性…' });
  let list: Mirror[] = [];
  try {
    const mirrors = await getMirrors();
    const tested = await testAllMirrors(mirrors);
    tested.sort((a, b) => (a.ms < 0 ? 1 : b.ms < 0 ? -1 : a.ms - b.ms));
    list = tested.map((t) => t.mirror);
    for (const t of tested) {
      onEvent({ type: 'log', line: `${t.mirror.name}: ${t.ms < 0 ? '不可用' : `${t.ms}ms`}` });
    }
  } catch {
    list = await getMirrors();
  }

  let lastErr: unknown = null;
  for (let i = 0; i < list.length; i++) {
    if (cancelled.current) throw new Error('已取消');
    const m = list[i];
    onEvent({ type: 'log', line: `[${i + 1}/${list.length}] 通过 ${m.name} 下载…` });
    try {
      const uri = await tryDownload(m.prefix + apkUrl, onEvent, cancelled, m.name);
      if (cancelled.current) throw new Error('已取消');
      onEvent({ type: 'log', line: `下载完成，APK 已就绪` });
      return uri;
    } catch (e) {
      if (cancelled.current) throw new Error('已取消');
      lastErr = e;
      onEvent({ type: 'log', line: `✗ ${m.name} 失败：${e instanceof Error ? e.message : '未知错误'}` });
    }
  }
  throw lastErr ?? new Error('所有下载源均失败');
}

/** 单源下载, 6 秒速度检测, 过慢自动放弃换下一个源 */
async function tryDownload(
  url: string,
  onEvent: (e: DlEvent) => void,
  cancelled: { current: boolean },
  name: string,
): Promise<string> {
  const start = Date.now();
  let slowKicked = false;
  let lastBytes = 0;
  let lastTime = start;
  const resumable = FileSystem.createDownloadResumable(
    url,
    APK_PATH,
    {},
    (p) => {
      // 用户点了"取消下载": 立即中断当前传输, 不再继续写文件
      if (cancelled.current) {
        resumable.cancelAsync().catch(() => {});
        return;
      }
      const nowT = Date.now();
      if (!slowKicked && nowT - start > 6000) {
        slowKicked = true;
        if (p.totalBytesWritten / ((nowT - start) / 1000) < 200 * 1024) {
          onEvent({ type: 'log', line: `${name} 速度过慢，切换下一个源…` });
          resumable.cancelAsync().catch(() => {});
          return;
        }
      }
      if (nowT - lastTime >= 800 || p.totalBytesWritten === p.totalBytesExpectedToWrite) {
        const speed = (p.totalBytesWritten - lastBytes) / Math.max((nowT - lastTime) / 1000, 0.001);
        lastBytes = p.totalBytesWritten;
        lastTime = nowT;
        onEvent({
          type: 'progress',
          written: p.totalBytesWritten,
          total: p.totalBytesExpectedToWrite,
          speed,
        });
      }
    },
  );
  try {
    const r = await resumable.downloadAsync();
    if (cancelled.current) {
      await FileSystem.deleteAsync(APK_PATH, { idempotent: true }).catch(() => {});
      throw new Error('已取消');
    }
    if (!r || r.status !== 200) throw new Error(`HTTP ${r?.status ?? '?'}`);
    return r.uri;
  } catch (e) {
    await resumable.cancelAsync().catch(() => {});
    throw e;
  }
}

/** 拉起系统 APK 安装器 */
export async function installApk(fileUri: string): Promise<void> {
  if (Platform.OS === 'web') {
    void Linking.openURL(RELEASES_PAGE);
    return;
  }
  const contentUri = await FileSystem.getContentUriAsync(fileUri);
  // SDK 57 的 expo-intent-launcher 不再导出 ACTION_INSTALL_PACKAGE 常量, 直接传原生 action
  await IntentLauncher.startActivityAsync('android.intent.action.INSTALL_PACKAGE', {
    data: contentUri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
  });
}
