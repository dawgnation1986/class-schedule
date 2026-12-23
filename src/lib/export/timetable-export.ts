/**
 * 课表导出: JSON / TXT / CSV / Excel(xlsx) / 图片由页面截图 / PPT(pptx) / 系统日历(ics)
 * 文件先写到缓存目录, 再交给系统分享面板(微信/QQ/文件管理器都能收)
 */
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { buildTimetableIcs } from './calendar-export';
import { buildPptxBase64, buildXlsxBase64 } from './office-export';
import {
  buildTimetableCsv,
  buildTimetableJson,
  buildTimetableTxt,
  flattenTimetable,
  fmtDateOnly,
  WEEK_LABELS,
  type TimetableMeta,
} from '../timetable/timetable-data';
import type { Timetable } from '../timetable/timetable';

export type ExportFormat = 'json' | 'txt' | 'csv' | 'xlsx' | 'ppt' | 'ics';

export type ExportResult =
  | { ok: true; fileName: string; count: number }
  | { ok: false; error: string };

export const EXPORT_FORMATS: {
  key: ExportFormat;
  label: string;
  ext: string;
  icon: string;
  desc: string;
}[] = [
  { key: 'json', label: 'JSON', ext: 'json', icon: 'code-slash-outline', desc: '完整数据，可再导入' },
  { key: 'txt', label: 'TXT', ext: 'txt', icon: 'document-text-outline', desc: '纯文本，直接看' },
  { key: 'xlsx', label: 'Excel', ext: 'xlsx', icon: 'grid-outline', desc: '表格软件打开' },
  { key: 'csv', label: 'CSV', ext: 'csv', icon: 'list-outline', desc: '通用表格格式' },
  { key: 'ppt', label: 'PPT', ext: 'pptx', icon: 'easel-outline', desc: '一页周课表演示' },
  { key: 'ics', label: '日历', ext: 'ics', icon: 'calendar-outline', desc: '导入系统日历' },
];

const MIME: Record<ExportFormat, string> = {
  json: 'application/json',
  txt: 'text/plain',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ics: 'text/calendar',
};

const UTI: Record<ExportFormat, string> = {
  json: 'public.json',
  txt: 'public.plain-text',
  csv: 'public.comma-separated-values-text',
  xlsx: 'org.openxmlformats.spreadsheetml.sheet',
  ppt: 'org.openxmlformats.presentationml.presentation',
  ics: 'com.apple.ical.ics',
};

function safe(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 24);
}

/** 导出文件名(不含扩展名): 课表-应用25301-2026-12-01 */
export function exportFileBase(meta: TimetableMeta = {}): string {
  const cls = safe(meta.className ?? '');
  return `课表${cls ? `-${cls}` : ''}-${fmtDateOnly(meta.at ?? new Date())}`;
}

/** PPT 表格: 第一行表头, 其余为节次 × 星期 */
export function buildPptTable(tt: Timetable): string[][] {
  const rows: string[][] = [['节次', ...WEEK_LABELS]];
  for (const row of tt.rows) {
    const cells = [row.period];
    for (let day = 0; day < 7; day++) {
      const list = (row.days[day] ?? []).filter((c) => c.name?.trim());
      cells.push(
        list
          .map((c) => {
            const meta = [c.location ? `@${c.location}` : '', c.teacher ?? ''].filter(Boolean).join(' ');
            return meta ? `${c.name}\n${meta}` : c.name;
          })
          .join('\n'),
      );
    }
    rows.push(cells);
  }
  return rows;
}

/** Excel 表格: 课程清单(一行一门课) */
export function buildExcelRows(tt: Timetable): string[][] {
  const header = ['星期', '节次', '课程', '开始时间', '结束时间', '教师', '教室', '周次'];
  const body = flattenTimetable(tt).map((c) => [
    WEEK_LABELS[c.day],
    c.period,
    c.name,
    c.start,
    c.end,
    c.teacher,
    c.location,
    c.weeks,
  ]);
  return [header, ...body];
}

/**
 * 导出课表为指定格式并调起系统分享
 * @param forcePpt 空课表时也允许导出(用于提示), 默认不允许
 */
export async function exportTimetableAs(
  tt: Timetable,
  format: ExportFormat,
  meta: TimetableMeta = {},
): Promise<ExportResult> {
  if (Platform.OS === 'web') return { ok: false, error: '请在手机 App 内导出' };

  const count = flattenTimetable(tt).length;
  if (count === 0) return { ok: false, error: '当前课表没有可导出的课程' };

  const at = meta.at ?? new Date();
  const base = exportFileBase({ ...meta, at });
  const fileName = `${base}.${EXPORT_FORMATS.find((f) => f.key === format)?.ext ?? format}`;

  try {
    const uri = `${FileSystem.cacheDirectory}${fileName}`;
    let shareUri = uri;

    if (format === 'xlsx') {
      await FileSystem.writeAsStringAsync(uri, buildXlsxBase64(buildExcelRows(tt), '课表'), {
        encoding: FileSystem.EncodingType.Base64,
      });
    } else if (format === 'ppt') {
      const subtitle = `${fmtDateOnly(at)}${meta.className ? ` · ${meta.className}` : ''} · 共 ${count} 门`;
      await FileSystem.writeAsStringAsync(
        uri,
        buildPptxBase64({
          title: `${meta.className ? `${meta.className} · ` : ''}周课表`,
          subtitle,
          table: buildPptTable(tt),
          footer: '来自班级课表',
        }),
        { encoding: FileSystem.EncodingType.Base64 },
      );
    } else {
      let text = '';
      if (format === 'json') text = buildTimetableJson(tt, { ...meta, at });
      else if (format === 'txt') text = buildTimetableTxt(tt, { ...meta, at });
      else if (format === 'csv') text = buildTimetableCsv(tt, { ...meta, at });
      else text = buildTimetableIcs(tt);
      await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 });
      if (format === 'csv') {
        // Android 分享 CSV 时部分应用按扩展名判断类型, 保留原文件名即可
        shareUri = uri;
      }
    }

    if (!(await Sharing.isAvailableAsync())) return { ok: false, error: '当前设备不支持分享' };
    await Sharing.shareAsync(shareUri, {
      mimeType: MIME[format],
      UTI: UTI[format],
      dialogTitle: '导出课表',
    });
    return { ok: true, fileName, count };
  } catch {
    return { ok: false, error: '导出失败，请重试' };
  }
}
