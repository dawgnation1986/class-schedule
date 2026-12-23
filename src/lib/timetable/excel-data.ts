/** Excel(.xlsx/.xls) 课表解析: 把每个工作表转成 CSV 文本, 复用数据文件解析规则 */
import * as XLSX from 'xlsx';

import { parseTimetableData, type ParsedCourse } from '@/lib/timetable/timetable-data';

export type WorkbookParseResult =
  | { ok: true; courses: ParsedCourse[]; sheet: string }
  | { ok: false; error: string };

/** 依次尝试每个工作表, 返回第一张能解析出课程的表 */
export function parseWorkbookBase64(b64: string): WorkbookParseResult {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(b64, { type: 'base64' });
  } catch {
    return { ok: false, error: 'Excel 解析失败，请确认文件没有加密、密码保护或损坏' };
  }
  const names = wb.SheetNames ?? [];
  if (!names.length) return { ok: false, error: '这个 Excel 里没有工作表' };

  for (const name of names) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    if (!csv.trim()) continue;
    const r = parseTimetableData(csv);
    if (r.ok && r.courses.length) return { ok: true, courses: r.courses, sheet: name };
  }

  return {
    ok: false,
    error: `Excel 里没有识别到课程（已尝试 ${names.length} 个工作表）。表格需要包含「星期 / 节次 / 课程」三列，第一行可以是表头。`,
  };
}
