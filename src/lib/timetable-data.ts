/**
 * 课表数据格式: 统一 JSON / TXT / CSV 的导出与解析
 * 导出的 JSON/TXT/CSV 都能被「导入外部课表」重新读回来, 字段规则见 buildFormatRules()
 */
import type { Timetable } from './timetable';
import { getPeriodTimes, type PeriodTimes } from './schedule-times';

/** 星期标签(0=周一 … 6=周日) */
export const WEEK_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 大节顺序(与课表行一致) */
export const PERIOD_KEYS = ['1-2', '3-4', '中午', '5-6', '7-8', '9-10'];

export type TimetableMeta = { className?: string; at?: Date };

/** 扁平化后的一门课 */
export type FlatCourse = {
  /** 0=周一 … 6=周日 */
  day: number;
  period: string;
  name: string;
  teacher: string;
  location: string;
  weeks: string;
  start: string;
  end: string;
};

/** 导入解析出的课程(day/period 允许为空, 交给用户补齐) */
export type ParsedCourse = {
  name: string;
  day: number | null;
  period: string | null;
  teacher: string;
  location: string;
  weeks: string;
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function fmtDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fmtDateOnly(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 课表 → 扁平课程列表(行 = 大节, 列 = 星期) */
export function flattenTimetable(tt: Timetable, times: PeriodTimes = getPeriodTimes()): FlatCourse[] {
  const out: FlatCourse[] = [];
  for (const row of tt.rows) {
    const span = times[row.period];
    for (let day = 0; day < 7; day++) {
      for (const c of row.days[day] ?? []) {
        if (!c.name?.trim()) continue;
        out.push({
          day,
          period: row.period,
          name: c.name.trim(),
          teacher: (c.teacher ?? '').trim(),
          location: (c.location ?? '').trim(),
          weeks: (c.weeks ?? '').trim(),
          start: span?.[0] ?? '',
          end: span?.[1] ?? '',
        });
      }
    }
  }
  return out;
}

/** 导出 JSON(带 app 标识与 courses 数组, 可再次导入) */
export function buildTimetableJson(tt: Timetable, meta: TimetableMeta = {}): string {
  const at = meta.at ?? new Date();
  const courses = flattenTimetable(tt).map((c) => ({
    name: c.name,
    day: c.day + 1,
    weekday: WEEK_LABELS[c.day],
    period: c.period,
    start: c.start,
    end: c.end,
    weeks: c.weeks,
    teacher: c.teacher,
    location: c.location,
  }));
  return JSON.stringify(
    {
      app: 'class-schedule-timetable',
      version: 1,
      exportedAt: at.toISOString(),
      className: meta.className ?? '',
      courseCount: courses.length,
      courses,
    },
    null,
    2,
  );
}

/** 导出 TXT: 标题 + 制表符分隔的课程行 */
export function buildTimetableTxt(tt: Timetable, meta: TimetableMeta = {}): string {
  const at = meta.at ?? new Date();
  const courses = flattenTimetable(tt);
  const lines = [
    `课程表${meta.className ? ` · ${meta.className}` : ''}`,
    `导出时间：${fmtDateTime(at)} · 共 ${courses.length} 门`,
    '星期\t节次\t课程\t教师\t教室\t周次',
    ...courses.map((c) =>
      [WEEK_LABELS[c.day], c.period, c.name, c.teacher, c.location, c.weeks].join('\t'),
    ),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

/** CSV 单元格转义 */
function csvCell(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 导出 CSV(带 BOM, Excel/WPS 双击即可正确显示中文) */
export function buildTimetableCsv(tt: Timetable, meta: TimetableMeta = {}): string {
  const courses = flattenTimetable(tt);
  const header = ['星期', '节次', '课程', '开始时间', '结束时间', '教师', '教室', '周次'];
  const rows = courses.map((c) =>
    [WEEK_LABELS[c.day], c.period, c.name, c.start, c.end, c.teacher, c.location, c.weeks]
      .map(csvCell)
      .join(','),
  );
  return `\ufeff${[header.join(','), ...rows].join('\r\n')}\r\n`;
}

// ---------- 导入解析 ----------

const DAY_CHAR = /^[一二三四五六日天]$/;

/** 星期 → 0..6; 支持 "周一" / "星期一" / 1-7(1=周一) / 0(视为周一) */
export function normalizeDay(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.trunc(raw);
    if (n === 0) return 0;
    if (n >= 1 && n <= 7) return n - 1;
    return null;
  }
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  const m = s.match(/(?:星期|周|礼拜)\s*([一二三四五六日天1-7])/);
  if (m) {
    const ch = m[1];
    if (DAY_CHAR.test(ch)) return WEEK_LABELS.findIndex((l) => l === `周${ch === '天' ? '日' : ch}`);
    const n = Number(ch);
    return n >= 1 && n <= 7 ? n - 1 : null;
  }
  if (DAY_CHAR.test(s)) {
    return WEEK_LABELS.findIndex((l) => l === `周${s === '天' ? '日' : s}`);
  }
  return null;
}

/** 节次 → "1-2" 等标准写法; 支持 "1-2" / "第1-2节" / "3" / "中午" */
export function normalizePeriod(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) raw = String(Math.trunc(raw));
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/\s+/g, '');
  if (!s) return null;
  if (/中午|午休/.test(s)) return '中午';
  const m = s.match(/^第?(\d{1,2})(?:[-~—－～到至](\d{1,2}))?节?$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a + 1;
  const key = `${a}-${b}`;
  return PERIOD_KEYS.includes(key) ? key : null;
}

const WEEKS_RE = /第?\s*\d{1,2}\s*[-~—－～]\s*\d{1,2}\s*(?:单|双)?\s*周|第?\s*\d{1,2}\s*(?:单|双)?\s*周/;
const ROOM_RE = /[楼室馆场房厅]|机房|实验|实训|操场|基地|[A-Za-z]?\d{1,3}[-－—]?\d{0,3}/;
const TEACHER_RE = /^[\u4e00-\u9fa5·]{2,4}$/;

/** 一行单元格 → 课程(字段顺序不固定, 按内容特征识别) */
function rowToCourse(cells: string[]): ParsedCourse | null {
  const clean = cells.map((c) => c.trim()).filter((c) => c !== '');
  if (clean.length === 0) return null;

  let day: number | null = null;
  let period: string | null = null;
  let weeks = '';
  let location = '';
  let teacher = '';
  const rest: string[] = [];

  for (const cell of clean) {
    if (day == null && /(?:星期|周|礼拜)/.test(cell) && normalizeDay(cell) != null) {
      day = normalizeDay(cell);
      continue;
    }
    if (period == null) {
      const p = normalizePeriod(cell);
      if (p) {
        period = p;
        continue;
      }
    }
    if (!weeks && WEEKS_RE.test(cell) && cell.length <= 16) {
      weeks = cell.replace(/^第/, '').replace(/\s+/g, '');
      continue;
    }
    rest.push(cell);
  }

  // 剩下里找教室和教师, 第一个当课程名
  const name = rest.shift() ?? '';
  for (const cell of rest) {
    if (!location && ROOM_RE.test(cell)) {
      location = cell;
    } else if (!teacher && TEACHER_RE.test(cell) && !ROOM_RE.test(cell)) {
      teacher = cell;
    } else if (!teacher && !location) {
      teacher = cell;
    }
  }

  if (!name || /^\d+$/.test(name)) return null;
  // 单列文本且既没有星期也没有节次, 基本不是课表行
  if (day == null && period == null && clean.length === 1) return null;
  return { name, day, period, teacher, location, weeks: weeks || '1-18周' };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',' || ch === '\t' || ch === '|') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const HEADER_ALIASES: Record<keyof ParsedCourse, RegExp> = {
  name: /课程|科目|名称|name|course/i,
  day: /星期|周几|weekday|^day$/i,
  period: /节次|节|section|period/i,
  teacher: /教师|老师|teacher/i,
  location: /教室|地点|场地|location|room/i,
  weeks: /周次|weeks?/i,
};

function coursesFromJson(text: string): ParsedCourse[] {
  const data: unknown = JSON.parse(text);
  const list: ParsedCourse[] = [];

  const pushObj = (o: Record<string, unknown>) => {
    const name = String(o.name ?? o.course ?? o.title ?? o['课程'] ?? '').trim();
    if (!name) return;
    list.push({
      name,
      day: normalizeDay(o.day ?? o.weekday ?? o['星期']),
      period: normalizePeriod(o.period ?? o.section ?? o['节次']),
      teacher: String(o.teacher ?? o['教师'] ?? '').trim(),
      location: String(o.location ?? o.room ?? o['教室'] ?? '').trim(),
      weeks: String(o.weeks ?? o['周次'] ?? '').trim() || '1-18周',
    });
  };

  const walkRows = (rows: unknown) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      const r = row as { period?: unknown; days?: unknown };
      const period = normalizePeriod(r?.period);
      if (!period || !Array.isArray(r?.days)) continue;
      r.days.forEach((dayList, dayIdx) => {
        if (!Array.isArray(dayList)) return;
        for (const c of dayList) {
          const o = c as Record<string, unknown>;
          const name = String(o?.name ?? '').trim();
          if (!name) continue;
          list.push({
            name,
            day: dayIdx < 7 ? dayIdx : null,
            period,
            teacher: String(o?.teacher ?? '').trim(),
            location: String(o?.location ?? '').trim(),
            weeks: String(o?.weeks ?? '').trim() || '1-18周',
          });
        }
      });
    }
  };

  if (Array.isArray(data)) {
    for (const item of data) if (item && typeof item === 'object') pushObj(item as Record<string, unknown>);
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.courses)) {
      for (const item of obj.courses) {
        if (item && typeof item === 'object') pushObj(item as Record<string, unknown>);
      }
    }
    walkRows(obj.rows);
  }
  return list;
}

