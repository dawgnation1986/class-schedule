﻿import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import type { WebViewNavigation } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { GlassSurface, GLASS_LINE } from '@/components/glass/glass-surface';
import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useInjectMode } from '@/hooks/use-inject-mode';
import { fetchPortalHtml, getPortalCookie, PORTAL_SITE } from '@/lib/portal/portal';

/** 页面是否是登录页(会话失效) */
const isLoginPage = (h: string) => /loginp\.aspx|txtAuthCode/i.test(h);

/** 注入到原站页面的 CSS: 统一视觉规范 (白底 + 蓝主色的 App 风格设计语言)
 *  规范: ①原站深蓝横幅带一律中性化, 页面标题居中加粗
 *        ②链接默认正文色无下划线, 交互链接(表格操作/分页/菜单)统一蓝色
 *        ③输入/下拉/按钮/文件选择统一圆角规格(下拉带箭头指示); 表单由 JS 重排为
 *          "label 在上 + 控件全宽在下"的竖排字段, 按钮归组等宽排列, 不再挤压截断
 *        ④数据表格一律卡片化+斑马纹+横向滚动, 列数多的表格 JS 设最小列宽防止挤成单字
 *        ⑤分页链接归组为居中胶囊 chips; 长提示文本做成信息卡片(JS 分级) */
const SKIN_CSS = `
* { box-sizing: border-box; -webkit-tap-highlight-color: rgba(37,99,235,.10); }
html { -webkit-text-size-adjust: 100%; }
body {
  background: #f4f6fa; margin: 0; padding: 0 0 48px; color: #1e293b;
  font-family: -apple-system, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
  font-size: 15px; line-height: 1.6;
}
.container { max-width: 760px !important; margin: 0 auto; padding: 0 16px !important; width: 100%; }
img { max-width: 100% !important; height: auto; }

/* --- 原站深蓝横幅带: 中性化(由 JS 按亮度兜底处理任意颜色) --- */
div[style*="0163ac"], div[style*="084EA4"], div[style*="084ea4"] { background: transparent !important; padding: 0 !important; margin: 0 !important; height: auto !important; }
div[style*="0163ac"] img, div[style*="084EA4"] img { display: none !important; }
hr { display: none !important; }

/* --- 页面标题 --- */
p.text-center { font-size: 17px; font-weight: 700; color: #0f172a; text-align: center; margin: 18px 0 14px; letter-spacing: .5px; }

/* --- 链接规范: 默认正文色, 交互链接蓝色 --- */
a, u { color: #1e293b; text-decoration: none !important; }
table a, .dropdown-menu a, a[id*="Link"], a[href*="__doPostBack"] { color: #2563eb; font-weight: 500; }
a[style*="Red"], a[style*="red"] { color: #dc2626 !important; }

/* --- 表单: JS 重排后的竖排字段 + 原站旧结构(.input-group)兜底 --- */
.skin-form { margin: 2px 0 6px; }
.form-field { margin: 0 0 14px; }
.form-field .form-label { display: block; font-size: 13px; color: #64748b; font-weight: 600; margin: 0 0 6px; line-height: 1.5; }
.form-field select, .form-field input[type="text"], .form-field input[type="password"],
.form-field input[type="tel"], .form-field input[type="number"], .form-field input[type="date"], .form-field textarea {
  width: 100% !important; max-width: 100% !important;
}
label.control-label { display: block; font-size: 13px; color: #64748b; margin: 0 0 6px; font-weight: 600; line-height: 1.5; }
.input-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 0 !important; margin-bottom: 12px; }
.input-group-addon { background: transparent !important; border: none !important; color: #475569 !important; font-size: 13px !important; padding-left: 0 !important; white-space: nowrap; flex-shrink: 0; }

/* --- 控件: 统一圆角/高度, 下拉带箭头指示 --- */
select, textarea, input[type="text"], input[type="password"], input[type="tel"], input[type="number"], input[type="date"], input[type="email"] {
  height: auto !important; min-height: 44px; line-height: 1.4 !important;
  border: 1px solid #d9e1ec !important; border-radius: 12px !important;
  background: #fff !important; color: #1e293b !important; font-size: 15px !important;
  padding: 10px 12px !important; box-shadow: 0 1px 2px rgba(15,23,42,.05) !important;
  appearance: none; -webkit-appearance: none; vertical-align: middle; max-width: 100%;
  font-family: inherit;
}
select {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") !important;
  background-repeat: no-repeat !important; background-position: right 12px center !important;
  background-size: 14px !important; padding-right: 34px !important;
}
select[style*="width"] { width: auto !important; max-width: 100%; min-width: 96px; }
select[multiple] { padding: 6px !important; background-image: none !important; }
select.form-control, input.form-control, textarea.form-control { width: 100%; min-height: 46px; padding: 11px 12px !important; }
select[disabled], input[disabled], input[readonly], textarea[disabled], textarea[readonly] { background: #f1f5f9 !important; color: #94a3b8 !important; }
select:focus, input:focus, textarea:focus { border-color: #2563eb !important; outline: none; box-shadow: 0 0 0 3px rgba(37,99,235,.14) !important; }

/* --- 文件选择: JS 重构为"蓝色按钮 + 文件名"样式, 真实 input 透明覆盖(点击行为不变);
        未执行 JS 的场景(仅注入 CSS 的 web iframe)回退为醒目虚线框 --- */
input[type="file"] {
  display: block !important; width: 100% !important; min-height: 48px; box-sizing: border-box;
  border: 1.5px dashed #b9cdf5 !important; border-radius: 12px !important;
  background: #f6f9ff !important; padding: 12px 14px !important;
  font-size: 13px !important; color: #475569 !important; margin: 8px 0;
}
.file-box {
  position: relative; display: flex; align-items: center; gap: 10px;
  border: 1.5px dashed #b9cdf5; border-radius: 12px; background: #f6f9ff;
  padding: 10px 12px; margin: 8px 0; overflow: hidden;
}
.file-btn {
  display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 9px;
  background: linear-gradient(135deg, #3b82f6, #2563eb); color: #fff;
  font-size: 13px; font-weight: 600; white-space: nowrap;
  box-shadow: 0 2px 6px rgba(37,99,235,.25);
}
.file-name { font-size: 13px; color: #64748b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
input[type="file"].file-native {
  position: absolute; top: 0; left: 0; width: 100% !important; height: 100%;
  min-height: 0 !important; opacity: 0; margin: 0 !important; padding: 0 !important;
  border: none !important; background: transparent !important; cursor: pointer; z-index: 2;
}

/* --- 按钮组: JS 归组为 .btn-row, 等宽排列不截断 --- */
.btn-row { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0 6px; }
.btn-row input[type="submit"], .btn-row input[type="button"], .btn-row button { flex: 1 1 auto; }
input[type="submit"], input[type="button"], input.button, button, .btn {
  height: auto !important; min-height: 44px; line-height: 1.4 !important;
  border: none !important; border-radius: 12px !important; font-size: 15px !important;
  padding: 11px 22px !important; min-width: 104px; cursor: pointer; vertical-align: middle;
  white-space: nowrap; font-family: inherit;
}
input[type="submit"], .btn-primary {
  background: linear-gradient(135deg, #3b82f6, #2563eb) !important; color: #fff !important;
  box-shadow: 0 4px 10px rgba(37,99,235,.28);
}
input[type="button"], .btn-default { background: #fff !important; color: #334155 !important; border: 1px solid #d9e1ec !important; box-shadow: 0 1px 2px rgba(15,23,42,.05); }
.dropdown-menu { border-radius: 14px !important; box-shadow: 0 10px 30px rgba(15,23,42,.14) !important; border: 1px solid #e6ecf5 !important; }
.dropdown-menu > li > a { padding: 11px 16px !important; font-size: 14px; color: #1e293b !important; }

/* --- 数据表格: 卡片化 + 斑马纹 + 横向滚动(多列表格 JS 设最小列宽, 防止挤成单字竖排) --- */
.tbl-wrap {
  overflow-x: auto; -webkit-overflow-scrolling: touch;
  background: #fff; border-radius: 16px; border: 1px solid #e8edf4;
  box-shadow: 0 2px 6px rgba(15,23,42,.05); margin: 12px 0;
}
.tbl-wrap table { width: 100% !important; }
table {
  border-collapse: separate !important; border-spacing: 0 !important;
  border: none !important; background: transparent !important; box-shadow: none !important; margin: 0 !important;
}
table td, table th {
  border: none !important; border-bottom: 1px solid #eef2f7 !important;
  padding: 11px 14px !important; font-size: 13.5px; line-height: 1.55; color: #1e293b;
  background: transparent !important; vertical-align: middle; text-align: left;
  word-break: normal; overflow-wrap: break-word;
}
table th { white-space: nowrap; font-weight: 600; }
table tr:first-child td, table tr:first-child th { background: #f7f9fc !important; font-weight: 700 !important; color: #475569 !important; font-size: 12px; white-space: nowrap; }
table tr:nth-child(even) td { background: #fafbfd !important; }
table tr:last-child td { border-bottom: none !important; }
table td:first-child, table th:first-child { color: #64748b; }

/* --- 布局表格(纯排版/嵌套/无表头): 彻底去掉表格外观 ---
       原站用 <table> 排版, 层层嵌套; 若照样套表头底色+边框, 就会叠出一堆重复的条框 */
table[data-skinkind="layout"], table[data-skinkind="layout"] tbody { background: transparent !important; border: none !important; box-shadow: none !important; }
table[data-skinkind="layout"] tr { background: transparent !important; }
table[data-skinkind="layout"] td, table[data-skinkind="layout"] th {
  background: transparent !important; border: none !important; padding: 3px 4px !important;
  font-size: inherit !important; font-weight: inherit !important; color: inherit !important;
  white-space: normal !important; text-align: left;
}
table[data-skinkind="layout"] tr:first-child td, table[data-skinkind="layout"] tr:first-child th {
  background: transparent !important; font-size: inherit !important; font-weight: inherit !important; color: inherit !important;
}
table[data-skinkind="layout"] tr:nth-child(even) td { background: transparent !important; }
table[data-skinkind="layout"] tr:last-child td { border-bottom: none !important; }

/* --- 空表格占位行(JS 在仅剩表头时插入"暂无数据") --- */
table tr td.empty-cell {
  text-align: center !important; color: #94a3b8 !important;
  padding: 28px 0 !important; background: #fff !important; font-size: 13px !important;
}

/* --- 分页链接: 归组为居中胶囊 chips --- */
.pager { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 14px 0 4px; }
.pager a, a[id*="LinkBut"] {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 36px; padding: 7px 14px; border-radius: 999px;
  background: #fff; border: 1px solid #d9e1ec; color: #334155 !important; font-size: 13px; font-weight: 500;
}
span[style*="font-weight:bold"], span[style*="font-weight:bold;"] { color: #2563eb !important; }
.record-note { text-align: center; font-size: 12.5px; color: #94a3b8; margin: 10px 0; }

/* --- 红色文本分级: 必填星号等短文本保持内联红色; 长提示(JS 加类)做成素净信息条 --- */
span[style*="Red"], span[style*="red"], font[color="red"], font[color="Red"] { color: #dc2626; }
.msg-card {
  display: block; background: #f8fafc; border: 1px solid #e2e8f0; border-left: 3px solid #94a3b8;
  border-radius: 10px; padding: 10px 14px; font-size: 13px; line-height: 1.75;
  color: #475569 !important; margin: 12px 0;
}

/* --- 单选/多选: 统一主题色 --- */
input[type="radio"], input[type="checkbox"] { accent-color: #2563eb; width: 16px; height: 16px; margin: 0 4px 0 0; vertical-align: middle; }
.choice-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin: 4px 0 14px; font-size: 14px; color: #334155; }
.choice-row span { white-space: nowrap; }

/* --- 表格内的小按钮(缴费/操作列等): 紧凑规格 --- */
table td input[type="submit"], table td input[type="button"], table td button {
  min-width: 0; min-height: 32px; padding: 6px 14px !important; font-size: 13px !important; border-radius: 9px !important;
}

/* --- 顶部信息条(班级/学号/姓名/性别 JS 拆分成 chips) --- */
.info-chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.info-chip {
  background: #fff; border: 1px solid #e4eaf3; border-radius: 12px; padding: 7px 12px;
  font-size: 13px; color: #64748b; box-shadow: 0 1px 2px rgba(15,23,42,.04);
}
.info-chip b { color: #0f172a; font-weight: 700; margin-left: 4px; }

/* --- 专业排名卡片 --- */
.rank-cards { display: flex; gap: 10px; margin: 12px 0; }
.rank-card {
  flex: 1; background: linear-gradient(165deg, #ffffff, #eef4ff); border: 1px solid #dbe7fb;
  border-radius: 16px; padding: 16px 6px; text-align: center; box-shadow: 0 2px 8px rgba(37,99,235,.08);
}
.rc-label { font-size: 12px; color: #64748b; margin-bottom: 6px; }
.rc-value { font-size: 24px; font-weight: 800; color: #1d4ed8; }
.rc-value small { font-size: 12px; font-weight: 600; color: #475569; margin-left: 1px; }
.rc-sub { font-size: 12px; color: #64748b; margin-top: 2px; }

/* --- 隐藏原站悬浮挂件 --- */
[style*="position:fixed"], [style*="position: fixed"] { display: none !important; }
a { -webkit-touch-callout: none; }

/* ================= 结构增强 =================
   页面标题统一 / 表单卡片 / 查询工具栏 / 空状态引导 / 表格内部滚动 + 吸顶表头 / 状态胶囊 */

/* 页面标题: 深蓝标题条由 JS 中性化后标记为 .page-head, p.text-center 同为大标题 */
p.text-center, .page-head {
  margin: 6px 0 16px !important; padding: 16px 0 12px !important;
  border-bottom: 1px solid #e9eff7; text-align: left;
  font-size: 21px !important; font-weight: 800 !important; line-height: 1.35 !important;
  letter-spacing: -.2px; color: #0f172a !important; background: transparent !important;
}
p.text-center { display: block; }
.page-head { display: flex; align-items: center; }
.page-head::before, p.text-center::before {
  content: ''; display: inline-block; flex: none; vertical-align: -3px;
  width: 4px; height: 18px; border-radius: 2px; margin-right: 10px;
  background: linear-gradient(180deg, #60a5fa, #2563eb);
}
.page-head, .page-head * { color: #0f172a !important; }

/* 表单卡片 */
.skin-form {
  background: #fff; border: 1px solid #e7edf5; border-radius: 16px;
  box-shadow: 0 2px 10px rgba(15,23,42,.05);
  padding: 16px 14px 4px; margin: 12px 0 18px;
}
.form-field { margin: 0 0 16px; }
.form-field .form-label { font-size: 13px; color: #475569; font-weight: 600; margin: 0 0 7px; }
.field-inline { display: flex; align-items: center; gap: 8px; min-width: 0; }
.field-inline select, .field-inline input, .field-inline textarea { flex: 1 1 0; min-width: 0; width: auto !important; }
/* 单控件字段: 控件吃满整行/整列, 宽度只由布局决定(日期这类多控件字段除外) */
.form-field:not([data-multi]) .field-inline { display: block; }
.form-field:not([data-multi]) .field-inline select,
.form-field:not([data-multi]) .field-inline input,
.form-field:not([data-multi]) .field-inline textarea { width: 100% !important; display: block; }
.field-inline .unit { flex: none; font-size: 13px; color: #64748b; }
.form-field textarea { width: 100% !important; min-height: 112px; }
.skin-form .btn-row { margin: 4px 0 12px; padding-top: 14px; border-top: 1px solid #eef2f7; }

/* 查询型表单 → 工具栏: 两列网格, 按钮独占一行 */
.skin-form.filter-bar {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px; padding: 14px;
}
.filter-bar .filter-head {
  grid-column: 1 / -1; display: flex; align-items: center; gap: 8px;
  margin: 0; font-size: 13px; font-weight: 700; color: #334155;
}
.filter-bar .filter-head::before { content: ''; width: 3px; height: 14px; border-radius: 2px; background: #2563eb; }
.filter-bar .form-field { margin: 0; min-width: 0; }
.filter-bar .form-field[data-multi] { grid-column: 1 / -1; }
.filter-bar .form-label { font-size: 12px; color: #64748b; margin-bottom: 5px; }
.filter-bar .btn-row { grid-column: 1 / -1; margin: 2px 0 0; padding-top: 12px; border-top: 1px solid #eef2f7; }
@media (max-width: 359px) { .skin-form.filter-bar { grid-template-columns: 1fr; } }

/* 按钮层级: 主操作蓝 / 次操作白 / 返回类灰 / 危险红 */
input.btn-primary { background: linear-gradient(135deg, #3b82f6, #2563eb) !important; color: #fff !important; border: none !important; box-shadow: 0 4px 12px rgba(37,99,235,.24) !important; }
input.btn-default { background: #fff !important; color: #334155 !important; border: 1px solid #d9e1ec !important; box-shadow: 0 1px 2px rgba(15,23,42,.04) !important; }
input.btn-ghost { background: transparent !important; color: #64748b !important; border: 1px solid #dfe6ef !important; box-shadow: none !important; }
input.btn-danger { background: #fff !important; color: #dc2626 !important; border: 1px solid #fecaca !important; box-shadow: none !important; }

/* 查询页空状态 */
.empty-hero {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 6px; padding: 44px 20px; margin: 16px 0; text-align: center;
  background: #fff; border: 1px dashed #dbe4ef; border-radius: 16px;
}
.empty-hero .eh-icon {
  width: 46px; height: 46px; border-radius: 15px; background: #f1f5f9;
  display: flex; align-items: center; justify-content: center; color: #94a3b8; margin-bottom: 2px;
}
.empty-hero .eh-title { font-size: 14px; font-weight: 600; color: #64748b; }
.empty-hero .eh-sub { font-size: 12.5px; color: #94a3b8; }

/* 区块标题(申请记录等) */
.section-head { display: flex; align-items: center; gap: 8px; margin: 24px 0 2px; font-size: 14px; font-weight: 700; color: #334155; }
.section-head::before { content: ''; width: 3px; height: 14px; border-radius: 2px; background: #94a3b8; }

/* 表格: 内部滚动 + 吸顶表头 + 数字右对齐 + 状态胶囊 */
.tbl-wrap { overflow: auto; }
.tbl-wrap.tbl-scroll { max-height: 70vh; }
.tbl-wrap.tbl-scroll tr:first-child td, .tbl-wrap.tbl-scroll tr:first-child th {
  position: sticky; top: 0; z-index: 3; background: #f7f9fc !important;
  box-shadow: inset 0 -1px 0 #e9eff7;
}
.tbl-wrap::-webkit-scrollbar { width: 6px; height: 6px; }
.tbl-wrap::-webkit-scrollbar-thumb { background: rgba(100,116,139,.30); border-radius: 999px; }
.tbl-wrap::-webkit-scrollbar-track { background: transparent; }
table td.num { text-align: right; font-variant-numeric: tabular-nums; }
table td.cell-status { text-align: center; }
.status-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 48px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; line-height: 1.5; background: #f1f5f9; color: #475569; }
.status-ok { background: #ecfdf5; color: #047857; }
.status-info { background: #eff6ff; color: #1d4ed8; }
.status-warn { background: #fffbeb; color: #b45309; }
.status-bad { background: #fef2f2; color: #b91c1c; }

/* 问卷/考试题: 题干 + 选项各成一张卡, 表格外壳完全去掉 */
.tbl-wrap.is-plain { background: transparent !important; border: none !important; box-shadow: none !important; overflow: visible !important; }
table[data-skinplain] { display: block; border: none !important; background: transparent !important; }
table[data-skinplain] tbody, table[data-skinplain] tr, table[data-skinplain] td { display: block !important; }
table[data-skinplain] td { border: none !important; padding: 0 !important; background: transparent !important; }
table[data-skinplain] .skin-form { margin: 8px 0 4px; }
.q-title { font-size: 14.5px; font-weight: 600; color: #334155; line-height: 1.7; margin: 14px 2px 2px; }

/* 记录卡片(手机端): 多列表格 → 一条记录一张卡, 彻底告别横向滚动 */
@media (max-width: 600px) {
  .tbl-wrap.tbl-cards-wrap {
    background: transparent !important; border: none !important;
    box-shadow: none !important; overflow: visible !important; border-radius: 0 !important;
  }
  table.tbl-cards { display: block; width: 100% !important; min-width: 0 !important; }
  table.tbl-cards tbody { display: block; }
  table.tbl-cards tr {
    display: block; margin: 0 0 10px; padding: 4px 14px 6px;
    background: #fff !important; border: 1px solid #e8edf4; border-radius: 16px;
    box-shadow: 0 1px 3px rgba(15,23,42,.045);
  }
  table.tbl-cards tr:first-child { display: none !important; }
  table.tbl-cards td {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 14px;
    padding: 8px 0 !important; border: none !important;
    border-bottom: 1px dashed #eef2f7 !important; background: transparent !important;
    font-size: 13.5px !important; line-height: 1.55; text-align: right; white-space: normal !important;
  }
  table.tbl-cards td:last-child { border-bottom: none !important; }
  table.tbl-cards td::before {
    content: attr(data-label); flex: 0 0 auto; max-width: 44%;
    color: #94a3b8; font-size: 12.5px; font-weight: 600; line-height: 1.55; text-align: left;
  }
  table.tbl-cards td[data-label=""]::before { display: none; }
  table.tbl-cards td.cell-status, table.tbl-cards td.num { text-align: right; }
  table.tbl-cards td.empty-cell { justify-content: center; border-bottom: none !important; }
  table.tbl-cards td.empty-cell::before { display: none; }
}
`;

