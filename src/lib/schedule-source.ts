/**
 * 课表数据源: builtin=教务系统内置课表 / external=导入的外部课表
 * - 开关持久化在 AsyncStorage, 页面通过 useScheduleSource() 订阅
 * - 随备份/云同步一起恢复(BACKUP_SECTIONS 里注册了 schedule.source.v1)
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { IS_MINI } from './variant';

export type ScheduleSource = 'builtin' | 'external';

const KEY = 'schedule.source.v1';

let source: ScheduleSource = 'builtin';
let primed = false;
let priming: Promise<void> | null = null;
const subs = new Set<() => void>();

function notify() {
  subs.forEach((cb) => cb());
}

export function getScheduleSource(): ScheduleSource {
  return source;
}

export function isExternalSchedule(): boolean {
  return source === 'external';
}

/** 读取持久化选项(只读一次); 读取失败按内置课表处理 */
export function primeScheduleSource(): Promise<void> {
  if (primed) return Promise.resolve();
  if (priming) return priming;
  priming = AsyncStorage.getItem(KEY)
    .then((v) => {
      // Mini 版没有内置课表可用, 未设置过时默认走外置课表
      source = v === 'external' ? 'external' : v === 'builtin' ? 'builtin' : IS_MINI ? 'external' : 'builtin';
    })
    .catch(() => {
      source = IS_MINI ? 'external' : 'builtin';
    })
    .finally(() => {
      primed = true;
      priming = null;
      notify();
    });
  return priming;
}

export function setScheduleSource(v: ScheduleSource): void {
  if (source === v) return;
  source = v;
  notify();
  void AsyncStorage.setItem(KEY, v).catch(() => {});
}

/** 恢复备份后重新读取持久化值(内存里的旧值会失效) */
export async function reloadScheduleSource(): Promise<void> {
  primed = false;
  await primeScheduleSource();
}

export function subscribeScheduleSource(cb: () => void): () => void {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}