function coursesFromDelimited(text: string): ParsedCourse[] {
  const lines = text
    .replace(/^\ufeff/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  // 表头: 前 3 行里出现「课程/节次/星期」等关键词
  let start = 0;
  let map: Partial<Record<keyof ParsedCourse, number>> | null = null;
  for (let i = 0; i < Math.min(3, lines.length); i++) {
    const cells = splitCsvLine(lines[i]);
    const found: Partial<Record<keyof ParsedCourse, number>> = {};
    cells.forEach((cell, idx) => {
      (Object.keys(HEADER_ALIASES) as (keyof ParsedCourse)[]).forEach((key) => {
        if (found[key] == null && HEADER_ALIASES[key].test(cell)) found[key] = idx;
      });
    });
    if (found.name != null && (found.day != null || found.period != null)) {
      map = found;
      start = i + 1;
      break;
    }
  }

  const out: ParsedCourse[] = [];
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    if (map) {
      const name = (cells[map.name ?? -1] ?? '').trim();
      if (!name) continue;
      out.push({
        name,
        day: normalizeDay(cells[map.day ?? -1] ?? ''),
        period: normalizePeriod(cells[map.period ?? -1] ?? ''),
        teacher: (cells[map.teacher ?? -1] ?? '').trim(),
        location: (cells[map.location ?? -1] ?? '').trim(),
        weeks: (cells[map.weeks ?? -1] ?? '').trim() || '1-18周',
      });
    } else {
      const c = rowToCourse(cells);
      if (c) out.push(c);
    }
  }
  return out;
}

