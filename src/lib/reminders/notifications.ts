/** 上课提醒: 按周课表为未来 7 天排本地通知(上课/下课提前 N 分钟, 设置页可调)
 *  注意: Expo Go (Android, SDK 53+) 已移除 expo-notifications, import 时即抛错;
 *  因此先用 expo-constants 识别 Expo Go 再惰性 require, 保证主功能不受影响。 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { beijingNow, fetchTimetable, type Timetable } from '../timetable/timetable';
import { getCachedExams, getGradesStat, type ExamInfo } from '../portal/school-data';
import { getCachedWeather } from '../content/weather';
import { getPeriodTimes, primeScheduleTimes } from '../timetable/schedule-times';
import { loadSettings, loadTimetableCache, saveTimetableCache, weekKeyOf } from '../timetable/settings';
import { getScheduleSource, primeScheduleSource } from '../timetable/schedule-source';
import { loadCurrentWeekTimetable } from '../timetable/timetable-semester';
import { refreshWidgets } from '../widget/widget';

type NotificationsModule = typeof import('expo-notifications');

/** 提醒提前分钟数设置(上课前/下课前, 0-30 分钟, 默认上课前 5 分钟、下课前 1 分钟) */
export type ReminderMinutes = { start: number; end: number };

const REMIND_KEY = 'reminder.minutes.v1';
export const DEFAULT_REMINDER_MINUTES: ReminderMinutes = { start: 5, end: 1 };

let remindCache: ReminderMinutes | null = null;
const remindSubs = new Set<() => void>();

/** 最近一次课表(内存): 修改提前分钟数后立即重排, 不用等下次打开课表 */
let lastTimetable: Timetable | null = null;
let rescheduleTimer: ReturnType<typeof setTimeout> | null = null;

/** 通知运行态(内存): 只给自检日志/开发者选项看, 不落盘; 用来判断"到底排没排、有没有收到" */
export type NotifyRuntime = {
  initedAt: string | null;
  handlerReady: boolean;
  lastScheduleAt: string | null;
  lastScheduleCount: number;
  lastScheduleError: string | null;
  lastTestAt: string | null;
  lastTestResult: string | null;
  lastReceivedAt: string | null;
  lastOpenedAt: string | null;
};

const runtime: NotifyRuntime = {
  initedAt: null,
  handlerReady: false,
  lastScheduleAt: null,
  lastScheduleCount: 0,
  lastScheduleError: null,
  lastTestAt: null,
  lastTestResult: null,
  lastReceivedAt: null,
  lastOpenedAt: null,
};

export function getNotifyRuntime(): NotifyRuntime {
  return { ...runtime };
}

