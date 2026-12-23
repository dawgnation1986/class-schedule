/**
 * App 版本标识: 完整版 / 知叙课表(精简版) 共用同一套官网账号,
 * 但本地备份与云端备份必须按版本隔离, 恢复时不能互相覆盖。
 */
export type AppVariant = 'full' | 'zhixu';

/** 当前 App 属于哪一版 */
export const APP_VARIANT: AppVariant = 'full';

/** 备份文件名前缀(本地 /Class/备份 里一眼能分辨) */
export const APP_BACKUP_PREFIX = '课表备份';

/** 展示用名称 */
export const APP_VARIANT_LABEL = '完整版';

/** 跨版本恢复开关(默认关闭): 打开后允许恢复另一版本的备份, 只恢复本版本支持的项 */
export const CROSS_RESTORE_KEY = 'cloud.cross-restore';

/** 完整版 / 知叙课表 的中文名 */
export function variantLabel(v: string | null | undefined): string {
  if (v === 'zhixu') return '知叙课表（精简版）';
  if (v === 'full') return '完整版';
  return '';
}

/** 规范化服务端/备份文件里的版本标识 */
export function normalizeVariant(v: unknown): AppVariant | null {
  return v === 'full' || v === 'zhixu' ? v : null;
}

/** 旧备份没有 variant 字段: 按 App 版本号推断(1.x = 完整版, 2.x = 知叙课表) */
export function inferVariant(appVersion: unknown): AppVariant | null {
  const major = Number(String(appVersion ?? '').split('.')[0]);
  if (major === 2) return 'zhixu';
  if (major === 1) return 'full';
  return null;
}
