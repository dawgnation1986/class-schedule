import { useEffect, useState } from 'react';

import {
  getScheduleSource,
  primeScheduleSource,
  subscribeScheduleSource,
  type ScheduleSource,
} from '@/lib/timetable/schedule-source';

/** 订阅课表数据源(内置/外置), 首次使用时自动读取持久化值 */
export function useScheduleSource(): ScheduleSource {
  const [value, setValue] = useState<ScheduleSource>(getScheduleSource());
  useEffect(() => {
    void primeScheduleSource().then(() => setValue(getScheduleSource()));
    return subscribeScheduleSource(() => setValue(getScheduleSource()));
  }, []);
  return value;
}