/** 液态玻璃皮肤(重做版): 中性冷灰底 + 克制的磨砂玻璃
 *  - 底色只有一层极淡的冷色渐变, 不再铺彩色光斑、不再流动
 *  - 面板/表格/表单统一为"薄玻璃": 高白度半透明白 + 中等模糊 + 1px 白色高光描边 + 柔和低阴影
 *  - 输入框 12px 圆角、按钮 12px 圆角, 只保留主按钮的蓝色焦点, 其余都是玻璃白
 *  - 深色文字保证对比度, 玻璃只做质感不做装饰 */
const GLASS_SKIN_CSS = `
html { background: #eef2f8; }
body {
  background-color: #eef2f8;
  background-image:
    radial-gradient(90% 60% at 12% 0%, rgba(186,206,240,.50), rgba(186,206,240,0) 62%),
    radial-gradient(80% 55% at 100% 4%, rgba(224,214,242,.38), rgba(224,214,242,0) 58%),
    radial-gradient(120% 70% at 50% 108%, rgba(190,224,232,.32), rgba(190,224,232,0) 60%);
  background-attachment: fixed;
  color: #16233a;
}

/* --- 薄玻璃面板: 表格 / 提示卡 / 文件盒 / 排名卡 / 表单 / 空状态 --- */
.tbl-wrap, .msg-card, .file-box, .dropdown-menu, .rank-card, .skin-form, .empty-hero {
  background: linear-gradient(180deg, rgba(255,255,255,.74), rgba(255,255,255,.56)) !important;
  -webkit-backdrop-filter: blur(20px) saturate(150%);
  backdrop-filter: blur(20px) saturate(150%);
  border: 1px solid rgba(255,255,255,.85) !important;
  border-radius: 18px !important;
  box-shadow: 0 1px 1px rgba(15,23,42,.03), 0 14px 34px -16px rgba(30,58,110,.20), inset 0 1px 0 rgba(255,255,255,.92) !important;
}
.skin-form { padding: 16px 14px 4px !important; margin: 12px 0 18px !important; }
.skin-form.filter-bar { padding: 14px !important; }
.msg-card { border-left: 3px solid rgba(148,163,184,.65) !important; }
.empty-hero { border-style: solid !important; }
table { background: transparent !important; }
table td, table th { border-bottom: 1px solid rgba(15,23,42,.055) !important; color: #1b2a44 !important; }
.tbl-wrap tr:first-child td, .tbl-wrap tr:first-child th { background: rgba(255,255,255,.64) !important; color: #33445e !important; }
.tbl-wrap tr:nth-child(even) td { background: rgba(255,255,255,.26) !important; }
.tbl-wrap.tbl-scroll tr:first-child td, .tbl-wrap.tbl-scroll tr:first-child th {
  background: #f6f8fc !important; box-shadow: inset 0 -1px 0 rgba(15,23,42,.06) !important;
}

/* --- 输入框 / 下拉: 磨砂白底, 12px 圆角, 细白描边 + 内侧高光 --- */
select, textarea, input[type="text"], input[type="password"], input[type="tel"], input[type="number"], input[type="date"] {
  background: rgba(255,255,255,.72) !important;
  -webkit-backdrop-filter: blur(12px) saturate(140%);
  backdrop-filter: blur(12px) saturate(140%);
  border: 1px solid rgba(255,255,255,.92) !important;
  border-radius: 12px !important;
  color: #16233a !important;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.95), 0 2px 10px -4px rgba(30,58,110,.12) !important;
}
textarea { border-radius: 14px !important; }
select:focus, input:focus, textarea:focus {
  border-color: rgba(37,99,235,.65) !important; outline: none !important;
  box-shadow: 0 0 0 3px rgba(59,130,246,.16), inset 0 1px 0 rgba(255,255,255,.95) !important;
}
select[disabled], input[disabled], input[readonly], textarea[disabled], textarea[readonly] {
  background: rgba(255,255,255,.40) !important; color: #8a99ad !important; box-shadow: none !important;
}
input[type="checkbox"], input[type="radio"] { accent-color: #2563eb; width: 18px; height: 18px; }
input[type="file"] { background: transparent !important; border: none !important; box-shadow: none !important; }

/* --- 按钮: 玻璃白为默认, 主按钮才是蓝色玻璃 --- */
input[type="submit"], input[type="button"], .btn, button, .file-btn,
.pager a, a[id*="LinkBut"], table td input[type="submit"], table td input[type="button"] {
  border-radius: 12px !important;
  background: rgba(255,255,255,.66) !important;
  -webkit-backdrop-filter: blur(14px) saturate(150%);
  backdrop-filter: blur(14px) saturate(150%);
  border: 1px solid rgba(255,255,255,.92) !important;
  color: #1e3350 !important;
  box-shadow: 0 3px 12px -4px rgba(30,58,110,.18), inset 0 1px 0 rgba(255,255,255,.95) !important;
}
input[type="submit"], input.btn-primary, .btn-primary {
  background: linear-gradient(135deg, rgba(96,152,246,.98), rgba(37,99,235,.96)) !important;
  color: #fff !important;
  border-color: rgba(255,255,255,.55) !important;
  box-shadow: 0 8px 20px -8px rgba(37,99,235,.55), inset 0 1px 0 rgba(255,255,255,.45) !important;
}
input.btn-ghost { background: rgba(255,255,255,.28) !important; color: #4b5b73 !important; border-color: rgba(255,255,255,.60) !important; box-shadow: none !important; }
input.btn-default { background: rgba(255,255,255,.62) !important; color: #1e3350 !important; }
input.btn-danger { background: rgba(255,241,242,.88) !important; color: #dc2626 !important; border-color: rgba(254,202,202,.90) !important; box-shadow: none !important; }
.btn-row { gap: 12px; }

/* --- 信息条 / 排名卡 / 分页: 玻璃胶囊 --- */
.info-chip {
  background: rgba(255,255,255,.62) !important;
  border: 1px solid rgba(255,255,255,.90) !important;
  border-radius: 999px !important;
  box-shadow: 0 3px 10px -4px rgba(30,58,110,.12), inset 0 1px 0 rgba(255,255,255,.95) !important;
  color: #46536b !important;
}
.info-chip b { color: #10233f !important; }
.rank-card {
  background: linear-gradient(165deg, rgba(255,255,255,.78), rgba(236,244,255,.52)) !important;
  border: 1px solid rgba(255,255,255,.88) !important;
  border-radius: 20px !important;
  box-shadow: 0 1px 1px rgba(15,23,42,.03), 0 14px 30px -16px rgba(30,58,110,.22), inset 0 1px 0 rgba(255,255,255,.95) !important;
}
.rc-value { color: #1d4ed8 !important; }
.rc-label, .rc-sub { color: #5b6b85 !important; }
.pager a, a[id*="LinkBut"] { border-radius: 10px !important; min-height: 38px; padding: 8px 16px !important; color: #26405f !important; background: rgba(255,255,255,.62) !important; border-color: rgba(255,255,255,.90) !important; }
.record-note { color: #7b8aa1 !important; }
p.text-center, .page-head, .page-head * { color: #10203a !important; }
.page-head { border-bottom-color: rgba(15,23,42,.08) !important; }
p.text-center { border-bottom-color: rgba(15,23,42,.08) !important; }
.tbl-wrap.is-plain { background: transparent !important; border: none !important; box-shadow: none !important; }
.q-title { color: #33445e; }

/* --- 手机端记录卡片: 与表单/表格同一套薄玻璃 --- */
@media (max-width: 600px) {
  .tbl-wrap.tbl-cards-wrap { background: transparent !important; border: none !important; box-shadow: none !important; }
  table.tbl-cards tr {
    background: linear-gradient(180deg, rgba(255,255,255,.80), rgba(255,255,255,.60)) !important;
    border: 1px solid rgba(255,255,255,.88) !important;
    border-radius: 16px !important;
    box-shadow: 0 1px 1px rgba(15,23,42,.03), 0 10px 24px -14px rgba(30,58,110,.20), inset 0 1px 0 rgba(255,255,255,.92) !important;
  }
  table.tbl-cards td { border-bottom-color: rgba(15,23,42,.06) !important; }
  table.tbl-cards td::before { color: #7d8ba1; }
}
a { color: #1b2a44; }
table a, .dropdown-menu a, a[id*="Link"], a[href*="__doPostBack"] { color: #1d4ed8 !important; font-weight: 600; }
hr { display: none !important; }
`;

