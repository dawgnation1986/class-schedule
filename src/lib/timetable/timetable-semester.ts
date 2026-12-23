/**
 * 外置课表的分周存储: 一个学期可以有多周, 每周一张独立课表
 * - 课表页 / 小组件 / 提醒 只读取「当前周」
 * - 支持「添加一周」逐周添加, 也支持按学期总周数批量生成空白周
 * - 旧的单周导入数据(timetable.imported.v1)在首次读取时自动迁移到第 1 周
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Timetable } from './timetable';

export const SEMESTER_KEY = 'timetable.semester.v1';
const LEGACY_KEY = 'timetable.imported.v1';

/** 一节课表槽位: tt 为 null 表示已占位但还没导入 */
export type SemesterWeek = { week: number; tt: Timetable | null; at: number };
export type SemesterTimetable = { weeks: SemesterWeek[]; currentWeek: number; updatedAt: number };

export function emptySemester(): SemesterTimetable {
  return { weeks: [], currentWeek: 1, updatedAt: 0 };
}

function normalize(raw: unknown): SemesterTimetable {
  const e = raw as Partial<SemesterTimetable> | null;
  const list = Array.isArray(e?.weeks) ? e.weeks : [];
  const seen = new Set<number>();
  const weeks: SemesterWeek[] = [];
  for (const w of list) {
    const n = Number(w?.week);
    if (!Number.isInteger(n) || n < 1 || seen.has(n)) continue;
    seen.add(n);
    weeks.push({
      week: n,
      tt: w?.tt?.rows?.length ? (w.tt as Timetable) : null,
      at: typeof w?.at === 'number' ? w.at : 0,
    });
  }
  weeks.sort((a, b) => a.week - b.week);
  const cur = Number(e?.currentWeek);
  return {
    weeks,
    currentWeek: seen.has(cur) ? cur : weeks[0]?.week ?? 1,
    updatedAt: typeof e?.updatedAt === 'number' ? e.updatedAt : 0,
  };
}

/** 旧版只存了一张课表: 迁移成第 1 周 */
async function migrateLegacy(): Promise<SemesterTimetable | null> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const e = JSON.parse(raw) as { tt?: Timetable; at?: number };
    if (!e?.tt?.rows?.length) return null;
    const state: SemesterTimetable = {
      weeks: [{ week: 1, tt: e.tt, at: e.at ?? Date.now() }],
      currentWeek: 1,
      updatedAt: Date.now(),
    };
    await AsyncStorage.setItem(SEMESTER_KEY, JSON.stringify(state)).catch(() => {});
    await AsyncStorage.removeItem(LEGACY_KEY).catch(() => {});
    return state;
  } catch {
    return null;
  }
}

async function persist(state: SemesterTimetable): Promise<SemesterTimetable> {
  state.updatedAt = Date.now();
  await AsyncStorage.setItem(SEMESTER_KEY, JSON.stringify(state)).catch(() => {});
  return state;
}

export async function loadSemester(): Promise<SemesterTimetable> {
  try {
    const raw = await AsyncStorage.getItem(SEMESTER_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch {
    // 读取失败按空课表处理
  }
  return (await migrateLegacy()) ?? emptySemester();
}

/** 找到当前周的课表(没有导入返回 null) */
export function currentWeekTimetable(state: SemesterTimetable): Timetable | null {
  return state.weeks.find((w) => w.week === state.currentWeek)?.tt ?? null;
}

/** 课表页 / 导出等只关心「当前周」时用这个 */
export async function loadCurrentWeekTimetable(): Promise<Timetable | null> {
  return currentWeekTimetable(await loadSemester());
}

/** 在末尾追加一个空白周(第 1 周 → 第 2 周 → …) */
export async function addWeek(): Promise<SemesterTimetable> {
  const state = await loadSemester();
  const next = state.weeks.reduce((m, w) => Math.max(m, w.week), 0) + 1;
  state.weeks.push({ week: next, tt: null, at: 0 });
  if (!state.weeks.some((w) => w.week === state.currentWeek)) state.currentWeek = next;
  return persist(state);
}

/** 按学期总周数生成第 1…total 周(已存在的周保留原课表) */
export async function generateWeeks(total: number): Promise<SemesterTimetable> {
  const n = Math.max(1, Math.min(60, Math.floor(total || 0)));
  const state = await loadSemester();
  const map = new Map(state.weeks.map((w) => [w.week, w]));
  for (let i = 1; i <= n; i++) {
    if (!map.has(i)) map.set(i, { week: i, tt: null, at: 0 });
  }
  state.weeks = [...map.values()].sort((a, b) => a.week - b.week);
  if (!state.weeks.some((w) => w.week === state.currentWeek)) state.currentWeek = 1;
  return persist(state);
}

/** 写入某一周的课表(tt 传 null 表示清空这一周) */
export async function saveWeekTimetable(week: number, tt: Timetable | null): Promise<SemesterTimetable> {
  const state = await loadSemester();
  const item = state.weeks.find((w) => w.week === week);
  if (item) {
    item.tt = tt;
    item.at = tt ? Date.now() : 0;
  } else {
    state.weeks.push({ week, tt, at: tt ? Date.now() : 0 });
    state.weeks.sort((a, b) => a.week - b.week);
  }
  if (!state.weeks.some((w) => w.week === state.currentWeek)) state.currentWeek = week;
  return persist(state);
}

/** 删除某一周(当前周被删时自动落到剩下的第一周) */
export async function removeWeek(week: number): Promise<SemesterTimetable> {
  const state = await loadSemester();
  state.weeks = state.weeks.filter((w) => w.week !== week);
  if (!state.weeks.some((w) => w.week === state.currentWeek)) {
    state.currentWeek = state.weeks[0]?.week ?? 1;
  }
  return persist(state);
}

export async function setCurrentWeek(week: number): Promise<SemesterTimetable> {
  const state = await loadSemester();
  if (state.weeks.some((w) => w.week === week)) state.currentWeek = week;
  return persist(state);
}

export async function clearSemester(): Promise<SemesterTimetable> {
  const state = emptySemester();
  state.updatedAt = Date.now();
  await AsyncStorage.removeItem(SEMESTER_KEY).catch(() => {});
  await AsyncStorage.removeItem(LEGACY_KEY).catch(() => {});
  return state;
}

/** 还没有导入课表的周次, 用于保存/退出时提示 */
export function missingWeeks(state: SemesterTimetable): number[] {
  return state.weeks.filter((w) => !w.tt).map((w) => w.week);
}

/** 已导入课程数(用于列表展示) */
export function courseCountOf(tt: Timetable | null): number {
  if (!tt) return 0;
  return tt.rows.reduce(
    (n, r) => n + r.days.reduce((m, list) => m + list.filter((c) => c.name).length, 0),
    0,
  );
}
