/**
 * 极简模式: 只保留课表、通知、作息、导出课表与设置等必要入口
 * - 开关持久化在 AsyncStorage, 页面通过 useMinimalMode() 订阅
 * - 与 SuperGlass 无关: 极简模式只决定入口显隐, 不决定材质与布局
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'minimal-mode-v1';

let enabled = false;
let primed = false;
let priming: Promise<void> | null = null;
const subs = new Set<() => void>();

function notify() {
  subs.forEach((cb) => cb());
}

export function isMinimalMode(): boolean {
  return enabled;
}

/** 读取持久化开关(只读一次); 读取失败按关闭处理 */
export function primeMinimalMode(): Promise<void> {
  if (primed) return Promise.resolve();
  if (priming) return priming;
  priming = AsyncStorage.getItem(KEY)
    .then((v) => {
      enabled = v === '1';
    })
    .catch(() => {
      enabled = false;
    })
    .finally(() => {
      primed = true;
      priming = null;
      notify();
    });
  return priming;
}

export function setMinimalMode(v: boolean): void {
  enabled = v;
  notify();
  void AsyncStorage.setItem(KEY, v ? '1' : '0').catch(() => {});
}

export function subscribeMinimalMode(cb: () => void): () => void {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}