function clock(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function clampMin(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(30, Math.max(0, n)) : 0;
}

export function subscribeReminderMinutes(fn: () => void): () => void {
  remindSubs.add(fn);
  return () => remindSubs.delete(fn);
}

/** 当前提醒提前分钟数(内存缓存) */
export async function getReminderMinutes(): Promise<ReminderMinutes> {
  if (remindCache) return remindCache;
  try {
    const raw = await AsyncStorage.getItem(REMIND_KEY);
    if (raw) {
      const j = JSON.parse(raw) as Partial<ReminderMinutes>;
      remindCache = { start: clampMin(j.start), end: clampMin(j.end) };
      return remindCache;
    }
  } catch {
    // 读失败用默认
  }
  remindCache = { ...DEFAULT_REMINDER_MINUTES };
  return remindCache;
}

/** 修改提醒提前分钟数; 返回应用后的值 */
export async function setReminderMinutes(v: ReminderMinutes): Promise<ReminderMinutes> {
  remindCache = { start: clampMin(v.start), end: clampMin(v.end) };
  await AsyncStorage.setItem(REMIND_KEY, JSON.stringify(remindCache)).catch(() => {});
  remindSubs.forEach((f) => f());
  // 边点边排会重复取消/排期, 合并成一次(800ms 内只排一次)
  if (rescheduleTimer) clearTimeout(rescheduleTimer);
  rescheduleTimer = setTimeout(() => {
    rescheduleTimer = null;
    if (lastTimetable) void scheduleClassReminders(lastTimetable);
  }, 800);
  return remindCache;
}

/** 备份恢复后调用: 清空通知模块的内存缓存(提前分钟数/考试提醒/早报开关),
 *  再按恢复后的设置重排提醒。备份只写 AsyncStorage, 不重置缓存会继续用旧值,
 *  表现就是"提醒设置没跟着备份恢复"。 */
export async function reloadNotificationsFromBackup(): Promise<void> {
  remindCache = null;
  examEnabledCache = null;
  dailyEnabledCache = null;
  // 内存里可能是恢复前的课表/考试缓存, 丢掉后按恢复后的设置/数据源重新取
  lastTimetable = null;
  lastExams = [];
  remindSubs.forEach((f) => f());
  examSubs.forEach((f) => f());
  dailySubs.forEach((f) => f());
  await primeReminders();
}

/** Expo Go Android 下 import expo-notifications 会直接抛错, 直接跳过 */
let handlerReady = false;

/** 前台收到通知时的展示策略: 不注册这个 handler, 前台通知会被系统静默丢弃
 *  (开发者选项里的"测试通知"就是因此看不到) */
function ensureForegroundHandler(Notifications: NotificationsModule): void {
  if (handlerReady || Platform.OS === 'web') return;
  handlerReady = true;
  runtime.handlerReady = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function loadNotifications(): NotificationsModule | null {
  const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  if (inExpoGo && Platform.OS === 'android') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-notifications') as NotificationsModule;
    ensureForegroundHandler(mod);
    return mod;
  } catch {
    return null;
  }
}

/** 把"当天第 mins 分钟"转成具体时间点 */
function atMinutes(day: Date, mins: number): Date {
  const d = new Date(day);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
}

function hmToMin(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}

/** 通知渠道: 上课 / 下课 / 考试分开注册, 系统通知设置里可分别查看与管理
 *  渠道 ID 带版本号: 属性(声音/振动/锁屏显示)创建后无法修改, 需要变更时换新 ID 并删旧渠道,
 *  由系统按新渠道的默认值重新生成(悬浮/声音/振动/锁屏内容全部打开)。 */
export const START_CHANNEL_ID = 'class-start-v4';
export const END_CHANNEL_ID = 'class-end-v2';
export const EXAM_CHANNEL_ID = 'exam-remind-v2';
export const DAILY_CHANNEL_ID = 'daily-report-v2';
export const GRADE_CHANNEL_ID = 'grade-update-v2';

/** 渠道结构版本: 需要强制重建一次渠道时 +1 */
const CHANNEL_SCHEMA = 2;
/** Android 里"能弹横幅/悬浮"的最低重要级(IMPORTANCE_HIGH); 高于它的数值(部分机型报 6)都算正常 */
export const BANNER_MIN_IMPORTANCE = 4;
const SCHEMA_KEY = 'notif.channel.schema.v1';

/** 历史渠道 ID(合并渠道 + 旧版本各渠道), 启动时清理, 避免系统设置里残留重复项 */
const LEGACY_CHANNEL_IDS = [
  'class-remind-v2',
  'class-start-v3',
  'class-end-v1',
  'exam-remind-v1',
  'daily-report-v1',
  'grade-update-v1',
];

export type NotificationChannelDef = { id: string; name: string; desc: string };

/** 全部通知渠道(设置页用于展示/逐个跳转系统设置) */
export const NOTIFICATION_CHANNELS: NotificationChannelDef[] = [
  { id: START_CHANNEL_ID, name: '上课提醒', desc: '上课前的提醒' },
  { id: END_CHANNEL_ID, name: '下课提醒', desc: '下课前的提醒' },
  { id: EXAM_CHANNEL_ID, name: '考试提醒', desc: '考前一天与考试当天提醒' },
  { id: DAILY_CHANNEL_ID, name: '每日早报', desc: '每天 07:00 的天气与课程早报' },
  { id: GRADE_CHANNEL_ID, name: '成绩更新', desc: '查到新成绩时提醒' },
];

/** 渠道状态: ok=已存在且完整 / created=新建 / recreated=重建 / unavailable=模块不可用 */
export type ReminderChannelStatus = 'ok' | 'created' | 'recreated' | 'unavailable';

/** 创建渠道时使用的完整默认值: MAX 重要级 + 默认声音 + 振动 + 锁屏显示通知及内容 */
function fullChannelOptions(Notifications: NotificationsModule, name: string, description: string) {
  return {
    name,
    description,
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 350, 250, 350],
    enableVibrate: true,
    enableLights: true,
    showBadge: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  };
}

/** 确保全部通知渠道存在且为完整默认值: 缺失或重要级不足则创建/重建 */
export async function ensureReminderChannel(force = false): Promise<ReminderChannelStatus> {
  const Notifications = loadNotifications();
  if (!Notifications || Platform.OS !== 'android') return 'unavailable';
  try {
    const schema = Number(await AsyncStorage.getItem(SCHEMA_KEY)) || 0;
    // 渠道属性创建后不可修改: 只有结构版本升级才强制重建,
    // 其余情况只修复"真的弹不出横幅"的渠道, 避免每次修复都把用户调好的声音/振动重置掉
    const schemaOutdated = schema < CHANNEL_SCHEMA;
    void force;

    // 清理历史渠道 ID(含旧合并渠道), 避免系统设置里出现重复/属性不全的条目
    for (const id of LEGACY_CHANNEL_IDS) {
      if (await Notifications.getNotificationChannelAsync(id)) {
        await Notifications.deleteNotificationChannelAsync(id);
      }
    }

    let worst: ReminderChannelStatus = 'ok';
    for (const def of NOTIFICATION_CHANNELS) {
      const ch = await Notifications.getNotificationChannelAsync(def.id);
      const imp = ch ? Number(ch.importance) : -1;
      // 重要级 >= HIGH 就能弹横幅; 部分机型把 MAX 报成 6, 不能与枚举做等值比较
      const healthy = !!ch && Number.isFinite(imp) && imp >= BANNER_MIN_IMPORTANCE;
      if (healthy && !schemaOutdated) continue;
      if (ch) await Notifications.deleteNotificationChannelAsync(def.id);
      await Notifications.setNotificationChannelAsync(
        def.id,
        fullChannelOptions(Notifications, def.name, def.desc),
      );
      if (ch) worst = 'recreated';
      else if (worst === 'ok') worst = 'created';
    }
    await AsyncStorage.setItem(SCHEMA_KEY, String(CHANNEL_SCHEMA)).catch(() => {});
    return worst;
  } catch {
    return 'unavailable';
  }
}