/** 浮动工具条(两种皮肤共用): 折叠式, 不遮挡正文 */
const TOOLS_CSS = `
.skin-tools {
  position: fixed; right: 14px; bottom: 18px; z-index: 2147483000;
  display: flex; flex-direction: column-reverse; align-items: center; gap: 8px;
  font-family: inherit;
}
.skin-tools-menu { display: none; flex-direction: column; align-items: center; gap: 8px; }
.skin-tools.is-open .skin-tools-menu { display: flex; }
.skin-tool {
  width: 42px !important; height: 42px !important; min-width: 0 !important; min-height: 0 !important;
  padding: 0 !important; border-radius: 13px !important; border: 1px solid #e2e8f0 !important;
  background: rgba(255,255,255,.94) !important; color: #334155 !important;
  display: flex; align-items: center; justify-content: center;
  font-size: 13px !important; font-weight: 700 !important; line-height: 1 !important;
  box-shadow: 0 6px 18px -6px rgba(15,23,42,.28) !important;
  -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
  cursor: pointer; flex: none;
}
.skin-tool:active { transform: scale(.93); }
.skin-tool.is-on { background: #2563eb !important; color: #fff !important; border-color: transparent !important; }
.skin-tools-toggle { color: #2563eb !important; font-size: 16px !important; }
.skin-toast {
  position: fixed; left: 50%; bottom: 78px; transform: translateX(-50%);
  z-index: 2147483001; max-width: 78vw; padding: 9px 16px; border-radius: 12px;
  background: rgba(15,23,42,.90); color: #fff; font-size: 13px; line-height: 1.6;
  box-shadow: 0 10px 26px -10px rgba(15,23,42,.6); pointer-events: none;
}
`;

/** 深色模式(工具条开关, 记住选择) */
const DARK_CSS = `
html[data-skindark="1"] { background: #0d1117; }
html[data-skindark="1"] body { background: #0d1117 !important; background-image: none !important; color: #dbe3ee !important; }
html[data-skindark="1"] p.text-center, html[data-skindark="1"] .page-head,
html[data-skindark="1"] .page-head * { color: #eef3fa !important; }
html[data-skindark="1"] p.text-center, html[data-skindark="1"] .page-head { border-bottom-color: #232d3d !important; }
html[data-skindark="1"] table td, html[data-skindark="1"] table th { color: #dbe3ee !important; border-bottom-color: #1e2836 !important; }
html[data-skindark="1"] table td:first-child, html[data-skindark="1"] table th:first-child { color: #9fb0c6 !important; }
html[data-skindark="1"] .tbl-wrap { background: #141b26 !important; border-color: #232d3d !important; box-shadow: none !important; }
html[data-skindark="1"] .tbl-wrap tr:first-child td, html[data-skindark="1"] .tbl-wrap tr:first-child th { background: #1a2333 !important; color: #a9b8cc !important; }
html[data-skindark="1"] .tbl-wrap tr:nth-child(even) td { background: #111823 !important; }
html[data-skindark="1"] .tbl-wrap.tbl-scroll tr:first-child td, html[data-skindark="1"] .tbl-wrap.tbl-scroll tr:first-child th { background: #1a2333 !important; box-shadow: inset 0 -1px 0 #232d3d !important; }
html[data-skindark="1"] .skin-form, html[data-skindark="1"] .msg-card, html[data-skindark="1"] .empty-hero,
html[data-skindark="1"] .file-box, html[data-skindark="1"] .dropdown-menu, html[data-skindark="1"] .rank-card {
  background: #141b26 !important; border-color: #232d3d !important; box-shadow: none !important;
}
html[data-skindark="1"] .form-label, html[data-skindark="1"] label.control-label,
html[data-skindark="1"] .input-group-addon, html[data-skindark="1"] .record-note,
html[data-skindark="1"] .rc-label, html[data-skindark="1"] .rc-sub { color: #8fa0b6 !important; }
html[data-skindark="1"] .msg-card { color: #b9c6d8 !important; border-left-color: #3b4757 !important; }
html[data-skindark="1"] .rc-value { color: #7fb0ff !important; }
html[data-skindark="1"] select, html[data-skindark="1"] textarea,
html[data-skindark="1"] input[type="text"], html[data-skindark="1"] input[type="password"],
html[data-skindark="1"] input[type="tel"], html[data-skindark="1"] input[type="number"],
html[data-skindark="1"] input[type="date"], html[data-skindark="1"] input[type="email"] {
  background: #1a2331 !important; color: #e6edf7 !important; border-color: #2b3648 !important; box-shadow: none !important;
}
html[data-skindark="1"] ::placeholder { color: #64748b; }
html[data-skindark="1"] select { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") !important; }
html[data-skindark="1"] .input-group-addon { background: transparent !important; }
html[data-skindark="1"] input[type="button"], html[data-skindark="1"] input[type="submit"]:not(.btn-primary),
html[data-skindark="1"] .btn-default, html[data-skindark="1"] .btn-ghost, html[data-skindark="1"] button:not(.skin-tool) {
  background: #1a2331 !important; color: #dbe3ee !important; border-color: #2b3648 !important; box-shadow: none !important;
}
html[data-skindark="1"] input.btn-primary, html[data-skindark="1"] .btn-primary { background: linear-gradient(135deg, #3b82f6, #2563eb) !important; color: #fff !important; }
html[data-skindark="1"] .info-chip { background: #182231 !important; border-color: #232d3d !important; color: #9fb0c6 !important; box-shadow: none !important; }
html[data-skindark="1"] .info-chip b { color: #e6edf7 !important; }
html[data-skindark="1"] .pager a, html[data-skindark="1"] a[id*="LinkBut"] { background: #1a2331 !important; color: #a9b8cc !important; border-color: #2b3648 !important; }
html[data-skindark="1"] a, html[data-skindark="1"] u { color: #cbd6e6 !important; }
html[data-skindark="1"] table a, html[data-skindark="1"] .dropdown-menu a { color: #6ea8ff !important; }
html[data-skindark="1"] .q-title, html[data-skindark="1"] .choice-row { color: #cbd6e6 !important; }
html[data-skindark="1"] .empty-hero .eh-icon { background: #1a2331 !important; color: #64748b !important; }
html[data-skindark="1"] .empty-hero .eh-title { color: #a9b8cc !important; }
html[data-skindark="1"] .empty-hero .eh-sub { color: #64748b !important; }
html[data-skindark="1"] .section-head { color: #a9b8cc !important; }
html[data-skindark="1"] table tr td.empty-cell { background: #141b26 !important; color: #64748b !important; }
html[data-skindark="1"] .file-box { border-color: #2b3648 !important; }
html[data-skindark="1"] .skin-tool { background: #1a2331 !important; color: #dbe3ee !important; border-color: #2b3648 !important; }
html[data-skindark="1"] .skin-tool.is-on { background: #2563eb !important; color: #fff !important; }
html[data-skindark="1"] .skin-tools-toggle { color: #7fb0ff !important; }
html[data-skindark="1"] table.tbl-cards tr { background: #141b26 !important; border-color: #232d3d !important; box-shadow: none !important; }
html[data-skindark="1"] table.tbl-cards td { border-bottom-color: #1e2836 !important; }
html[data-skindark="1"] table.tbl-cards td::before { color: #7f8fa5 !important; }
`;