export type ParseResult =
  | { ok: true; courses: ParsedCourse[] }
  | { ok: false; error: string };

/** 解析导入文本: 自动识别 JSON / CSV / TXT */
export function parseTimetableData(text: string): ParseResult {
  const raw = text.trim();
  if (!raw) return { ok: false, error: '内容为空，请先选择或粘贴课表数据' };

  if (raw.startsWith('{') || raw.startsWith('[')) {
    try {
      const courses = coursesFromJson(raw);
      if (!courses.length) return { ok: false, error: 'JSON 里没有找到课程，请检查 courses 字段' };
      return { ok: true, courses };
    } catch {
      return { ok: false, error: 'JSON 解析失败，请检查括号与逗号是否完整' };
    }
  }

  const courses = coursesFromDelimited(raw);
  if (!courses.length) {
    return {
      ok: false,
      error: '没有识别到课程。CSV/TXT 需要包含「星期、节次、课程」三列，可用逗号或 Tab 分隔',
    };
  }
  return { ok: true, courses };
}

/** 生成给 AI 用的格式提示词: 选目标格式, 可带当前课表让它按规则整理 */
export function buildAiPrompt(
  format: 'json' | 'csv' | 'txt',
  opts: { className?: string; courses?: FlatCourse[] } = {},
): string {
  const cls = (opts.className ?? '').trim();
  const lines: string[] = [
    `你是课表数据整理助手。请把课表信息整理成「学生综合管理平台」App 可直接导入的 ${
      format === 'json' ? 'JSON' : format === 'csv' ? 'CSV' : 'TXT'
    } 数据。`,
    '只输出数据本身（可以放在一个代码块里），不要解释；缺失的信息留空，不要编造。',
    cls ? `班级：${cls}` : '',
    '',
    '格式要求：',
  ];
  if (format === 'json') {
    lines.push(
      '{',
      '  "app": "class-schedule-timetable",',
      '  "version": 1,',
      '  "courses": [',
      '    { "name": "高等数学", "day": 1, "period": "1-2",',
      '      "teacher": "张三", "location": "1-201", "weeks": "1-18周" }',
      '  ]',
      '}',
      '- name 必填；day 用数字 1-7（1=周一，7=周日）',
      '- period 只能填 1-2 / 3-4 / 中午 / 5-6 / 7-8 / 9-10',
      '- 同一天同一节有多门课时，写成多条记录',
      '- teacher / location / weeks 不知道就留空字符串 ""',
    );
  } else if (format === 'csv') {
    lines.push(
      '星期,节次,课程,教师,教室,周次',
      '周一,1-2,高等数学,张三,1-201,1-18周',
      '- 第一行必须是表头，列顺序固定；星期用 周一…周日',
      '- 节次只能填 1-2 / 3-4 / 中午 / 5-6 / 7-8 / 9-10',
      '- 每门课一行；单元格内容里如果有逗号，用英文双引号包起来',
    );
  } else {
    lines.push(
      '周一\t1-2\t高等数学\t张三\t1-201\t1-18周',
      '- 每行一门课，用 Tab 分隔，顺序固定：星期、节次、课程、教师、教室、周次',
      '- 节次只能填 1-2 / 3-4 / 中午 / 5-6 / 7-8 / 9-10',
      '- 没有的信息留空，但 Tab 分隔符要保留',
    );
  }
  lines.push('');
  if (opts.courses?.length) {
    lines.push('以下是当前课表，请按上面的格式转换（不要改动课程信息）：');
    for (const c of opts.courses) {
      lines.push(
        `${WEEK_LABELS[c.day]} ${c.period} ${c.name}${c.teacher ? ` ${c.teacher}` : ''}${
          c.location ? ` ${c.location}` : ''
        }${c.weeks ? ` ${c.weeks}` : ''}`,
      );
    }
  } else {
    lines.push(
      '课表内容（请替换成实际课程，每行：星期 节次 课程 教师 教室 周次，没有的留空）：',
      '周一 1-2 高等数学 张三 1-201 1-18周',
      '周二 3-4 ',
      '（继续补充其他课程）',
    );
  }
  lines.push('', '整理完成后，用户会把结果粘贴到 App 的「导入外部课表」页面导入。');
  return lines.join('\n');
}