/** 渠道体检: 只把"真的会导致不弹"的问题算异常; 声音/振动/锁屏是用户偏好, 只记原始值供诊断 */
export type ChannelHealth = {
  id: string;
  name: string;
  exists: boolean;
  issues: string[];
  /** 系统返回的原始数值, 写日志/诊断用 */
  raw?: string;
};

export async function checkNotificationChannels(): Promise<ChannelHealth[]> {
  const Notifications = loadNotifications();
  if (!Notifications || Platform.OS !== 'android') {
    return NOTIFICATION_CHANNELS.map((c) => ({ id: c.id, name: c.name, exists: false, issues: ['当前环境不支持'] }));
  }
  const out: ChannelHealth[] = [];
  for (const def of NOTIFICATION_CHANNELS) {
    try {
      const ch = await Notifications.getNotificationChannelAsync(def.id);
      if (!ch) {
        out.push({ id: def.id, name: def.name, exists: false, issues: ['渠道未创建'] });
        continue;
      }
      const imp = Number(ch.importance);
      const issues: string[] = [];
      if (!Number.isFinite(imp) || imp < BANNER_MIN_IMPORTANCE) issues.push('重要级不足(弹不出横幅)');
      const raw = `importance=${imp} sound=${ch.sound === null || ch.sound === undefined ? '无' : '有'} vibrate=${
        ch.enableVibrate === false ? '关' : '开'
      } lockscreen=${String(ch.lockscreenVisibility)}`;
      out.push({ id: def.id, name: def.name, exists: true, issues, raw });
    } catch {
      out.push({ id: def.id, name: def.name, exists: false, issues: ['读取失败'] });
    }
  }
  return out;
}

/** 打开系统「通知设置」页(本应用) */
export async function openNotificationSettings(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const pkg = Constants.expoConfig?.android?.package;
    if (!pkg) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
    await IntentLauncher.startActivityAsync('android.settings.APP_NOTIFICATION_SETTINGS', {
      extra: { 'android.provider.extra.APP_PACKAGE': pkg },
    });
    return true;
  } catch {
    return false;
  }
}

/** 打开某个通知渠道的系统设置页(可单独调悬浮/声音/振动/锁屏) */
export async function openChannelNotificationSettings(channelId: string): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const pkg = Constants.expoConfig?.android?.package;
    if (!pkg) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
    await IntentLauncher.startActivityAsync('android.settings.CHANNEL_NOTIFICATION_SETTINGS', {
      extra: {
        'android.provider.extra.APP_PACKAGE': pkg,
        'android.provider.extra.CHANNEL_ID': channelId,
      },
    });
    return true;
  } catch {
    return false;
  }
}

const BATTERY_ASKED_KEY = 'notif.battery-asked.v2';

/** 打开系统「忽略电池优化」授权页: 国产系统不开自启动也能按时收到提醒 */
export async function requestIgnoreBatteryOptimizations(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const pkg = Constants.expoConfig?.android?.package;
    if (!pkg) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
    await IntentLauncher.startActivityAsync('android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', {
      data: `package:${pkg}`,
    });
    return true;
  } catch {
    return false;
  }
}

/** 打开厂商「自启动管理」页(小米/华为/荣耀/OPPO/vivo 等), 找不到时退回应用详情页 */
export async function openAutoStartSettings(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const pkg = Constants.expoConfig?.android?.package;
    if (!pkg) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Device = require('expo-device') as typeof import('expo-device');
    const maker = String(Device.manufacturer ?? '').toLowerCase();
    const targets: { pkg: string; cls: string; action?: string }[] = [];
    if (/xiaomi|redmi|poco/.test(maker)) {
      targets.push({
        pkg: 'com.miui.securitycenter',
        cls: 'com.miui.permcenter.autostart.AutoStartManagementActivity',
        action: 'miui.intent.action.OP_AUTO_START',
      });
    }
    if (/huawei/.test(maker)) {
      targets.push({
        pkg: 'com.huawei.systemmanager',
        cls: 'com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity',
      });
    }
    if (/honor/.test(maker)) {
      targets.push({
        pkg: 'com.hihonor.systemmanager',
        cls: 'com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity',
      });
    }
    if (/oppo|realme|oneplus/.test(maker)) {
      targets.push({
        pkg: 'com.coloros.safecenter',
        cls: 'com.coloros.safecenter.permission.startup.StartupAppListActivity',
      });
      targets.push({
        pkg: 'com.oppo.safe',
        cls: 'com.oppo.safe.permission.startup.StartupAppListActivity',
      });
    }
    if (/vivo|iqoo/.test(maker)) {
      targets.push({
        pkg: 'com.vivo.permissionmanager',
        cls: 'com.vivo.permissionmanager.activity.BgStartUpManagerActivity',
      });
    }
    if (/meizu/.test(maker)) {
      targets.push({ pkg: 'com.meizu.safe', cls: 'com.meizu.safe.permission.SmartBGActivity' });
    }
    for (const t of targets) {
      try {
        await IntentLauncher.startActivityAsync(t.action ?? 'android.intent.action.MAIN', {
          packageName: t.pkg,
          className: t.cls,
        });
        return true;
      } catch {
        // 该机型没有这个页面, 试下一个
      }
    }
    // 兜底: 应用详情页, 用户可手动找到「自启动 / 后台管理」
    await IntentLauncher.startActivityAsync('android.settings.APPLICATION_DETAILS_SETTINGS', {
      data: `package:${pkg}`,
    });
    return true;
  } catch {
    return false;
  }
}

