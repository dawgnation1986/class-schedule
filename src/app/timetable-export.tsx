/** 导出课表: JSON / TXT / CSV / Excel / 图片 / PPT / 系统日历 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

import { GlassSurface } from '@/components/glass-surface';
import { SuperGlassPill } from '@/components/super-glass';
import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { PageBackdrop, usePageBackground } from '@/lib/background';
import { loadSettings, loadTimetableCache, weekKeyOf } from '@/lib/settings';
import { beijingNow, type Timetable } from '@/lib/timetable';
import { loadImportedTimetable } from '@/lib/timetable-ocr';
import { getScheduleSource } from '@/lib/schedule-source';
import { fmtDateOnly, WEEK_LABELS } from '@/lib/timetable-data';
import { exportTimetableAs, type ExportFormat } from '@/lib/timetable-export';

const DAY_COLS = WEEK_LABELS;
const CELL_W = 86;

const FORMATS: { key: ExportFormat | 'image'; label: string; icon: string; desc: string }[] = [
  { key: 'json', label: 'JSON', icon: 'code-slash-outline', desc: '完整数据，可再导入' },
  { key: 'txt', label: 'TXT', icon: 'document-text-outline', desc: '纯文本，直接看' },
  { key: 'xlsx', label: 'Excel', icon: 'grid-outline', desc: '.xlsx 表格' },
  { key: 'csv', label: 'CSV', icon: 'list-outline', desc: '通用表格' },
  { key: 'image', label: '图片', icon: 'image-outline', desc: 'PNG 长图' },
  { key: 'ppt', label: 'PPT', icon: 'easel-outline', desc: '.pptx 演示' },
  { key: 'ics', label: '日历', icon: 'calendar-outline', desc: '.ics 导入日历' },
];

export default function TimetableExportScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'unspecified' ? 'light' : scheme];
  const pageBg = usePageBackground(colors);
  const router = useRouter();

  const [tt, setTt] = useState<Timetable | null>(null);
  const [className, setClassName] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const shotRef = useRef<View>(null);

  useEffect(() => {
    void (async () => {
      const settings = await loadSettings();
      setClassName(settings?.bjLabel ?? '');
      const external = getScheduleSource() === 'external';
      const imp = await loadImportedTimetable();
      if (external && imp) {
        setTt(imp.tt);
        setFrom('外部课表');
        return;
      }
      const cache = await loadTimetableCache();
      if (cache && cache.weekKey === weekKeyOf(beijingNow())) {
        setTt(cache.tt);
        setFrom('内置课表（本周缓存）');
        return;
      }
      if (imp) {
        setTt(imp.tt);
        setFrom('外部课表');
        return;
      }
      if (cache) {
        setTt(cache.tt);
        setFrom('内置课表（上次缓存）');
      }
    })();
  }, []);

  const courseCount = tt
    ? tt.rows.reduce((n, r) => n + r.days.reduce((m, list) => m + list.filter((c) => c.name).length, 0), 0)
    : 0;

  const doExport = useCallback(
    async (format: ExportFormat) => {
      if (!tt) {
        Alert.alert('提示', '还没有课表数据，先去课表页刷新一次');
        return;
      }
      setBusy(format);
      const r = await exportTimetableAs(tt, format, { className, at: new Date() });
      setBusy(null);
      if (!r.ok) Alert.alert('导出失败', r.error);
    },
    [tt, className],
  );

  const shareImage = useCallback(async () => {
    if (!tt || !shotRef.current) return;
    setBusy('image');
    try {
      const uri = await captureRef(shotRef, { format: 'png', quality: 1 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: '导出课表图片' });
      } else {
        Alert.alert('导出失败', '当前设备不支持分享');
      }
    } catch {
      Alert.alert('导出失败', '生成图片失败，请重试');
    } finally {
      setBusy(null);
    }
  }, [tt]);

  const onPress = useCallback(
    (key: ExportFormat | 'image') => {
      if (key === 'image') void shareImage();
      else void doExport(key);
    },
    [doExport, shareImage],
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: pageBg }]} edges={['top']}>
      <PageBackdrop />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <SuperGlassPill height={24} />
          <Ionicons name="arrow-back" size={22} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 16 }}>返回</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>导出课表</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
          <GlassSurface radius={14} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>
                {className || '当前课表'} · {courseCount} 门课
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 3 }}>
                {from ? `数据来源：${from}` : '还没有可导出的课表'} · 导出后可发送到微信 / QQ / 文件
              </Text>
            </View>
            <Ionicons name="share-outline" size={20} color={colors.primary} />
          </View>
        </View>

        {tt && (
          <View style={[styles.card, { backgroundColor: colors.backgroundElement, paddingHorizontal: 8 }]}>
            <GlassSurface radius={14} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ paddingVertical: 6 }}>
                <View style={{ flexDirection: 'row' }}>
                  <View style={[styles.cell, styles.headCell, { width: 46 }]}>
                    <Text style={[styles.headText, { color: colors.textSecondary }]}>节次</Text>
                  </View>
                  {DAY_COLS.map((d) => (
                    <View key={d} style={[styles.cell, styles.headCell]}>
                      <Text style={[styles.headText, { color: colors.textSecondary }]}>{d}</Text>
                    </View>
                  ))}
                </View>
                {tt.rows.map((row) => (
                  <View key={row.index} style={{ flexDirection: 'row' }}>
                    <View style={[styles.cell, { width: 46, justifyContent: 'center' }]}>
                      <Text style={{ color: colors.textSecondary, fontSize: 10 }}>{row.period}</Text>
                    </View>
                    {row.days.map((list, i) => (
                      <View key={i} style={styles.cell}>
                        {list
                          .filter((c) => c.name)
                          .map((c, k) => (
                            <Text key={k} style={{ color: colors.text, fontSize: 10.5 }} numberOfLines={2}>
                              {c.name}
                            </Text>
                          ))}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {FORMATS.map((f) => (
            <Pressable
              key={f.key}
              onPress={() => onPress(f.key)}
              disabled={!!busy || !tt}
              style={[
                styles.fmtCard,
                {
                  backgroundColor: colors.backgroundElement,
                  opacity: !tt ? 0.5 : 1,
                  borderColor: 'rgba(128,128,128,0.22)',
                },
              ]}>
              <GlassSurface radius={12} />
              {busy === f.key ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name={f.icon as never} size={20} color={colors.primary} />
              )}
              <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '700' }}>{f.label}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 10.5, textAlign: 'center' }}>{f.desc}</Text>
            </Pressable>
          ))}
        </View>

        <Pressable
          onPress={() => router.push('/timetable-ocr' as never)}
          style={[styles.linkRow, { backgroundColor: colors.backgroundElement }]}>
          <GlassSurface radius={12} />
          <Ionicons name="cloud-upload-outline" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '700' }}>导入外部课表</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 11 }}>
              图片识别，或导入 JSON / TXT / CSV，页内附数据格式规则
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
        </Pressable>

        <Text style={{ color: colors.textSecondary, fontSize: 11, lineHeight: 17, textAlign: 'center' }}>
          Excel / PPT 由 App 直接生成，不联网；图片为整周课表长图。{'\n'}
          所有文件都会先存到缓存目录，再交给系统分享面板。
        </Text>
      </ScrollView>

      {/* 离屏整周课表: 仅用于生成 PNG 长图 */}
      {tt && (
        <View ref={shotRef} collapsable={false} style={styles.shot}>
          <Text style={styles.shotTitle}>{className ? `${className} · 周课表` : '周课表'}</Text>
          <Text style={styles.shotSub}>{fmtDateOnly(new Date())} · 共 {courseCount} 门课</Text>
          <View style={{ flexDirection: 'row' }}>
            <View style={[styles.shotCell, styles.shotHead, { width: 46 }]}>
              <Text style={styles.shotHeadText}>节次</Text>
            </View>
            {DAY_COLS.map((d) => (
              <View key={d} style={[styles.shotCell, styles.shotHead]}>
                <Text style={styles.shotHeadText}>{d}</Text>
              </View>
            ))}
          </View>
          {tt.rows.map((row) => (
            <View key={row.index} style={{ flexDirection: 'row' }}>
              <View style={[styles.shotCell, styles.shotPin]}>
                <Text style={{ fontSize: 10.5, color: '#374151' }}>{row.period}</Text>
              </View>
              {row.days.map((list, i) => (
                <View key={i} style={styles.shotCell}>
                  {list
                    .filter((c) => c.name)
                    .map((c, k) => (
                      <View key={k} style={{ marginBottom: 4 }}>
                        <Text style={styles.shotCourseName} numberOfLines={3}>
                          {c.name}
                        </Text>
                        {!!c.location && <Text style={styles.shotMeta}>@{c.location}</Text>}
                        {!!c.teacher && <Text style={styles.shotMeta}>{c.teacher}</Text>}
                        {!!c.weeks && <Text style={[styles.shotMeta, { color: '#2563eb' }]}>{c.weeks}</Text>}
                      </View>
                    ))}
                </View>
              ))}
            </View>
          ))}
          <Text style={styles.shotFoot}>来自班级课表</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, width: 64 },
  title: { fontSize: 17, fontWeight: '800' },
  content: { padding: Spacing.three, gap: 12, paddingBottom: 48 },
  card: { borderRadius: 14, padding: 14, overflow: 'hidden' },
  cell: { width: CELL_W, minHeight: 40, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(128,128,128,0.28)', padding: 3 },
  headCell: { minHeight: 24, justifyContent: 'center', alignItems: 'center' },
  headText: { fontSize: 10.5, fontWeight: '700' },
  fmtCard: {
    width: '30.5%',
    minWidth: 96,
    flexGrow: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    padding: 12,
    overflow: 'hidden',
  },
  shot: {
    position: 'absolute',
    left: -10000,
    top: 0,
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  shotTitle: { fontSize: 17, fontWeight: '800', color: '#111827', textAlign: 'center' },
  shotSub: { fontSize: 12, color: '#6b7280', textAlign: 'center', marginTop: 2, marginBottom: 8 },
  shotCell: {
    width: CELL_W,
    minHeight: 62,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,128,128,0.4)',
    padding: 4,
  },
  shotHead: { minHeight: 28, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f3f4f6' },
  shotHeadText: { fontSize: 11, fontWeight: '700', color: '#374151' },
  shotPin: { width: 46, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f3f4f6' },
  shotCourseName: { fontSize: 11, fontWeight: '600', color: '#111827' },
  shotMeta: { fontSize: 10, color: '#6b7280' },
  shotFoot: { fontSize: 10, color: '#9ca3af', textAlign: 'center', marginTop: 8 },
});