/** 弹窗拦截: 原站大量使用 window.open(页)+moveTo/resizeTo 的弹窗链接,
 *  返回假窗口对象保证后续调用不抛错(否则浏览器会回退执行 href 的 __doPostBack 刷新原页),
 *  同时改为当前页跳转。需在页面脚本执行前注入。 */
const POPUP_JS = `(function(){
  var fakeWin = { moveTo:function(){}, resizeTo:function(){}, close:function(){}, focus:function(){}, blur:function(){}, print:function(){}, closed:false, opener:null,
    document:{ write:function(){}, writeln:function(){}, close:function(){} } };
  window.open = function(u){ if (u) { location.href = u; } return fakeWin; };
})(); true;`;

/** 页面脚本: 视口兜底 + 样式注入 + 深色横幅中性化 + 信息条 chips 化
 *  + 红色文本分级 + 无用按钮/空占位清理
 *  + 表单重排(行内"标签+控件"堆叠 → 竖排字段, 按钮归组 .btn-row)
 *  + 分页链接归组(.pager) + 数据表格整理(最小列宽/删空列/空态/横向滚动) + 排名卡片化
 *  皮肤 CSS 由入参传入: 结构重排只有一份, 换皮肤只换 CSS */
function buildInjectJs(css: string): string {
  return `
(function(){
  if (!document.querySelector('meta[name="viewport"]')) {
    var m = document.createElement('meta');
    m.name = 'viewport';
    m.content = 'width=device-width, initial-scale=1';
    document.head.appendChild(m);
  }
  var SKIN = ${JSON.stringify(css)};
  var oldSkin = document.getElementById('app-skin');
  if (oldSkin) {
    // 皮肤样式允许更新(修 CSS 不用重载页面), 结构只重排一次
    if (oldSkin.textContent !== SKIN) oldSkin.textContent = SKIN;
  } else {
    var s = document.createElement('style');
    s.id = 'app-skin';
    s.textContent = SKIN;
    document.head.appendChild(s);
  }
  // 幂等闸门: 同一文档里重复注入(WebView 多次执行/二次 onLoadEnd)时不再重排结构,
  // 否则表格会被反复包 .tbl-wrap、反复加表头/区块标题, 视觉上就是"很多条框叠在一起"
  if (document.documentElement.getAttribute('data-skinver') === 'v3') return true;

  // 深色偏好尽早生效, 避免首屏闪一下白
  try {
    if (localStorage.getItem('skin.dark') === '1') document.documentElement.setAttribute('data-skindark', '1');
  } catch (e) {}

  function txt(el){ return el ? (el.textContent || '').replace(/[\\u00a0\\s]+/g, '') : ''; }
  function hide(el){ if (el) el.style.display = 'none'; }

  // 深色横幅带(任意颜色): 背景转透明, 文字转正文色, 横幅图(校徽 BR.JPG)隐藏
  var divs = document.getElementsByTagName('div');
  for (var i = 0; i < divs.length; i++) {
    var bg;
    try { bg = getComputedStyle(divs[i]).backgroundColor; } catch (e) { continue; }
    // 内联背景优先: 已经中性化过的块(transparent)不会再被当成深色块加工一遍
    var ibg = (divs[i].style && divs[i].style.backgroundColor) || '';
    if (ibg) bg = ibg;
    if (!bg || bg === 'transparent') continue;
    var am = bg.match(/rgba\\(\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*([\\d.]+)\\s*\\)/);
    if (am && parseFloat(am[1]) < 0.08) continue;
    var rgb = bg.match(/(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/);
    if (!rgb) continue;
    var bright = 0.299 * rgb[1] + 0.587 * rgb[2] + 0.114 * rgb[3];
    if (bright < 130) {
      divs[i].style.backgroundColor = 'transparent';
      divs[i].style.color = '#1e293b';
      divs[i].style.lineHeight = '1.6';
      var bims = divs[i].getElementsByTagName('img');
      for (var bi = 0; bi < bims.length; bi++) bims[bi].style.display = 'none';
      // 短文字深色标题条(如"考试信息查询")→ 页面标题; 含控件/表格/logo 的横幅不处理
      var htxt = txt(divs[i]);
      if (htxt.length > 0 && htxt.length <= 24 &&
          !divs[i].querySelector('input,select,textarea,button,img,table') &&
          divs[i].getAttribute('data-skinhead') !== '1' &&
          !(divs[i].closest && divs[i].closest('.page-head'))) {
        divs[i].setAttribute('data-skinhead', '1');
        divs[i].className = (divs[i].className ? divs[i].className + ' ' : '') + 'page-head';
      }
    }
  }
  var brs = document.querySelectorAll('img[src*="BR.JPG"]');
  for (var br = 0; br < brs.length; br++) brs[br].style.display = 'none';

  // 顶部信息条(成绩页/花名册/实习页): "姓名：xx 性别：xx …" → chips
  var infoIds = ['Label_cj', 'Label_row1'];
  for (var q = 0; q < infoIds.length; q++) {
    var lbl = document.getElementById(infoIds[q]);
    if (!lbl || document.querySelector('.info-chips')) break;
    var parts = (lbl.textContent || '').split(/(?:[，,]|\\s)+/);
    var box = document.createElement('div');
    box.className = 'info-chips';
    var chips = 0;
    for (var pI = 0; pI < parts.length; pI++) {
      var seg = parts[pI].replace(/\\s+/g, ' ').trim();
      if (!seg) continue;
      var kv = seg.split(/[：:]/);
      var chip = document.createElement('span');
      chip.className = 'info-chip';
      chip.appendChild(document.createTextNode((kv[0] || seg).replace(/\\s+/g, '')));
      var val = kv.slice(1).join('：').trim();
      if (val) {
        var bEl = document.createElement('b');
        bEl.textContent = val;
        chip.appendChild(bEl);
      }
      box.appendChild(chip);
      chips++;
    }
    if (chips > 0) { lbl.parentNode.insertBefore(box, lbl); hide(lbl); }
  }

  // 红色文本分级: 长提示(>=7字) → 信息卡片; 必填星号等短文本保持内联
  var reds = document.querySelectorAll('span[style*="Red"], span[style*="red"], font[color="red"], font[color="Red"]');
  for (var r = 0; r < reds.length; r++) {
    var el = reds[r];
    var t = txt(el);
    if (!t || t.length < 7 || el.id === 'Label_cj') continue;
    if ((' ' + (el.className || '') + ' ').indexOf(' msg-card ') >= 0) continue;
    el.className = 'msg-card';
    el.style.color = '#475569';
  }

  // 原站无用按钮: "刷新"(测评卷页的整页刷新按钮, App 下拉即可刷新)
  var subs = document.querySelectorAll('input[type="submit"], input[type="button"]');
  for (var sb = 0; sb < subs.length; sb++) {
    if (/^\\s*刷新\\s*$/.test(subs[sb].value || '')) hide(subs[sb]);
  }

  // 文件选择重构: 原生"选择文件"按钮无法用 CSS 美化 → 蓝色按钮+文件名,
  // 真实 input 透明覆盖整盒(点击仍走原生文件选择, 行为不变)
  var fins = document.querySelectorAll('input[type="file"]');
  for (var fi = 0; fi < fins.length; fi++) {
    var fin = fins[fi];
    if (fin.getAttribute('data-skinfile')) continue;
    fin.setAttribute('data-skinfile', '1');
    var fb = document.createElement('div');
    fb.className = 'file-box';
    var fbtn = document.createElement('span');
    fbtn.className = 'file-btn';
    fbtn.textContent = '选择文件';
    var fname = document.createElement('span');
    fname.className = 'file-name';
    fname.textContent = '未选择任何文件';
    fin.parentNode.insertBefore(fb, fin);
    fb.appendChild(fbtn);
    fb.appendChild(fname);
    fb.appendChild(fin);
    fin.className = (fin.className ? fin.className + ' ' : '') + 'file-native';
    fin.removeAttribute('style');
    if (fin.addEventListener) {
      fin.addEventListener('change', function () {
        var nm = this.parentNode.querySelector('.file-name');
        if (nm) nm.textContent = (this.files && this.files[0]) ? this.files[0].name : '未选择任何文件';
      });
    }
  }

  // 纯空白的小间隔 div 压平(消除大段空白)
  for (var d = 0; d < divs.length; d++) {
    var dv = divs[d];
    if (dv.children.length > 0 || txt(dv)) continue;
    var hm = (dv.getAttribute('style') || '').match(/height\\s*:\\s*(\\d+)/i);
    if (hm && parseInt(hm[1], 10) <= 20) {
      dv.style.height = '0';
      dv.style.margin = '0';
      dv.style.padding = '0';
    }
  }

  // 原站写死 height 的容器, 内容放不下就自适应(否则换行文字叠到下一块)
  for (var d2 = 0; d2 < divs.length; d2++) {
    var dv2 = divs[d2];
    if (!/height\\s*:\\s*\\d+/.test(dv2.getAttribute('style') || '')) continue;
    if (dv2.scrollHeight > dv2.clientHeight + 2) dv2.style.height = 'auto';
  }

  // 原站写死 800px+ 的桌面宽度容器/表格: 改回流式, 平板与横屏不再被压成一条
  for (var wd = 0; wd < divs.length; wd++) {
    var wm = (divs[wd].getAttribute('style') || '').match(/width\\s*:\\s*(\\d{3,4})px/i);
    if (wm && parseInt(wm[1], 10) > 760 && divs[wd].style.width) divs[wd].style.width = '100%';
  }
  var wideTables = document.querySelectorAll('table[width]');
  for (var wt = 0; wt < wideTables.length; wt++) {
    if (parseInt(wideTables[wt].getAttribute('width') || '0', 10) > 760) wideTables[wt].removeAttribute('width');
  }

  // ===== 表格分类: 数据表格 / 布局表格 =====
  //  原站大量用嵌套 <table> 排版。只有"有表头、有多行多列"的才算数据表格;
  //  布局表格一律标记为 layout, 由 CSS 去掉边框/表头底色/内边距, 避免层层条框堆叠
  function isDataTable(t) {
    if (!t) return false;
    if (/DataGrid/i.test(t.id || '')) return true;
    if (t.querySelector('table')) return false; // 含嵌套表格 → 只可能是排版外壳
    var hr = t.querySelector('.HeadRow');
    if (hr && hr.closest && hr.closest('table') === t) return true;
    var rows = t.rows || [];
    if (rows.length < 2) return false;
    var cols = 0, multi = 0;
    for (var dr = 0; dr < rows.length; dr++) {
      var dn = rows[dr].cells.length;
      if (dn > cols) cols = dn;
      if (dn >= 2) multi++;
    }
    if (cols < 2 || multi < 2) return false;
    // 含多个控件的是查询/录入表格, 后面会摊平成字段卡片, 不算数据表格
    if (t.querySelectorAll('input,select,textarea,button').length >= 2) return false;
    var head = rows[0];
    if (head.querySelector('th')) return true;
    for (var dh = 0; dh < head.cells.length; dh++) {
      var dht = txt(head.cells[dh]);
      if (!dht || dht.length > 8) return false; // 表头行应该是短标签
    }
    return true;
  }
  var kindTables = document.querySelectorAll('table');
  for (var kti = 0; kti < kindTables.length; kti++) {
    if (kindTables[kti].getAttribute('data-skinkind')) continue;
    kindTables[kti].setAttribute('data-skinkind', isDataTable(kindTables[kti]) ? 'data' : 'layout');
  }

  // ===== 表单重排: 行内塞在一起的"文字标签+控件+按钮" → 竖排字段 =====
  //  (label 在上 / 控件全宽在下, 按钮归组 .btn-row 等宽排列, 不再挤压截断)
  var CTRL = 'select,textarea,input[type="text"],input[type="password"],input[type="tel"],input[type="number"],input[type="email"],input[type="date"]';
  function isGridTable(t) {
    if (!t || !t.rows || t.rows.length <= 2) return false;
    return t.id.indexOf('DataGrid') === 0 || !!t.querySelector('.HeadRow');
  }
  function buildFields(bx, fields) {
    var nodes = [];
    for (var i0 = 0; i0 < bx.childNodes.length; i0++) nodes.push(bx.childNodes[i0]);
    var labelBuf = '';
    var btnRow = null;
    var choiceRow = null;
    function labelText() {
      return labelBuf.replace(/^[\\s\\u00a0:：]+/, '').replace(/[\\s\\u00a0:：]+$/, '');
    }
    function flushLoose() {
      var tt = labelBuf.replace(/^[\\s\\u00a0]+/, '').replace(/[\\s\\u00a0]+$/, '');
      labelBuf = '';
      if (!tt) return;
      var pe = document.createElement('div');
      pe.style.cssText = 'font-size:14px;color:#334155;margin:10px 0;';
      pe.textContent = tt;
      fields.appendChild(pe); // 按原顺序插入(题干/说明等散落文本)
    }
    /** 结尾残留的"年/月/日"单位: 接到最后一个多控件字段的行尾, 不单独成段 */
    function flushUnit() {
      var u2 = labelBuf.replace(/^[\\s\\u00a0]+/, '').replace(/[\\s\\u00a0]+$/, '');
      if (!/^[年月日时分秒天周人次的]$/.test(u2)) return false;
      var lf4 = null;
      for (var lx = fields.lastChild; lx; lx = lx.previousSibling) {
        if (lx.nodeType === 1 && lx.className === 'form-field') { lf4 = lx; break; }
      }
      var lline2 = lf4 ? lf4.querySelector('.field-inline') : null;
      if (!lline2) return false;
      var us2 = document.createElement('span');
      us2.className = 'unit';
      us2.textContent = u2;
      lline2.appendChild(us2);
      labelBuf = '';
      return true;
    }
    function closeChoiceRow() {
      // 结束当前选项行: 行尾还挂着的短选项文字保留在本行
      if (!choiceRow) return;
      var tt = labelBuf.replace(/^[\\s\\u00a0]+/, '').replace(/[\\s\\u00a0]+$/, '');
      labelBuf = '';
      if (tt) {
        var osp = document.createElement('span');
        osp.textContent = tt;
        choiceRow.appendChild(osp);
      }
      choiceRow = null;
    }
    for (var i1 = 0; i1 < nodes.length; i1++) {
      var n = nodes[i1];
      if (n.nodeType === 3) {
        // 选项行进行中遇到长文本(下一题题干): 先收尾当前行
        if (choiceRow) {
          var cand = n.textContent.replace(/^[\\s\\u00a0]+/, '').replace(/[\\s\\u00a0]+$/, '');
          if (cand.length > 8) closeChoiceRow();
        }
        labelBuf += n.textContent;
        continue;
      }
      if (n.nodeType !== 1) continue;
      var tag = n.tagName.toUpperCase();
      var type = (n.getAttribute('type') || '').toLowerCase();
      // 表格内部节点: 摊平后按文档顺序继续处理(查询行/表单表格的单元格不再有边界)
      if (tag === 'TBODY' || tag === 'THEAD' || tag === 'TFOOT' || tag === 'TR' || tag === 'TD' || tag === 'TH') {
        for (var ti = n.childNodes.length - 1; ti >= 0; ti--) nodes.splice(i1 + 1, 0, n.childNodes[ti]);
        continue;
      }
      if (tag === 'BR' || tag === 'HR') { flushUnit(); closeChoiceRow(); flushLoose(); continue; }
      // ASP.NET 隐藏域必须原位保留(回发依赖)
      if (tag === 'INPUT' && type === 'hidden') { fields.appendChild(n); continue; }
      var isCtrl = tag === 'SELECT' || tag === 'TEXTAREA' ||
        (tag === 'INPUT' && ['text','password','tel','number','email','date'].indexOf(type) >= 0);
      var isBtn = (tag === 'INPUT' && ['submit','button','image'].indexOf(type) >= 0) ||
        tag === 'BUTTON' || (tag === 'A' && /btn|button/i.test(n.className || ''));
      var isChoice = tag === 'INPUT' && (type === 'radio' || type === 'checkbox');
      if (isChoice) {
        // 单选/多选: 与紧邻的选项文字保持在一行, 不拆字段
        if (!choiceRow) {
          choiceRow = document.createElement('div');
          choiceRow.className = 'choice-row';
          fields.appendChild(choiceRow);
        }
        var opt = labelText();
        if (opt) {
          var osp = document.createElement('span');
          osp.textContent = opt;
          choiceRow.appendChild(osp);
          labelBuf = '';
        }
        if (n.style) { n.style.width = ''; n.style.height = ''; n.style.display = ''; }
        choiceRow.appendChild(n);
      } else if (isCtrl) {
        choiceRow = null;
        var lb = labelText();
        // 上一个字段: 日期"年/月/日"这类紧邻控件要合并到同一行, 不拆成散字段
        var prevField = null;
        for (var pf = fields.lastChild; pf; pf = pf.previousSibling) {
          if (pf.nodeType === 1) { if (pf.className === 'form-field') prevField = pf; break; }
        }
        var appendToField = function (target, unit) {
          var line = target.querySelector('.field-inline');
          if (!line) {
            line = document.createElement('div');
            line.className = 'field-inline';
            while (target.lastChild) line.appendChild(target.lastChild);
            target.appendChild(line);
          }
          if (unit) {
            var us = document.createElement('span');
            us.className = 'unit';
            us.textContent = unit;
            line.appendChild(us);
          }
          line.appendChild(n);
          target.setAttribute('data-multi', '1');
        };
        // 标签以单位开头且后面还跟着下一个标签("日 楼栋名称"): 单位归上一个字段, 余下文字留给下一个控件
        var um = prevField ? lb.match(/^([年月日时分秒天周人次的])(?=[\\s\\u00a0]|$)/) : null;
        var handled = false;
        if (prevField && um) {
          appendToField(prevField, um[1]);
          labelBuf = lb.slice(1).replace(/^[\\s\\u00a0:：]+/, '');
          handled = true;
        } else if (prevField && !lb) {
          appendToField(prevField, '');
          labelBuf = '';
          handled = true;
        }
        if (!handled) {
          var f = document.createElement('div');
          f.className = 'form-field';
          if (lb) {
            var le = document.createElement('div');
            le.className = 'form-label';
            le.textContent = lb;
            f.appendChild(le);
          }
          n.removeAttribute('width');
          if (n.style) { n.style.width = ''; n.style.height = ''; n.style.display = ''; }
          var line0 = document.createElement('div');
          line0.className = 'field-inline';
          line0.appendChild(n);
          f.appendChild(line0);
          fields.appendChild(f);
          labelBuf = '';
        }
      } else if (isBtn) {
        flushUnit();
        closeChoiceRow();
        flushLoose();
        if (!btnRow) { btnRow = document.createElement('div'); btnRow.className = 'btn-row'; }
        if (n.style) { n.style.width = ''; n.style.height = ''; }
        btnRow.appendChild(n);
      } else {
        choiceRow = null;
        var innerCtrls = n.querySelectorAll ? n.querySelectorAll(CTRL) : [];
        var t2 = txt(n);
        var hasChoice = n.querySelector ? n.querySelector('input[type="radio"],input[type="checkbox"]') : null;
        if (n.querySelector && n.querySelector('input[type="file"]')) {
          flushLoose();
          fields.appendChild(n); // 文件选择盒(JS 已重构): 整体保留
        } else if (hasChoice) {
          flushLoose();
          formifyBox(n); // 含单选/多选的子块: 递归整理, 防止选项被当文本吞掉
          fields.appendChild(n);
        } else if (innerCtrls.length > 0) {
          flushLoose();
          if (/input-group/.test(n.className || '')) {
            fields.appendChild(n); // 已有结构: 原样保留(CSS 兜底)
          } else if (n.tagName === 'TABLE' || isGridTable(n.querySelector ? n.querySelector('table') : null)) {
            fields.appendChild(n); // 数据表格: 不重排
          } else {
            formifyBox(n);
            fields.appendChild(n);
          }
        } else if (t2 && t2.length <= 24) {
          labelBuf += n.textContent; // 短文本作为下一个控件的 label
        } else {
          flushLoose();
          fields.appendChild(n);
        }
      }
    }
    // 结尾残留的单位/选项文字: 先归位再收尾
    flushUnit();
    closeChoiceRow();
    flushLoose();
    if (btnRow) fields.appendChild(btnRow);
  }
  /** 容器里散乱排布的 ≥2 个控件 → 竖排字段卡片 */
  function formifyBox(bx) {
    if (!bx || bx.getAttribute('data-skinform') === '1') return;
    bx.setAttribute('data-skinform', '1');
    var fields = document.createElement('div');
    fields.className = 'skin-form';
    buildFields(bx, fields);
    while (bx.firstChild) bx.removeChild(bx.firstChild);
    bx.appendChild(fields);
  }
  /** 布局/查询表格整体摊平 → 字段卡片(表格节点被卡片替换, 一行多格不再挤压) */
  function formifyTable(tbl) {
    if (!tbl || !tbl.parentNode || tbl.getAttribute('data-skintableform') === '1') return;
    tbl.setAttribute('data-skintableform', '1');
    var card = document.createElement('div');
    card.className = 'skin-form';
    buildFields(tbl, card);
    // 单元格里此前已重排出的表单卡片: 摊平, 避免卡片套卡片
    var nested = card.querySelectorAll('.skin-form');
    for (var nf = 0; nf < nested.length; nf++) {
      var nc = nested[nf];
      if (!nc.parentNode) continue;
      while (nc.firstChild) nc.parentNode.insertBefore(nc.firstChild, nc);
      nc.parentNode.removeChild(nc);
    }
    var host = tbl.parentNode;
    var into = (host.className && (' ' + host.className + ' ').indexOf(' skin-form ') >= 0) ? host : null;
    if (into) {
      while (card.firstChild) into.insertBefore(card.firstChild, tbl);
    } else {
      host.insertBefore(card, tbl);
    }
    host.removeChild(tbl);
  }
  var boxes = document.querySelectorAll('div,td,p,span,font');
  for (var bx = 0; bx < boxes.length; bx++) {
    var b = boxes[bx];
    if (b.closest && b.closest('[data-skinform]')) continue;
    var bTable = b.closest ? b.closest('table') : null;
    if (b.tagName === 'TD' && bTable && isGridTable(bTable)) continue;
    if (/(^|\\s)(container|navbar|nav)/.test(b.className || '')) continue;
    if (b.querySelectorAll(CTRL + ',input[type="radio"],input[type="checkbox"]').length < 2) continue;
    var innerGrid = b.querySelector('table');
    if (innerGrid && isGridTable(innerGrid)) {
      // 含结果表格的容器不整块重排, 只重排其不含表格的直接子容器
      var subs2 = b.children;
      for (var sx = 0; sx < subs2.length; sx++) {
        var sc = subs2[sx];
        if (sc.tagName === 'TABLE' || (sc.querySelector && sc.querySelector('table'))) continue;
        if (sc.querySelectorAll(CTRL + ',input[type="radio"],input[type="checkbox"]').length >= 2 && !(sc.closest && sc.closest('[data-skinform]'))) formifyBox(sc);
      }
      continue;
    }
    formifyBox(b);
  }

  // ===== 布局表格 / 查询表格 → 字段卡片 =====
  //  含 ≥2 个控件的表格(单行筛选条、多行"左标签右控件")整体摊平成竖排字段;
  //  数据网格(DataGrid / HeadRow)、含嵌套表格的容器、菜单链接表一律不动
  var formTables = document.querySelectorAll('table');
  for (var fti = 0; fti < formTables.length; fti++) {
    var ft = formTables[fti];
    if (!ft.parentNode || ft.closest('.tbl-wrap') || ft.getAttribute('data-skintableform') === '1') continue;
    if (/DataGrid/.test(ft.id || '') || ft.querySelector('.HeadRow') || ft.querySelector('table')) continue;
    var frows = ft.rows;
    if (!frows || !frows.length || frows.length > 24) continue;
    var fmax = 0;
    for (var fr0 = 0; fr0 < frows.length; fr0++) fmax = Math.max(fmax, frows[fr0].cells.length);
    if (fmax > (frows.length === 1 ? 10 : 3)) continue;
    var FCTRL = CTRL + ',input[type="radio"],input[type="checkbox"],input[type="file"]';
    if (ft.querySelectorAll(FCTRL).length < 2) continue;
    if (frows.length > 1) {
      var rowsCtrl = 0;
      for (var fr1 = 0; fr1 < frows.length; fr1++) {
        if (frows[fr1].querySelector(FCTRL)) rowsCtrl++;
      }
      if (rowsCtrl * 10 < frows.length * 6) continue;
    }
    formifyTable(ft);
  }

  // ===== 问卷/测评/考试题: "题干行 + 选项行" → 每题一张卡片, 去掉表格外壳 =====
  var qTables = document.querySelectorAll('table');
  for (var qti = 0; qti < qTables.length; qti++) {
    var qt = qTables[qti];
    if (!qt.parentNode || qt.closest('.tbl-wrap') || qt.closest('[data-skinplain]')) continue;
    if (qt.querySelector('table') || /DataGrid/.test(qt.id || '') || qt.querySelector('.HeadRow')) continue;
    if (qt.querySelector('input[type="text"],select,textarea')) continue;
    var qopts = qt.querySelectorAll('input[type="radio"],input[type="checkbox"]');
    if (qopts.length < 3 || !qt.querySelector('.skin-form')) continue;
    var qrows = qt.rows;
    if (!qrows || qrows.length < 3) continue;
    var qmax = 0;
    for (var qm = 0; qm < qrows.length; qm++) qmax = Math.max(qmax, qrows[qm].cells.length);
    if (qmax !== 1) continue;
    for (var qi = qrows.length - 1; qi >= 0; qi--) {
      var qr = qrows[qi];
      if (qr.querySelector('input,select,textarea')) continue;
      var qtext = (qr.textContent || '').replace(/^[\\s\\u00a0]+/, '').replace(/[\\s\\u00a0]+$/, '');
      if (!qtext || qtext.length > 200) continue;
      var qnext = qrows[qi + 1];
      if (!qnext || !qnext.querySelector('input[type="radio"],input[type="checkbox"]')) continue;
      var qcard = qnext.querySelector('.skin-form') || qnext;
      var qh = document.createElement('div');
      qh.className = 'q-title';
      qh.textContent = qtext;
      qcard.insertBefore(qh, qcard.firstChild);
      qr.parentNode.removeChild(qr);
    }
    // 提交按钮独占一行: 归组为 .btn-row, 与卡片保持同宽节奏
    for (var qb = 0; qb < qrows.length; qb++) {
      var qrow = qrows[qb];
      if (!qrow.cells.length || qrow.querySelector('.skin-form')) continue;
      var qbtns = qrow.querySelectorAll('input[type="submit"],input[type="button"],button');
      if (!qbtns.length) continue;
      var qbw = document.createElement('div');
      qbw.className = 'btn-row';
      qrow.cells[0].appendChild(qbw);
      for (var qb2 = 0; qb2 < qbtns.length; qb2++) qbw.appendChild(qbtns[qb2]);
    }
    qt.setAttribute('data-skinplain', '1');
  }

  // 分页链接归组: 同父级时直接给父级加 .pager; 混在其他内容里时新建 .pager 容器
  var pgLinks = document.querySelectorAll('a[id*="LinkBut"]');
  if (pgLinks.length && !document.querySelector('.pager')) {
    var pgParent = pgLinks[0].parentNode;
    var sameParent = true;
    for (var pk = 1; pk < pgLinks.length; pk++) {
      if (pgLinks[pk].parentNode !== pgParent) { sameParent = false; break; }
    }
    if (sameParent && pgParent && pgParent.nodeType === 1 && !(pgParent.querySelector && pgParent.querySelector('table'))) {
      if ((pgParent.className || '').indexOf('pager') < 0) {
        pgParent.className = (pgParent.className ? pgParent.className + ' ' : '') + 'pager';
      }
    } else if (pgParent) {
      var pg = document.createElement('div');
      pg.className = 'pager';
      pgParent.insertBefore(pg, pgLinks[0]);
      for (var pm = 0; pm < pgLinks.length; pm++) pg.appendChild(pgLinks[pm]);
    }
  }
  // 记录条("共有x条记录…")弱化为居中灰字
  var lr = document.getElementById('LabelRecord');
  if (lr) {
    var lrBox = lr.closest ? (lr.closest('font') || lr) : lr;
    lrBox.className = 'record-note';
  }

  // 原站部分页面没有 .container 外壳, 表格/表单会贴满屏幕边缘
  if (!document.querySelector('.container')) {
    var shell = document.createElement('div');
    shell.className = 'container';
    while (document.body.firstChild) shell.appendChild(document.body.firstChild);
    document.body.appendChild(shell);
  }

  // 数据表格整理: 去掉服务端写死的列宽 + 删整列皆空的列 + 多列设最小列宽 + 空表补"暂无数据"
  var grids = document.querySelectorAll('table[id]');
  for (var g = 0; g < grids.length; g++) {
    var t = grids[g];
    if (t.id.indexOf('DataGrid') !== 0 && !t.querySelector('.HeadRow')) continue;
    if (t.getAttribute('data-skinkind') === 'layout') continue;
    var rs = t.rows;
    if (!rs.length) continue;
    t.style.width = '';
    for (var r1 = 0; r1 < rs.length; r1++) {
      var c1 = rs[r1].cells;
      for (var x = 0; x < c1.length; x++) {
        c1[x].removeAttribute('width');
        c1[x].style.width = '';
      }
    }
    // 多列表格: 每列保底 88px(容器可横向滚动), 课程名等长文本不再被挤成单字竖排
    var colCount = rs[0].cells.length;
    if (colCount >= 4) t.style.minWidth = Math.min(colCount * 88, 760) + 'px';
    // 短内容单元格(节次/日期/状态等)不折行, 保持一行整齐
    for (var r3 = 1; r3 < rs.length; r3++) {
      var c3 = rs[r3].cells;
      for (var x3 = 0; x3 < c3.length; x3++) {
        var ct = txt(c3[x3]);
        if (ct && ct.length <= 10) c3[x3].style.whiteSpace = 'nowrap';
      }
    }
    // 数字列右对齐(分数/人数等), 状态词转胶囊, 长表改为内部滚动
    var maxCols = 0;
    for (var mcr = 0; mcr < rs.length; mcr++) maxCols = Math.max(maxCols, rs[mcr].cells.length);
    for (var mc = 1; mc < maxCols; mc++) {
      var numCnt = 0, dataCnt = 0;
      for (var mr = 1; mr < rs.length; mr++) {
        var mcell = rs[mr].cells[mc];
        if (!mcell) continue;
        var mtx = txt(mcell);
        if (!mtx) continue;
        dataCnt++;
        if (/^-?\\d+(\\.\\d+)?%?$/.test(mtx) && mtx.length <= 10) numCnt++;
      }
      if (dataCnt >= 2 && numCnt * 10 >= dataCnt * 6) {
        for (var mr2 = 1; mr2 < rs.length; mr2++) {
          if (rs[mr2].cells[mc]) rs[mr2].cells[mc].className += ' num';
        }
      }
    }
    var STATUS = { '优秀':'ok','良好':'ok','中等':'info','及格':'info','不及格':'bad','合格':'ok','不合格':'bad','通过':'ok','未通过':'bad','已通过':'ok','已驳回':'bad','待审核':'warn','审核中':'warn','未提交':'warn','已提交':'info','已批阅':'ok','进行中':'info','已完成':'ok','未开始':'neutral','已结束':'neutral' };
    for (var sr = 1; sr < rs.length; sr++) {
      var scells = rs[sr].cells;
      for (var sc2 = 0; sc2 < scells.length; sc2++) {
        var scell = scells[sc2];
        var sv = txt(scell);
        if (!STATUS[sv] || scell.getAttribute('data-skinpill')) continue;
        if (scell.querySelector('input,select,a,button') || scell.children.length > 1) continue;
        scell.setAttribute('data-skinpill', '1');
        scell.className += ' cell-status';
        scell.innerHTML = '<span class="status-pill status-' + STATUS[sv] + '">' + sv + '</span>';
      }
    }
    if (rs.length > 12) t.setAttribute('data-skin-scroll', '1');
    if (rs.length > 1) {
      // 删除整列皆空的列(如"床位""操作"列全是空白, 白占宽度)
      var cols = 0;
      for (var r0 = 0; r0 < rs.length; r0++) cols = Math.max(cols, rs[r0].cells.length);
      for (var c = cols - 1; c >= 0; c--) {
        var empty = true;
        for (var rr = 1; rr < rs.length; rr++) {
          var cell = rs[rr].cells[c];
          if (cell && cell.textContent.replace(/[\\u00a0\\s]/g, '') !== '') { empty = false; break; }
        }
        if (empty) {
          for (var r2 = 0; r2 < rs.length; r2++) {
            if (rs[r2].cells[c]) rs[r2].deleteCell(c);
          }
        }
      }
    } else if (rs[0].cells.length > 0) {
      // 只有表头(0 条记录): 补一行空态占位, 避免整块消失
      var er = t.insertRow(1);
      var ec = er.insertCell(0);
      if (rs[0].cells.length > 1) ec.colSpan = rs[0].cells.length;
      ec.className = 'empty-cell';
      ec.textContent = '暂无数据';
    }
    // 手机端记录卡片: 多列表格把表头文字写进每个单元格(data-label), 由 CSS 转成"一条记录一张卡"
    var headRow = rs[0];
    if (rs.length >= 2 && headRow && headRow.cells.length >= 4) {
      if ((' ' + t.className + ' ').indexOf(' tbl-cards ') < 0) {
        t.className = (t.className ? t.className + ' ' : '') + 'tbl-cards';
      }
      t.removeAttribute('data-skin-scroll');
      var dheads = [];
      for (var hc = 0; hc < headRow.cells.length; hc++) dheads.push(txt(headRow.cells[hc]));
      for (var drw = 1; drw < rs.length; drw++) {
        var dcs = rs[drw].cells;
        for (var dcl = 0; dcl < dcs.length; dcl++) {
          if (dcs[dcl].getAttribute('data-label') !== null) continue;
          dcs[dcl].setAttribute('data-label', dheads[dcl] || '');
        }
      }
    }
  }

  // 0 条记录: 隐藏"共有0条记录…第x页"与分页链接
  var lr0 = document.getElementById('LabelRecord');
  if (lr0 && /^0$|共有\\s*0\\s*条/.test(txt(lr0))) {
    hide(lr0.closest ? lr0.closest('font') : null);
    var links0 = document.querySelectorAll('a[id*="LinkBut"]');
    for (var lk = 0; lk < links0.length; lk++) hide(links0[lk]);
  }

  // 所有数据表格包一层横向滚动容器(长表加 tbl-scroll: 内部滚动 + 吸顶表头)
  var tables = document.querySelectorAll('table');
  for (var i2 = 0; i2 < tables.length; i2++) {
    var tb = tables[i2];
    if (!tb.parentNode) continue;
    // 已经包过卡片容器: 用 closest 判定(类名可能是 tbl-wrap / tbl-wrap tbl-scroll /
    // tbl-wrap tbl-cards-wrap 等组合, 精确等值判断会二次包裹, 叠出多层边框阴影)
    if (tb.closest && tb.closest('.tbl-wrap')) continue;
    // 布局表格/问卷表格不做卡片(它们没有表格外观)
    if (tb.getAttribute('data-skinkind') === 'layout') continue;
    // 小布局表里已经生成表单卡片: 把卡片提出来, 不再套表格卡片
    // (只有"整张表就是一个表单卡片"才提; 表里还有按钮/多张卡片时保留, 避免丢内容)
    if (!/DataGrid/.test(tb.id || '') && !tb.querySelector('.HeadRow') && tb.rows.length <= 3 &&
        !tb.getAttribute('data-skinplain')) {
      var innerForm = tb.querySelector('.skin-form');
      var formCnt = tb.querySelectorAll('.skin-form').length;
      var looseBtn = tb.querySelector('input[type="submit"],input[type="button"],button');
      if (innerForm && formCnt === 1 && !looseBtn) {
        tb.parentNode.insertBefore(innerForm, tb);
        tb.parentNode.removeChild(tb);
        continue;
      }
    }
    var w = document.createElement('div');
    w.className = tb.getAttribute('data-skin-scroll') ? 'tbl-wrap tbl-scroll' : 'tbl-wrap';
    if ((' ' + tb.className + ' ').indexOf(' tbl-cards ') >= 0) w.className += ' tbl-cards-wrap';
    if (tb.getAttribute('data-skinplain')) w.className += ' is-plain';
    tb.parentNode.insertBefore(w, tb);
    w.appendChild(tb);
  }

  // ===== 查询型表单 → 查询工具栏(两列网格 + 查询条件标题) =====
  function btnText(el) { return (el.value || el.textContent || '').replace(/[\\s\\u00a0]+/g, ''); }
  var sforms = document.querySelectorAll('.skin-form');
  for (var sf = 0; sf < sforms.length; sf++) {
    var sfo = sforms[sf];
    if (sfo.getAttribute('data-skinbar')) continue;
    sfo.setAttribute('data-skinbar', '1');
    var fBtns = sfo.querySelectorAll('.btn-row input, .btn-row button');
    var hasQuery = false;
    for (var fb = 0; fb < fBtns.length; fb++) {
      if (/查询|搜索|筛选|统计|检索/.test(btnText(fBtns[fb]))) hasQuery = true;
    }
    var fCount = sfo.querySelectorAll('.form-field').length;
    if (hasQuery && fCount >= 1 && !sfo.querySelector('textarea')) {
      sfo.className += ' filter-bar';
      var fh = document.createElement('div');
      fh.className = 'filter-head';
      fh.textContent = '查询条件';
      sfo.insertBefore(fh, sfo.firstChild);
    }
  }

  // ===== 按钮主次: 每个表单只保留一个主按钮(查询/提交), 导出次按钮, 返回/重置弱按钮 =====
  var clickBtns = document.querySelectorAll('input[type="submit"],input[type="button"],button');
  for (var cb2 = 0; cb2 < clickBtns.length; cb2++) {
    var cbe = clickBtns[cb2];
    if (cbe.getAttribute('data-skinbtn')) continue;
    var cbt = btnText(cbe);
    if (!cbt) continue;
    cbe.setAttribute('data-skinbtn', '1');
    cbe.className += ' ';
    var cHost = (cbe.closest && cbe.closest('.skin-form,form')) || document.body;
    if (/删除|退订|注销|撤销/.test(cbt)) {
      cbe.className += 'btn-danger';
    } else if (/返回|取消|重置|关闭/.test(cbt)) {
      cbe.className += 'btn-ghost';
    } else if (/提交|保存|查询|搜索|检索|确认|确定|登录|上传|报名/.test(cbt)) {
      if (cHost.getAttribute('data-skinprimary')) cbe.className += 'btn-default';
      else {
        cHost.setAttribute('data-skinprimary', '1');
        cbe.className += 'btn-primary';
      }
    } else {
      cbe.className += 'btn-default';
    }
  }

  // ===== 历史记录: 表单下方的审核/申请表格加区块标题, 与表单分开 =====
  var hasFormOnPage = !!document.querySelector('.skin-form');
  var wraps2 = document.querySelectorAll('.tbl-wrap');
  for (var w2 = 0; w2 < wraps2.length; w2++) {
    if (!hasFormOnPage || wraps2[w2].getAttribute('data-skinsection')) continue;
    var headStr = txt(wraps2[w2].querySelector('tr'));
    if (/审核状态|审批状态|申请时间/.test(headStr)) {
      wraps2[w2].setAttribute('data-skinsection', '1');
      var shd = document.createElement('div');
      shd.className = 'section-head';
      shd.textContent = '申请记录';
      wraps2[w2].parentNode.insertBefore(shd, wraps2[w2]);
    }
  }

  // ===== 查询页无结果: 用空状态引导代替一整屏空白 =====
  var fbar = document.querySelector('.filter-bar');
  if (fbar && !document.querySelector('.empty-hero') && !document.querySelector('td.empty-cell')) {
    var hasDataTable = false;
    var anyTables = document.querySelectorAll('table');
    for (var at = 0; at < anyTables.length; at++) {
      if (txt(anyTables[at]).length > 12) { hasDataTable = true; break; }
    }
    if (!hasDataTable) {
      var eh = document.createElement('div');
      eh.className = 'empty-hero';
      eh.innerHTML = '<div class="eh-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.2-3.2"></path></svg></div>' +
        '<div class="eh-title">设置查询条件后点击「查询」</div>' +
        '<div class="eh-sub">查询结果会显示在这里</div>';
      fbar.parentNode.insertBefore(eh, fbar.nextSibling);
    }
  }

  // 成绩页: 专业排名表格 → 摘要卡片
  var rank = null;
  for (var j = 0; j < tables.length; j++) {
    if (/专业学年排名|排名百分比/.test(tables[j].textContent)) { rank = tables[j]; break; }
  }
  if (rank && !document.querySelector('.rank-cards')) {
    var rows = rank.rows;
    var data = rows[rows.length - 1];
    var head = rows[0].cells, cells = data ? data.cells : [];
    var rk = document.createElement('div');
    rk.className = 'rank-cards';
    var made = 0;
    for (var k = 0; k < 3; k++) {
      var rankV = cells[k * 2] ? cells[k * 2].textContent.replace(/\\s+/g, '') : '';
      var pctV = cells[k * 2 + 1] ? cells[k * 2 + 1].textContent.replace(/\\s+/g, '') : '';
      var label = head[k] ? head[k].textContent.replace(/成绩专业排名|专业排名|百分比/g, '').replace(/\\s+/g, '') : '';
      if (!label) label = '第' + (k + 1) + '学年';
      if (!rankV && !pctV) continue;
      var card = document.createElement('div');
      card.className = 'rank-card';
      card.innerHTML = '<div class="rc-label">' + label + '</div>' +
        '<div class="rc-value">' + (rankV || '—') + (rankV ? '<small>名</small>' : '') + '</div>' +
        '<div class="rc-sub">' + (pctV ? '前 ' + pctV.replace('%', '') + '%' : ' ') + '</div>';
      rk.appendChild(card);
      made++;
    }
    if (made > 0) {
      var wrap = rank.closest ? rank.closest('.tbl-wrap') : null;
      var anchor = wrap || rank;
      anchor.parentNode.insertBefore(rk, anchor);
      anchor.style.display = 'none';
    }
  }

  // ===== 记住查询条件: 同一页面下次打开自动回填(按字段标签 + 控件序号做键) =====
  var QKEY = 'skin.q.' + location.pathname;
  var SKIP_TYPES = { password: 1, file: 1, hidden: 1, radio: 1, checkbox: 1, submit: 1, button: 1, image: 1, reset: 1 };
  function qFields() {
    var fs = document.querySelectorAll('.form-field');
    var out = [];
    for (var i3 = 0; i3 < fs.length; i3++) {
      var lab = fs[i3].querySelector('.form-label');
      var name = lab ? (lab.textContent || '').replace(/[\\s\\u00a0:：]+/g, '') : '';
      var cs = fs[i3].querySelectorAll('input,select,textarea');
      for (var j3 = 0; j3 < cs.length; j3++) {
        var c3 = cs[j3];
        var ty = (c3.getAttribute('type') || '').toLowerCase();
        if (c3.tagName === 'INPUT' && SKIP_TYPES[ty]) continue;
        if (c3.tagName === 'SELECT' && c3.multiple) continue;
        out.push({ el: c3, key: name + '#' + j3 });
      }
    }
    return out;
  }
  function saveQuery() {
    var map = {};
    var list = qFields();
    for (var i4 = 0; i4 < list.length; i4++) map[list[i4].key] = list[i4].el.value;
    try { localStorage.setItem(QKEY, JSON.stringify(map)); } catch (e) {}
  }
  (function restoreQuery() {
    var raw;
    try { raw = localStorage.getItem(QKEY); } catch (e) { return; }
    if (!raw) return;
    var saved;
    try { saved = JSON.parse(raw); } catch (e) { return; }
    var list = qFields();
    for (var i5 = 0; i5 < list.length; i5++) {
      var v = saved[list[i5].key];
      if (v === undefined || v === null || v === '') continue;
      var el5 = list[i5].el;
      if (el5.tagName === 'SELECT') {
        var ok = false;
        for (var o5 = 0; o5 < el5.options.length; o5++) if (el5.options[o5].value === v) ok = true;
        if (!ok) continue;
      }
      if (el5.value !== v) el5.value = v;
    }
  })();
  document.addEventListener('change', saveQuery, true);
  window.addEventListener('pagehide', saveQuery);

  // ===== 浮动工具条: 字号 / 深色 / 导出 CSV / 重新加载 =====
  function toast(msg) {
    var old = document.querySelector('.skin-toast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.className = 'skin-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2200);
  }
  function readStore(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function writeStore(key, val) { try { localStorage.setItem(key, String(val)); } catch (e) {} }
  var FONT_LEVELS = [0.9, 1, 1.12, 1.25];
  function applyFont(idx) {
    var host = document.querySelector('.container') || document.body;
    if (host) host.style.zoom = FONT_LEVELS[idx] === 1 ? '' : String(FONT_LEVELS[idx]);
  }
  function applyDark(on) {
    document.documentElement.setAttribute('data-skindark', on ? '1' : '0');
  }
  function exportCsv() {
    var best = null, bestN = 0;
    var ds = document.querySelectorAll('table[data-skinkind="data"]');
    for (var d2 = 0; d2 < ds.length; d2++) {
      if (ds[d2].rows.length > bestN) { best = ds[d2]; bestN = ds[d2].rows.length; }
    }
    if (!best) { toast('当前页面没有可导出的表格'); return; }
    var out = [];
    for (var er = 0; er < best.rows.length; er++) {
      var ecs = best.rows[er].cells;
      if (ecs.length === 1 && (' ' + ecs[0].className + ' ').indexOf(' empty-cell ') >= 0) continue;
      var arr = [];
      for (var ec = 0; ec < ecs.length; ec++) {
        arr.push('"' + (ecs[ec].textContent || '').replace(/[\\s\\u00a0]+/g, ' ').trim().replace(/"/g, '""') + '"');
      }
      out.push(arr.join(','));
    }
    if (out.length < 2) { toast('表格里还没有数据'); return; }
    var title = (document.title || '表格').replace(/[\\\\/:*?"<>|]/g, '').trim() || '表格';
    var now = new Date();
    var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var fname = title + '-' + now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + '.csv';
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'csv', name: fname, data: '\\ufeff' + out.join('\\r\\n') }));
      toast('已导出 ' + (out.length - 1) + ' 条记录');
    } else {
      toast('请在 App 内导出');
    }
  }
  if (!document.getElementById('skin-tools')) {
    var bar = document.createElement('div');
    bar.id = 'skin-tools';
    bar.className = 'skin-tools';
    var menu = document.createElement('div');
    menu.className = 'skin-tools-menu';
    var ACTS = [['font-', 'A−'], ['font+', 'A+'], ['dark', '夜'], ['csv', '导出'], ['reload', '↻']];
    for (var an = 0; an < ACTS.length; an++) {
      var ab = document.createElement('button');
      ab.type = 'button';
      ab.className = 'skin-tool';
      ab.setAttribute('data-act', ACTS[an][0]);
      ab.textContent = ACTS[an][1];
      if (ACTS[an][0] === 'dark') ab.id = 'skin-tool-dark';
      menu.appendChild(ab);
    }
    var tgl = document.createElement('button');
    tgl.type = 'button';
    tgl.className = 'skin-tool skin-tools-toggle';
    tgl.setAttribute('data-act', 'toggle');
    tgl.textContent = '⋯';
    bar.appendChild(menu);
    bar.appendChild(tgl);
    document.body.appendChild(bar);
  }
  document.body.style.paddingBottom = '84px';
  var fontIdx = parseInt(readStore('skin.font') || '1', 10);
  if (!(fontIdx >= 0 && fontIdx < FONT_LEVELS.length)) fontIdx = 1;
  applyFont(fontIdx);
  applyDark(readStore('skin.dark') === '1');
  var dkBtn = document.getElementById('skin-tool-dark');
  if (dkBtn && readStore('skin.dark') === '1') dkBtn.className += ' is-on';
  var toolsEl = document.getElementById('skin-tools');
  if (toolsEl && !toolsEl.getAttribute('data-skinbound')) {
    toolsEl.setAttribute('data-skinbound', '1');
    toolsEl.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.skin-tool') : null;
      if (!b) return;
      var act = b.getAttribute('data-act');
      if (act === 'toggle') {
        toolsEl.className = (' ' + toolsEl.className + ' ').indexOf(' is-open ') >= 0 ? 'skin-tools' : 'skin-tools is-open';
        return;
      }
      if (act === 'font-' || act === 'font+') {
        fontIdx = Math.max(0, Math.min(FONT_LEVELS.length - 1, fontIdx + (act === 'font+' ? 1 : -1)));
        applyFont(fontIdx);
        writeStore('skin.font', fontIdx);
        toast('字号 ' + Math.round(FONT_LEVELS[fontIdx] * 100) + '%');
      } else if (act === 'dark') {
        var on2 = document.documentElement.getAttribute('data-skindark') !== '1';
        applyDark(on2);
        writeStore('skin.dark', on2 ? '1' : '0');
        b.className = 'skin-tool' + (on2 ? ' is-on' : '');
      } else if (act === 'csv') {
        exportCsv();
      } else if (act === 'reload') {
        location.reload();
      }
    });
  }

  // 结构重排完成: 标记版本, 后续重复注入直接跳过
  document.documentElement.setAttribute('data-skinver', 'v3');
})();
true;
`;
}