/** 本次启动是否刚完成版本更新(用于把"更新后自启动可能被重置"讲清楚) */
let justUpgraded = false;

/** App 启动时调用: 自动创建/修复渠道 + 权限未授权时请求一次(不弹则需用户去系统设置开) */
export async function initNotifications(): Promise<void> {
  const Notifications = loadNotifications();
  if (!Notifications) return;
  runtime.initedAt = clock();
  try {
    // 记录"真的收到了/点开了", 日志里才有判断依据
    Notifications.addNotificationReceivedListener(() => {
      runtime.lastReceivedAt = clock();
    });
    Notifications.addNotificationResponseReceivedListener(() => {
      runtime.lastOpenedAt = clock();
    });
  } catch {
    // 监听注册失败不影响提醒
  }
  await ensureReminderChannel();
  try {
    let p = await Notifications.getPermissionsAsync();
    if (!p.granted) p = await Notifications.requestPermissionsAsync();
    if (!p.granted) return;
  } catch {
    return; // 权限请求失败不影响启动
  }
  // 首次拿到通知权限后询问一次: 是否关闭电池优化(替代手动开自启动)
  try {
    if (await AsyncStorage.getItem(BATTERY_ASKED_KEY)) return;
    await AsyncStorage.setItem(BATTERY_ASKED_KEY, '1');
    setTimeout(() => {
      Alert.alert(
        justUpgraded ? '更新后请检查后台设置' : '让提醒准时弹出',
        justUpgraded
          ? '应用更新后, 小米/华为/荣耀/OPPO/vivo 等手机可能把「自启动」和电池优化白名单重置, 导致上下课提醒不弹。\n\n请重新确认两步：\n① 允许「忽略电池优化」\n② 系统设置里允许「自启动」'
          : '小米/华为/荣耀/OPPO/vivo 等手机会在锁屏或重启后限制后台, 导致上下课提醒延迟或不弹。\n\n建议两步都完成：\n① 允许「忽略电池优化」\n② 在系统设置里允许「自启动」',
        [
          { text: '暂不', style: 'cancel' },
          { text: '自启动设置', onPress: () => void openAutoStartSettings() },
          { text: '忽略电池优化', onPress: () => void requestIgnoreBatteryOptimizations() },
        ],
      );
    }, 1200);
  } catch {
    // 询问失败不影响启动
  }
}

/** App 启动时用上次课表补排提醒(用户没进课表页也能收到通知) */
export async function primeReminders(): Promise<void> {
  const Notifications = loadNotifications();
  if (!Notifications) return;
  try {
    // 启动时权限由 initNotifications 负责申请, 这里只补排, 避免重复弹权限框
    if (!(await Notifications.getPermissionsAsync()).granted) return;
  } catch {
    return;
  }
  // 考试提醒独立于课表缓存, 有缓存就先补排
  try {
    const exams = lastExams.length ? lastExams : await getCachedExams();
    if (exams.length) await scheduleExamReminders(exams);
    await scheduleDailyReport();
  } catch {
    // 补排失败不影响启动
  }
  // 外置课表: 直接用当前周的分周课表补排, 不依赖内置课表缓存/班级设置
  try {
    await primeScheduleSource();
    if (getScheduleSource() === 'external') {
      const cur = await loadCurrentWeekTimetable();
      if (cur) await scheduleClassReminders(cur);
      return;
    }
  } catch {
    // 读失败继续走内置课表逻辑
  }
  if (lastTimetable) {
    await scheduleClassReminders(lastTimetable);
    return;
  }
  try {
    await primeScheduleTimes();
    if (!(await loadSettings())) return;
    const cached = await loadTimetableCache();
    // 跨周的旧课表不排, 避免按上周课程发错误提醒
    if (!cached || cached.weekKey !== weekKeyOf(beijingNow())) return;
    await scheduleClassReminders(cached.tt);
  } catch {
    // 提醒是增强功能, 失败静默
  }
}

const APP_VERSION_KEY = 'notif.last-version.v1';

export type MaintainResult = {
  /** 版本变化(新安装/更新/清数据)时按"重排修复"处理 */
  upgraded: boolean;
  version: string;
  permission: 'granted' | 'denied' | 'unavailable';
  channel: ReminderChannelStatus;
};

/**
 * 启动维护: 每次启动校验通知渠道并补排提醒;
 * 版本号变化(安装/更新后)强制重建渠道 + 重排全部提醒, 并重置"电池优化已询问"标记,
 * 避免同设备反复清数据/重装导致渠道缺失、提醒不弹。
 */
