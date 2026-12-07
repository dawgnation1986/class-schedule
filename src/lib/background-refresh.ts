/**
 * 后台每日补排: 系统在空闲窗口唤醒 App, 按本地课表重新计算未来 7 天的提醒。
 * 用来兜底"多天没打开 App"或系统清理闹钟导致的提醒断档; 打开 App 时仍会正常重排。
 * 注意: 后台执行时机由系统决定, 只做兜底, 不保证准点。
 */
import { Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { primeReminders } from './notifications';

export const REMINDER_REFRESH_TASK = 'zhixu-reminder-refresh';

// defineTask 必须在模块加载时注册, 后台被唤醒时才能找到这个任务
if (!TaskManager.isTaskDefined(REMINDER_REFRESH_TASK)) {
  TaskManager.defineTask(REMINDER_REFRESH_TASK, async () => {
    try {
      await primeReminders();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/** 注册后台补排任务(重复调用不会重复注册) */
export async function registerReminderRefreshTask(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    const tasks = await TaskManager.getRegisteredTasksAsync();
    if (tasks.some((t) => t.taskName === REMINDER_REFRESH_TASK)) return;
    // 最短 15 分钟; 这里给 12 小时, 系统会把多次唤醒合并到空闲窗口
    await BackgroundTask.registerTaskAsync(REMINDER_REFRESH_TASK, { minimumInterval: 12 * 60 });
  } catch {
    // 后台任务不可用不影响前台提醒
  }
}
