import { useEffect } from 'react';
import { useRouter } from 'expo-router';

import { loadAccount } from '@/lib/account';
import { IS_MINI } from '@/lib/variant';

/** 启动入口: 根据"默认起始页"设置分发到主站或课表 */
export default function IndexGate() {
  const router = useRouter();
  useEffect(() => {
    (async () => {
      // Mini 版没有主站, 永远进课表
      if (IS_MINI) {
        router.replace('/timetable');
        return;
      }
      try {
        const acc = await loadAccount();
        router.replace(acc?.startPage === 'timetable' ? '/timetable' : '/home');
      } catch {
        router.replace('/home');
      }
    })();
  }, [router]);
  return null;
}