export async function maintainNotifications(): Promise<MaintainResult> {
  const version = Constants.expoConfig?.version ?? '0';
  const Notifications = loadNotifications();
  if (!Notifications) return { upgraded: false, version, permission: 'unavailable', channel: 'unavailable' };

  let last: string | null = null;
  try {
    last = await AsyncStorage.getItem(APP_VERSION_KEY);
  } catch {
    // 读不到按首次安装处理
  }
  const upgraded = last !== version;
  justUpgraded = upgraded;
  // 重装/更新后渠道与电池优化白名单都可能被系统清空: 重建渠道, 并允许再次引导自启动
  if (upgraded) await AsyncStorage.removeItem(BATTERY_ASKED_KEY).catch(() => {});

  const channel = await ensureReminderChannel(upgraded);
  if (upgraded) await AsyncStorage.setItem(APP_VERSION_KEY, version).catch(() => {});

  let permission: MaintainResult['permission'] = 'denied';
  // 只有"用户已明确拒绝且系统不再弹窗"才提示去设置; 首次安装(undetermined)交给 initNotifications 申请
  let blocked = false;
  try {
    const p = await Notifications.getPermissionsAsync();
    permission = p.granted ? 'granted' : 'denied';
    blocked = !p.granted && p.status === 'denied' && p.canAskAgain === false;
  } catch {
    permission = 'denied';
  }
  if (permission === 'granted') await primeReminders();
  // 系统不再弹权限框时, 每个版本提醒一次去系统设置打开
  if (blocked) {
    try {
      const askedKey = `notif.denied-prompt.${version}`;
      if (!(await AsyncStorage.getItem(askedKey))) {
        await AsyncStorage.setItem(askedKey, '1').catch(() => {});
        setTimeout(() => {
          Alert.alert(
            '通知权限未开启',
            '上下课提醒需要通知权限, 否则不会弹任何提醒。\n请到系统设置 → 通知, 允许本应用发送通知与横幅。',
            [
              { text: '稍后', style: 'cancel' },
              { text: '去设置', onPress: () => void openNotificationSettings() },
            ],
          );
        }, 1500);
      }
    } catch {
      // 提醒失败不影响启动
    }
  }
  return { upgraded, version, permission, channel };
}

/** 通知状态快照(自检日志用): 权限 / 渠道体检 / 已排提醒数 */
export type NotifySnapshot = {
  supported: boolean;
  permission: 'granted' | 'denied' | 'unavailable';
  channels: ChannelHealth[];
  scheduled: number;
  examScheduled: number;
  dailyScheduled: number;
  /** 上下课提醒条数 */
  classScheduled: number;
  /** 下一条提醒的触发时间(本地时间) */
  nextAt: string | null;
  /** 最近 5 条待触发提醒 */
  upcoming: string[];
  /** 内存里的运行态 */
  runtime: NotifyRuntime;
};

/** 触发器 → 毫秒时间戳; 不同版本字段名不同, 都兜一下 */
function triggerMs(t: unknown): number | null {
  if (!t || typeof t !== 'object') return null;
  const o = t as Record<string, unknown>;
  if (o.date instanceof Date) return o.date.getTime();
  if (typeof o.date === 'number') return o.date;
  if (typeof o.value === 'number') return o.value;
  if (o.type === 'timeInterval' && typeof o.seconds === 'number') return Date.now() + o.seconds * 1000;
  return null;
}

function fmtAt(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export async function collectNotifySnapshot(): Promise<NotifySnapshot> {
  const Notifications = loadNotifications();
  const runtime = getNotifyRuntime();
  if (!Notifications) {
    return {
      supported: false,
      permission: 'unavailable',
      channels: [],
      scheduled: 0,
      examScheduled: 0,
      dailyScheduled: 0,
      classScheduled: 0,
      nextAt: null,
      upcoming: [],
      runtime,
    };
  }
  let permission: NotifySnapshot['permission'] = 'denied';
  try {
    permission = (await Notifications.getPermissionsAsync()).granted ? 'granted' : 'denied';
  } catch {
    permission = 'denied';
  }
  let scheduled = 0;
  let examScheduled = 0;
  let dailyScheduled = 0;
  let nextAt: string | null = null;
  let upcoming: string[] = [];
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    scheduled = all.length;
    examScheduled = all.filter((n) => n.identifier.startsWith(EXAM_PREFIX)).length;
    dailyScheduled = all.filter((n) => n.identifier.startsWith(DAILY_PREFIX)).length;
    const timed = all
      .map((n) => ({ id: n.identifier, ms: triggerMs(n.trigger) }))
      .filter((x): x is { id: string; ms: number } => x.ms !== null)
      .sort((a, b) => a.ms - b.ms);
    if (timed.length) nextAt = fmtAt(timed[0].ms);
    upcoming = timed.slice(0, 5).map((x) => `${fmtAt(x.ms)} ${x.id.split('|').pop()?.slice(0, 4) ?? ''}`.trim());
  } catch {
    // 读取失败按 0 处理
  }
  return {
    supported: true,
    permission,
    channels: await checkNotificationChannels(),
    scheduled,
    examScheduled,
    dailyScheduled,
    classScheduled: Math.max(0, scheduled - examScheduled - dailyScheduled),
    nextAt,
    upcoming,
    runtime,
  };
}

