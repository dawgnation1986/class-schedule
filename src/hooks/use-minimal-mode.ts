/** 极简模式开关的订阅 Hook */
import { useEffect, useState } from 'react';

import { isMinimalMode, subscribeMinimalMode } from '@/lib/appearance/minimal-mode';

export function useMinimalMode(): boolean {
  const [on, setOn] = useState(() => isMinimalMode());
  useEffect(() => subscribeMinimalMode(() => setOn(isMinimalMode())), []);
  return on;
}
