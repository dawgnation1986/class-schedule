/**
 * 通知自检日志: 只记录"运行态 + 系统原始数值", 用于判断提醒为什么没生效。
 * - App 启动时最多自动跑一次(每天一次), 避免刷屏
 * - 开发者选项里可手动跑一次(force), 结果直接展示在页面上
 * - 自启动权限无法用代码检测, 日志里只留一行人工确认提示
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';

import { DIR_LOG, getAccessMode, hasClassAccess, lastAccessError, readText, writeText } from '../storage/class-folder';
import { beijingNow } from '../timetable/timetable';
import { loadTimetableCache, weekKeyOf } from '../timetable/settings';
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

/** 生成日志正文: 只写运行态与原始数值, 便于判断"到底哪一步没生效" */
async function buildReport(reason: string): Promise<string> {
  const now = new Date();
  const snap = await collectNotifySnapshot();
  const rt = snap.runtime;
  const lines: string[] = [];

  lines.push(`===== ${stamp(now)} · 触发：${reason} =====`);
  const device = `${Device.manufacturer ?? ''} ${Device.deviceName ?? Device.modelName ?? ''}`.trim();
  lines.push(
    `版本：${Constants.expoConfig?.version ?? '未知'}（${Platform.OS} ${Platform.Version}）· 机型：${device || '未知'}`,
  );
  lines.push(
    `通知权限：${
      snap.permission === 'granted' ? '已授予' : snap.permission === 'denied' ? '未授予（需在系统设置打开）' : '当前环境不支持'
    } · 前台展示 handler：${rt.handlerReady ? '已注册' : '未注册'}`,
  );

  if (snap.channels.length) {
    lines.push('渠道原始值：');
    for (const c of snap.channels) {
      const state = !c.exists ? '未创建' : c.issues.length ? `异常（${c.issues.join('、')}）` : '正常';
      lines.push(`  · ${c.name}：${state}${c.raw ? ` · ${c.raw}` : ''}`);
    }
  }

  lines.push('运行态（本次进程内存）：');
  lines.push(`  · 初始化：${rt.initedAt ?? '未初始化'}`);
  lines.push(
    `  · 最近排期：${rt.lastScheduleAt ?? '无'}${
      rt.lastScheduleCount ? ` · 上下课 ${rt.lastScheduleCount} 条` : ''
    }${rt.lastScheduleError ? ` · 失败：${rt.lastScheduleError}` : rt.lastScheduleAt ? ' · 成功' : ''}`,
  );
  lines.push(`  · 最近测试通知：${rt.lastTestAt ?? '无'}${rt.lastTestResult ? ` · ${rt.lastTestResult}` : ''}`);
  lines.push(`  · 最近收到通知：${rt.lastReceivedAt ?? '无'} · 最近点击通知：${rt.lastOpenedAt ?? '无'}`);

  lines.push(
    `系统排期：共 ${snap.scheduled} 条（上下课 ${snap.classScheduled} · 考试 ${snap.examScheduled} · 早报 ${
      snap.dailyScheduled
    }）· 下一条：${snap.nextAt ?? '无'}`,
  );
  for (const u of snap.upcoming) lines.push(`  · ${u}`);

  try {
    const cached = await loadTimetableCache();
    if (!cached) lines.push('课表缓存：无（需先打开课表页刷新一次）');
    else {
      const thisWeek = cached.weekKey === weekKeyOf(beijingNow());
      lines.push(`课表缓存：${cached.weekKey}${thisWeek ? '（本周，按它排期）' : '（旧周，不排期）'}`);
    }
  } catch {
    lines.push('课表缓存：读取失败');
  }

  const access = (await hasClassAccess()) ? await getAccessMode() : null;
  lines.push(`Class 目录：${access ? `可写（${access}）` : `不可写${lastAccessError ? `：${lastAccessError}` : ''}`}`);
  lines.push('自启动权限：系统不提供查询接口，只能人工到「设置 → 应用 → 自启动」确认');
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