/** 开发者选项: 发一条测试通知(seconds 秒后), 返回结果供界面提示 */
export async function scheduleTestNotification(
  seconds = 1,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const Notifications = loadNotifications();
  if (!Notifications) return { ok: false, error: '当前环境不支持本地通知(Expo Go)' };
  try {
    let p = await Notifications.getPermissionsAsync();
    if (!p.granted) p = await Notifications.requestPermissionsAsync();
    if (!p.granted) return { ok: false, error: '系统未授予通知权限, 请到系统设置打开' };
    await ensureReminderChannel();
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: '测试通知',
        body: `开发者调试通知 · ${new Date().toLocaleTimeString('zh-CN')}`,
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds,
        channelId: Platform.OS === 'android' ? START_CHANNEL_ID : undefined,
      },
    });
    runtime.lastTestAt = clock();
    runtime.lastTestResult = `已排 1 条(约 ${seconds}s 后)`;
    return { ok: true, id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    runtime.lastTestAt = clock();
    runtime.lastTestResult = `失败：${msg}`;
    return { ok: false, error: msg };
  }
}

// ---------- 考试提醒: 考前 1 天 20:00 / 考试当天 07:30(设置页可开关) ----------

const EXAM_ENABLED_KEY = 'exam.remind.enabled.v1';
const EXAM_PREFIX = 'exam:';
let examEnabledCache: boolean | null = null;
const examSubs = new Set<() => void>();
/** 最近一次拿到的考试列表, 用于开关切换后立即重排 */
let lastExams: ExamInfo[] = [];

export function subscribeExamReminders(fn: () => void): () => void {
  examSubs.add(fn);
  return () => examSubs.delete(fn);
}

/** 考试提醒是否开启(默认开启) */
export async function getExamRemindersEnabled(): Promise<boolean> {
  if (examEnabledCache !== null) return examEnabledCache;
  try {
    const raw = await AsyncStorage.getItem(EXAM_ENABLED_KEY);
    examEnabledCache = raw !== '0';
  } catch {
    examEnabledCache = true;
  }
  return examEnabledCache;
}

export async function setExamRemindersEnabled(on: boolean): Promise<void> {
  examEnabledCache = on;
  await AsyncStorage.setItem(EXAM_ENABLED_KEY, on ? '1' : '0').catch(() => {});
  examSubs.forEach((f) => f());
  if (!on) {
    await cancelExamReminders();
    return;
  }
  const exams = lastExams.length ? lastExams : await getCachedExams();
  await scheduleExamReminders(exams);
}

/** 只取消考试提醒(identifier 前缀区分), 不影响上下课提醒 */
async function cancelExamReminders(): Promise<void> {
  const Notifications = loadNotifications();
  if (!Notifications) return;
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => n.identifier.startsWith(EXAM_PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch {
    // 取消失败不影响主流程
  }
}

/** 按考试列表重排提醒: 考前 1 天 20:00、考试当天 07:30, 只排未来时间 */
export async function scheduleExamReminders(exams: ExamInfo[]): Promise<void> {
  lastExams = exams ?? [];
  const Notifications = loadNotifications();
  if (!Notifications) return;
  try {
    if (!(await getExamRemindersEnabled())) {
      await cancelExamReminders();
      return;
    }
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return; // 权限由 initNotifications 负责申请
    await ensureReminderChannel();
    await cancelExamReminders();
    const now = Date.now();
    for (const e of lastExams) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.date ?? '');
      if (!m) continue;
      const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const label = e.course || e.name || '考试';
      const place = e.room ? `考场：${e.room}` : '';
      const slots: Array<[string, Date, string, string]> = [
        [
          'pre',
          new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 20, 0, 0, 0),
          `明天考试：${label}`,
          [place, '记得带好证件和文具，早点休息'].filter(Boolean).join('\n'),
        ],
        [
          'day',
          new Date(day.getFullYear(), day.getMonth(), day.getDate(), 7, 30, 0, 0),
          `今天考试：${label}`,
          [place, '出门前确认考场，加油'].filter(Boolean).join('\n'),
        ],
      ];
      for (const [key, at, title, body] of slots) {
        if (at.getTime() <= now) continue;
        await Notifications.scheduleNotificationAsync({
          identifier: `${EXAM_PREFIX}${e.date}:${key}`,
          content: { title, body, sound: 'default' },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: at,
            channelId: Platform.OS === 'android' ? EXAM_CHANNEL_ID : undefined,
          },
        });
      }
    }
  } catch {
    // 提醒是增强功能, 失败静默
  }
}

// ---------- 每日早报: 每天 07:00 一条(天气 + 第一节 + 当天考试) ----------

const DAILY_ENABLED_KEY = 'daily.report.enabled.v1';
const DAILY_PREFIX = 'daily:';
const DAILY_PERIODS = ['1-2', '3-4', '5-6', '7-8', '9-10'];
const WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
let dailyEnabledCache: boolean | null = null;
const dailySubs = new Set<() => void>();

export function subscribeDailyReport(fn: () => void): () => void {
  dailySubs.add(fn);
  return () => dailySubs.delete(fn);
}

/** 每日早报是否开启(默认开启) */
export async function getDailyReportEnabled(): Promise<boolean> {
  if (dailyEnabledCache !== null) return dailyEnabledCache;
  try {
    const raw = await AsyncStorage.getItem(DAILY_ENABLED_KEY);
    dailyEnabledCache = raw !== '0';
  } catch {
    dailyEnabledCache = true;
  }
  return dailyEnabledCache;
}

