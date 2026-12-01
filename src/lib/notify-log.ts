/**
 * 通知自检日志: 不弹通知时把 权限 / 渠道 / 排期 / 课表缓存 写进 /Class/日志/。
 * - App 启动时最多自动跑一次(每天一次), 避免刷屏
 * - 开发者选项里可手动跑一次(force), 结果直接展示在页面上
 * - 自启动权限无法用代码检测, 日志里标注需要人工到系统设置确认
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';

import { DIR_LOG, getAccessMode, hasClassAccess, lastAccessError, readText, writeText } from './class-folder';
import { beijingNow } from './timetable';
import { loadTimetableCache, weekKeyOf } from './settings';
import { getPeriodTimes } from './schedule-times';
import { collectNotifySnapshot } from './notifications';

const DAY_KEY = 'notif.selfcheck.day.v1';

export type SelfCheckResult = {
  /** 是否已写入 /Class/日志 */
  ok: boolean;
  /** 日志文件虚拟路径 */
  path: string;
  /** 本次日志正文 */
  text: string;
  /** 未写入原因 */
  error?: string;
  /** 今天已自动自检过, 本次跳过 */
  skipped?: boolean;
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function stamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`;
}

function dayKey(d = new Date()): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/** 生成日志正文 */
async function buildReport(reason: string): Promise<string> {
  const now = new Date();
  const snap = await collectNotifySnapshot();
  const lines: string[] = [];

  lines.push(`===== ${stamp(now)} · 触发：${reason} =====`);
  lines.push(`版本：${Constants.expoConfig?.version ?? '未知'}（${Platform.OS} ${Platform.Version}）`);
  lines.push(
    `机型：${Device.manufacturer ?? '未知'} ${Device.deviceName ?? Device.modelName ?? ''} · ${
      Device.osVersion ?? ''
    }`.trim(),
  );
  lines.push(
    `通知权限：${
      snap.permission === 'granted' ? '已授予' : snap.permission === 'denied' ? '未授予（需在系统设置打开）' : '当前环境不支持'
    }`,
  );

  if (snap.channels.length) {
    lines.push('通知渠道：');
    for (const c of snap.channels) {
      lines.push(
        `  · ${c.name}：${c.exists ? (c.issues.length ? `异常（${c.issues.join('、')}）` : '正常') : '未创建'}`,
      );
    }
  }
  lines.push(`已排提醒：${snap.scheduled} 条（考试 ${snap.examScheduled} · 早报 ${snap.dailyScheduled}）`);

  try {
    const cached = await loadTimetableCache();
    if (!cached) lines.push('课表缓存：无（需先打开课表页刷新一次）');
    else {
      const thisWeek = cached.weekKey === weekKeyOf(beijingNow());
      lines.push(`课表缓存：${cached.weekKey}${thisWeek ? '（本周）' : '（旧周，不会按它排提醒）'}`);
    }
  } catch {
    lines.push('课表缓存：读取失败');
  }

  const times = getPeriodTimes();
  const rows = ['1-2', '3-4', '5-6', '7-8', '9-10']
    .filter((p) => times[p])
    .map((p) => `${p} ${times[p]![0]}-${times[p]![1]}`);
  lines.push(`作息时间：${rows.length ? rows.join(' / ') : '未设置'}`);

  const access = (await hasClassAccess()) ? await getAccessMode() : null;
  lines.push(`Class 目录：${access ? `可写（${access}）` : `不可写${lastAccessError ? `：${lastAccessError}` : ''}`}`);

  lines.push('自启动权限：系统未提供查询接口，需人工到「系统设置 → 应用管理 → 自启动/后台管理」确认已允许');
  lines.push('电池优化：建议在「系统设置 → 电池 → 忽略电池优化」中允许本应用');
  lines.push('');
  return lines.join('\n');
}

/**
 * 跑一次通知自检并写入 /Class/日志/通知自检-YYYYMMDD.log（追加）
 * @param reason 触发原因（显示在日志里）
 * @param force 手动触发时跳过一次/天限制
 */
export async function runNotifySelfCheck(reason: string, force = false): Promise<SelfCheckResult> {
  const today = dayKey();
  const path = `${DIR_LOG}通知自检-${today}.log`;
  if (!force) {
    try {
      if ((await AsyncStorage.getItem(DAY_KEY)) === today) {
        return { ok: false, skipped: true, path, text: '今天已自动自检过，跳过' };
      }
    } catch {
      // 读失败按未自检处理
    }
  }

  const text = await buildReport(reason);
  const prev = await readText(path);
  const ok = await writeText(path, prev ? `${prev}${text}` : text);
  if (ok) {
    await AsyncStorage.setItem(DAY_KEY, today).catch(() => {});
    return { ok: true, path, text };
  }
  return {
    ok: false,
    path,
    text,
    error: lastAccessError ?? '手机 Class 文件夹不可写（未授权或已失效）',
  };
}
