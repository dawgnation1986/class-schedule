/**
 * 校内页面注入样式档位 (综合管理平台右上角设置可切换)
 * - none:     不注入任何结构/样式优化, 保持教务系统原样
 * - optimize: App 风格皮肤 (表单竖排、表格卡片化、控件统一), 默认
 * - glass:    在 optimize 的结构之上注入液态玻璃: 半透明玻璃卡片 + 胶囊控件 + 流光背景
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type InjectMode = 'none' | 'optimize' | 'glass';

const KEY = 'portal.inject-mode-v1';
const VALID: InjectMode[] = ['none', 'optimize', 'glass'];

let mode: InjectMode = 'optimize';
let primed = false;
let priming: Promise<void> | null = null;
const subs = new Set<() => void>();

function notify() {
  subs.forEach((cb) => cb());
}

export function getInjectMode(): InjectMode {
  return mode;
}

/** 读取持久化档位(只读一次); 失败按默认档位处理 */
export function primeInjectMode(): Promise<void> {
  if (primed) return Promise.resolve();
  if (priming) return priming;
  priming = AsyncStorage.getItem(KEY)
    .then((v) => {
      if (v && (VALID as string[]).includes(v)) mode = v as InjectMode;
    })
    .catch(() => {})
    .finally(() => {
      primed = true;
      priming = null;
      notify();
    });
  return priming;
}

export function setInjectMode(m: InjectMode): void {
  mode = m;
  notify();
  void AsyncStorage.setItem(KEY, m).catch(() => {});
}

export function subscribeInjectMode(cb: () => void): () => void {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}