/** 结构优化皮肤(工具条与深色模式两种档位都带) */
const INJECT_JS = buildInjectJs(SKIN_CSS + TOOLS_CSS + DARK_CSS);
/** 液态玻璃皮肤(结构优化 + 玻璃覆盖) */
const GLASS_INJECT_JS = buildInjectJs(SKIN_CSS + GLASS_SKIN_CSS + TOOLS_CSS + DARK_CSS);

/** 用引导页把登录会话 Cookie 写进 WebView 的 CookieStore, 再跳到目标页 */
function bootstrapHtml(cookie: string, targetUrl: string): string {
  const sets = cookie
    .split(/;\s*/)
    .filter((p) => p.includes('='))
    .map((p) => `document.cookie=${JSON.stringify(`${p}; path=/`)};`)
    .join('');
  return `<script>${sets}location.replace(${JSON.stringify(targetUrl)});</script>`;
}

/** 主站应用页面: 原站页面 + 样式注入 (WebView), 保留 App 外壳 */
export default function PortalPageScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'unspecified' ? 'light' : scheme];
  const router = useRouter();
  const { title, path } = useLocalSearchParams<{ title?: string; path?: string }>();
  const p = typeof path === 'string' ? path : '';
  const webref = useRef<WebView>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const [checking, setChecking] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [firstLoading, setFirstLoading] = useState(true);
  const [iframeKey, setIframeKey] = useState(0);
  // 注入档位: none=原样 / optimize=结构+样式 / glass=液态玻璃
  const injectMode = useInjectMode();

  const targetUrl = `${PORTAL_SITE}${p.startsWith('/') ? p : '/' + p}`;
  const injectJs =
    injectMode === 'none' ? '' : injectMode === 'glass' ? GLASS_INJECT_JS : INJECT_JS;
  // 引导页 source 固定, 避免重渲染触发 WebView 重载
  const bootSource = useMemo(
    () => ({ html: bootstrapHtml(getPortalCookie(), targetUrl), baseUrl: `${PORTAL_SITE}/` }),
    [targetUrl],
  );

  // 先用轻量请求检查会话是否有效 (原生用登录会话 Cookie; Web 由浏览器携带)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const h = await fetchPortalHtml(p);
        if (!alive) return;
        setNeedLogin(isLoginPage(h));
      } catch {
        if (alive) setLoadError('页面加载失败，请稍后重试');
      } finally {
        if (alive) setChecking(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [p]);

  const onNavChange = useCallback(
    (nav: WebViewNavigation) => {
      // 会话失效会被重定向回登录页
      if (nav.url.includes('loginp.aspx')) setNeedLogin(true);
    },
    [],
  );

  /** 页面内工具条「导出」: 把表格 CSV 写到缓存目录并调起系统分享 */
  const onWebMessage = useCallback((e: { nativeEvent: { data: string } }) => {
    let msg: { type?: string; name?: string; data?: string };
    try {
      msg = JSON.parse(e.nativeEvent.data) as typeof msg;
    } catch {
      return;
    }
    if (msg.type !== 'csv' || !msg.data) return;
    const csv = msg.data;
    const name = /\.csv$/i.test(msg.name || '') ? (msg.name as string) : `${msg.name || '表格'}.csv`;
    void (async () => {
      try {
        const uri = `${FileSystem.cacheDirectory}${name}`;
        await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
        if (!(await Sharing.isAvailableAsync())) {
          Alert.alert('导出失败', '当前设备不支持分享');
          return;
        }
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: '导出表格' });
      } catch {
        Alert.alert('导出失败', '请稍后重试');
      }
    })();
  }, []);

  /** Web 端: iframe 同源, 加载完注入同样的样式与 window.open 改写 */
  const onIframeLoad = useCallback(() => {
    setFirstLoading(false);
    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return;
      if (injectMode !== 'none' && !doc.getElementById('app-skin')) {
        const s = doc.createElement('style');
        s.id = 'app-skin';
        s.textContent =
          injectMode === 'glass'
            ? SKIN_CSS + GLASS_SKIN_CSS + TOOLS_CSS + DARK_CSS
            : SKIN_CSS + TOOLS_CSS + DARK_CSS;
        doc.head.appendChild(s);
      }
      // 同源 iframe 里也跑一次结构重排, 让 Web 预览与 App 内一致
      if (injectMode !== 'none' && injectJs) {
        try {
          const win = iframeRef.current?.contentWindow as unknown as { eval?: (code: string) => void } | null;
          win?.eval?.(injectJs);
        } catch {
          // 结构脚本失败时至少保留 CSS 皮肤
        }
      }
      iframeRef.current!.contentWindow!.open = (u: string | undefined) => {
        if (u) iframeRef.current!.contentWindow!.location.href = u;
        return null;
      };
      if (/loginp\.aspx/i.test(iframeRef.current!.contentWindow!.location.href)) setNeedLogin(true);
    } catch {
      // 跨域等异常忽略
    }
  }, [injectMode]);

  const reload = useCallback(() => {
    setNeedLogin(false);
    setLoadError(null);
    setFirstLoading(true);
    if (Platform.OS === 'web') setIframeKey((k) => k + 1);
    else webref.current?.reload();
  }, []);

  const body = () => {
    if (checking) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      );
    }
    if (needLogin) {
      return (
        <View style={[styles.center, { gap: Spacing.two, padding: Spacing.three }]}>
          <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>会话已失效，请到“主站”重新登录后再进入此页面。</Text>
          <Pressable onPress={() => router.navigate('/home')} style={[styles.loginBtn, { backgroundColor: colors.primary }]}>
            <GlassSurface radius={10} />
            <Text style={{ color: '#fff', fontSize: 14 }}>去主站登录</Text>
          </Pressable>
        </View>
      );
    }
    if (loadError) {
      return (
        <View style={[styles.center, { gap: Spacing.two, padding: Spacing.three }]}>
          <Text style={{ color: '#ef4444' }}>{loadError}</Text>
          <Pressable onPress={reload} style={[styles.loginBtn, { backgroundColor: colors.backgroundElement }]}>
            <GlassSurface radius={10} />
            <Text style={{ color: colors.text, fontSize: 14 }}>重试</Text>
          </Pressable>
        </View>
      );
    }
    if (Platform.OS === 'web') {
      // Web 预览: 走 Metro 同源代理 iframe (不做重点维护)
      return (
        <iframe
          key={`${iframeKey}-${injectMode}`}
          ref={iframeRef as never}
          src={`/timetable-proxy${p.startsWith('/') ? p : '/' + p}`}
          onLoad={onIframeLoad}
          style={{ width: '100%', height: '100%', border: 'none', backgroundColor: '#f2f4f8' }}
          title={title || 'portal'}
        />
      );
    }
    return (
      <WebView
        ref={webref}
        source={bootSource}
        injectedJavaScript={injectJs}
        injectedJavaScriptBeforeContentLoaded={POPUP_JS}
        injectedJavaScriptForMainFrameOnly={false}
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
        onNavigationStateChange={onNavChange}
        onMessage={onWebMessage}
        onLoadEnd={(e) => {
          // 引导页不算加载完成, 目标页(及其回发页)加载完才收起指示器
          const u: string = e.nativeEvent.url || '';
          if (u.includes('loginp.aspx')) setNeedLogin(true);
          if (p && u.includes(p)) setFirstLoading(false);
        }}
        setSupportMultipleWindows={false}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        domStorageEnabled
        javaScriptEnabled
        originWhitelist={['*']}
        style={{ backgroundColor: '#f2f4f8' }}
        renderError={() => (
          <View style={styles.center}>
            <Text style={{ color: colors.textSecondary }}>页面加载失败，请检查网络后重试</Text>
          </View>
        )}
      />
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={[styles.backBtn, { backgroundColor: colors.backgroundElement }]}>
          <GlassSurface radius={999} pill />
          <Text style={{ color: colors.text, fontSize: 14 }}>← 返回</Text>
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {title || '应用'}
        </Text>
        {/* 右侧占位与返回按钮等宽, 保证标题真正居中; 加载中显示指示器(不设刷新按钮) */}
        <View style={styles.headerSide}>
          {firstLoading && !checking ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </View>
      </View>
      <View style={styles.body}>{body()}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.two },
  backBtn: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, minWidth: 64, alignItems: 'center' },
  headerSide: { minWidth: 64, alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700', flex: 1, textAlign: 'center' },
  body: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loginBtn: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 22 },
});
