/** 注入样式档位订阅 Hook: 'none' | 'optimize' | 'glass' */
import { useEffect, useState } from 'react';

import { getInjectMode, primeInjectMode, subscribeInjectMode, type InjectMode } from '@/lib/portal/inject-mode';

export function useInjectMode(): InjectMode {
  const [mode, setMode] = useState<InjectMode>(() => getInjectMode());
  useEffect(() => {
    void primeInjectMode();
    return subscribeInjectMode(() => setMode(getInjectMode()));
  }, []);
  return mode;
}