export async function setDailyReportEnabled(on: boolean): Promise<void> {
  dailyEnabledCache = on;
  await AsyncStorage.setItem(DAILY_ENABLED_KEY, on ? '1' : '0').catch(() => {});
  dailySubs.forEach((f) => f());
  if (on) await scheduleDailyReport();
  else await cancelDailyReport();
}

async function cancelDailyReport(): Promise<void> {
  const Notifications = loadNotifications();
  if (!Notifications) return;
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => n.identifier.startsWith(DAILY_PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch {
    // 取消失败不影响主流程
  }
}

function ymdOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 某天第一节课(按节次顺序找第一个有课的) */
function firstCourseOf(
  tt: Timetable,
  times: Record<string, [string, string]>,
  col: number,
): { period: string; start: string; name: string; location: string } | null {
  for (const period of DAILY_PERIODS) {
    const t = times[period];
    const row = tt.rows.find((r) => r.period === period);
    const course = row?.days[col]?.find((c) => !!c.name);
    if (!t || !course) continue;
    return { period, start: t[0], name: course.name, location: course.location };
  }
  return null;
}

/** 重排未来 7 天的早报: 每天 07:00, 内容基于本地缓存(课表/考试/当天天气) */
export async function scheduleDailyReport(): Promise<void> {
  const Notifications = loadNotifications();
  if (!Notifications) return;
  try {
    if (!(await getDailyReportEnabled())) {
      await cancelDailyReport();
      return;
    }
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    // 外置课表用户没有"班级设置", 不能因为没有 settings 就不排早报
    await ensureReminderChannel();
    await cancelDailyReport();
    await primeScheduleTimes();

    const times = getPeriodTimes();
    const cached = await loadTimetableCache();
    const now = beijingNow();
    // 外置课表: 没有内置缓存时用当前周课表, 否则早报会只剩天气/直接不排
    let external: Timetable | null = null;
    if (!cached || cached.weekKey !== weekKeyOf(now)) {
      try {
        await primeScheduleSource();
        if (getScheduleSource() === 'external') external = await loadCurrentWeekTimetable();
      } catch {
        external = null;
      }
    }
    const exams = lastExams.length ? lastExams : await getCachedExams();
    const wx = await getCachedWeather();
    const todayKey = ymdOf(now);

    for (let i = 0; i < 7; i++) {
      const day = new Date(now);
      day.setDate(now.getDate() + i);
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 7, 0, 0, 0);
      if (at.getTime() <= now.getTime()) continue; // 今天 7 点已过就跳过

      const key = ymdOf(day);
      const col = (day.getDay() + 6) % 7;
      const currentWeek = !!cached && cached.weekKey === weekKeyOf(day);
      const tt = external ?? (currentWeek && cached ? cached.tt : null);
      const first = tt ? firstCourseOf(tt, times, col) : null;
      const exam = exams.find((e) => e.date === key);

      const lines: string[] = [];
      if (wx && key === todayKey) lines.push(`${wx.city} ${wx.temp}° ${wx.desc}`);
      if (first) {
        lines.push(
          `第 ${first.period} 节 ${first.start} ${first.name}${first.location ? ` · ${first.location}` : ''}`,
        );
      } else if (tt) {
        lines.push('今天没有课，好好休息');
      }
      if (exam) {
        lines.push(`今天有考试：${exam.course || exam.name}${exam.room ? ` · ${exam.room}` : ''}`);
      }
      if (!lines.length) continue;

      await Notifications.scheduleNotificationAsync({
        identifier: `${DAILY_PREFIX}${key}`,
        content: {
          title: `今日早报 · ${day.getMonth() + 1}月${day.getDate()}日 ${WEEK_NAMES[day.getDay()]}`,
          body: lines.join('\n'),
          sound: 'default',
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: at,
          channelId: Platform.OS === 'android' ? DAILY_CHANNEL_ID : undefined,
        },
      });
    }
  } catch {
    // 早报是增强功能, 失败静默
  }
}

// ---------- 成绩更新提醒: 检测到新增成绩时通知一次 ----------

const GRADES_SEEN_KEY = 'grades.seen-count.v1';
let gradeCheckAt = 0;

export async function checkGradeUpdates(): Promise<void> {
  if (Date.now() - gradeCheckAt < 10 * 60_000) return; // 10 分钟内只查一次
  gradeCheckAt = Date.now();
  const Notifications = loadNotifications();
  if (!Notifications) return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const { stat } = await getGradesStat();
    if (!stat) return;
    const raw = await AsyncStorage.getItem(GRADES_SEEN_KEY);
    const seen = Number(raw);
    if (raw !== null && Number.isFinite(seen) && stat.count > seen) {
      const n = stat.count - seen;
      const latest = stat.terms[stat.terms.length - 1];
      await ensureReminderChannel();
      await Notifications.scheduleNotificationAsync({
        identifier: `grade:${Date.now()}`,
        content: {
          title: `新增 ${n} 门成绩`,
          body: latest ? `最新学期：${latest.term}\n点开查看成绩与绩点` : '点开查看最新成绩与绩点',
          sound: 'default',
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(Date.now() + 1000),
          channelId: Platform.OS === 'android' ? GRADE_CHANNEL_ID : undefined,
        },
      });
    }
    await AsyncStorage.setItem(GRADES_SEEN_KEY, String(stat.count));
  } catch {
    // 成绩提醒是增强功能, 失败静默
  }
}