/** 数据格式规则(导入页展示) */
export function buildFormatRules(): { title: string; lines: string[] }[] {
  return [
    {
      title: 'JSON（推荐，导出同款）',
      lines: [
        '{ "app": "class-schedule-timetable", "version": 1,',
        '  "courses": [',
        '    { "name": "高等数学", "day": 1, "period": "1-2",',
        '      "teacher": "张三", "location": "1-201", "weeks": "1-18周" }',
        '  ] }',
        'day：1=周一 … 7=周日；period：1-2 / 3-4 / 5-6 / 7-8 / 9-10 / 中午',
      ],
    },
    {
      title: 'CSV / Excel',
      lines: [
        '第一行可以是表头，列名任意顺序：',
        '星期,节次,课程,教师,教室,周次',
        '周一,1-2,高等数学,张三,1-201,1-18周',
        '也支持「开始时间/结束时间」两列，导入时会忽略',
        'Excel 文件请先「另存为 CSV」再导入',
      ],
    },
    {
      title: 'TXT',
      lines: [
        '每行一门课，用 Tab 或逗号分隔，顺序同上：',
        '周一\t1-2\t高等数学\t张三\t1-201\t1-18周',
        '缺少星期或节次的行会先保留，导入前可在页面里手动补全',
      ],
    },
    {
      title: '图片',
      lines: [
        '直接选课表截图，自动识别课程、星期和节次；',
        '识别不出的格子会留空，可在结果里手动修改。',
      ],
    },
  ];
}