let silentRefreshAt = 0;
let silentRefreshing = false;

/** App 从后台回到前台时静默拉一次最新课表并重排提醒(临时调课/换教室能及时生效)
 *  60 秒内多次切换只刷一次; 失败静默, 不打扰用户 */
export async function refreshTimetableAndRemind(): Promise<void> {
  if (silentRefreshing) return;
  if (Date.now() - silentRefreshAt < 60_000) return;
  silentRefreshAt = Date.now();
  silentRefreshing = true;
  try {
    const now = beijingNow();
    // 外置课表: 不联网, 直接用当前周的分周课表重排
    await primeScheduleSource();
    if (getScheduleSource() === 'external') {
      const cur = await loadCurrentWeekTimetable();
      if (cur) {
        await saveTimetableCache(cur, weekKeyOf(now));
        await scheduleClassReminders(cur);
        void refreshWidgets();
      }
      return;
    }
    const s = await loadSettings();
    if (!s) return;
    const tt = await fetchTimetable(s.xb, s.zy, s.bj, s.queryType, now);
    if (!tt.rows.length) return;
    await saveTimetableCache(tt, weekKeyOf(now));
    await scheduleClassReminders(tt);
    void refreshWidgets();
  } catch {
    // 静默刷新失败不影响后续使用
  } finally {
    silentRefreshing = false;
  }
}

/** 用课表重新排期未来 7 天的提醒: 上课前/下课前 N 分钟(设置页可调, 默认 5/1, 先清掉旧的) */
export async function scheduleClassReminders(timetable: Timetable) {
  try {
    if (!timetable?.rows?.length) return;
    lastTimetable = timetable;
    const Notifications = loadNotifications();
    if (!Notifications) return; // Expo Go Android: 通知不可用, 静默跳过

    const { start: leadStart, end: leadEnd } = await getReminderMinutes();

    const perm = await Notifications.getPermissionsAsync();
    const ok = perm.granted || (await Notifications.requestPermissionsAsync()).granted;
    if (!ok) {
      runtime.lastScheduleAt = clock();
      runtime.lastScheduleCount = 0;
      runtime.lastScheduleError = '通知权限未授予，未排任何提醒';
      return;
    }
    await ensureReminderChannel();
    await Notifications.cancelAllScheduledNotificationsAsync();

    const now = new Date();
    let count = 0;
    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const day = new Date(now);
      day.setDate(now.getDate() + dayOffset);
      // rows.days[0..6] 对应星期一~星期日
      const col = (day.getDay() + 6) % 7;
      for (const period of ['1-2', '3-4', '5-6', '7-8', '9-10']) {
        const t = getPeriodTimes()[period];
        if (!t) continue;
        const startMin = hmToMin(t[0]);
        const endMin = hmToMin(t[1]);
        const row = timetable.rows.find((r) => r.period === period);
        const entries = row?.days[col] ?? [];
        const course = entries[0];
        if (!course?.name) continue;

        // 上课前 N 分钟: 提醒下节是什么课、几点上课
        const startAt = atMinutes(day, startMin - leadStart);
        if (startMin - leadStart >= 0 && startAt.getTime() > now.getTime()) {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: `${leadStart > 0 ? `${leadStart}分钟后上课` : '上课时间到了'}：${course.name}`,
              body: [
                course.location ? `教室：${course.location}` : '',
                course.teacher ? `教师：${course.teacher}` : '',
                `${period} 节 · ${t[0]} 开始上课`,
              ]
                .filter(Boolean)
                .join('\n'),
              sound: 'default',
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: startAt,
              channelId: Platform.OS === 'android' ? START_CHANNEL_ID : undefined,
            },
          });
          count += 1;
        }

        // 下课前 N 分钟
        const endAt = atMinutes(day, endMin - leadEnd);
        if (endMin - leadEnd >= 0 && endAt.getTime() > now.getTime()) {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: `${leadEnd > 0 ? `${leadEnd}分钟后下课` : '下课时间到了'}：${course.name}`,
              body: `${period} 节 · ${t[1]} 下课`,
              sound: 'default',
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: endAt,
              channelId: Platform.OS === 'android' ? END_CHANNEL_ID : undefined,
            },
          });
          count += 1;
        }
      }
    }

    // 上面 cancelAll 会连考试提醒/早报一起清掉, 这里重新补排
    try {
      const exams = lastExams.length ? lastExams : await getCachedExams();
      if (exams.length) await scheduleExamReminders(exams);
      await scheduleDailyReport();
    } catch {
      // 补排失败不影响上下课提醒
    }
    runtime.lastScheduleAt = clock();
    runtime.lastScheduleCount = count;
    runtime.lastScheduleError = null;
  } catch (e) {
    // 通知是增强功能, 失败静默(如 Expo Go 新版不支持)
    runtime.lastScheduleAt = clock();
    runtime.lastScheduleError = e instanceof Error ? e.message : String(e);
  }
}
