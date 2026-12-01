/** 课表数据设置: 开关切换内置(教务系统)/外置(导入)课表, 并预览当前来源的整周课表 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { GlassSurface } from '@/components/glass-surface';
import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { PageBackdrop, usePageBackground } from '@/lib/background';
import { useScheduleSource } from '@/hooks/use-schedule-source';
import { setScheduleSource } from '@/lib/schedule-source';
import { beijingNow, type Timetable } from '@/lib/timetable';
import {
  clearImportedTimetable,
  loadImportedTimetable,
  type ImportedTimetable,
} from '@/lib/timetable-ocr';
import { loadTimetableCache, weekKeyOf } from '@/lib/settings';
import { scheduleClassReminders } from '@/lib/notifications';
import { refreshWidgets } from '@/lib/widget';
import { WEEK_LABELS } from '@/lib/timetable-data';

const DAY_COLS = WEEK_LABELS;
const CELL_W = 88;

/** 时间戳 → 9月12日 14:05 */
function shortTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

export default function TimetableSourceScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'unspecified' ? 'light' : scheme];
  const pageBg = usePageBackground(colors);
  const router = useRouter();
  const source = useScheduleSource();

  const [imported, setImported] = useState<ImportedTimetable | null>(null);
  const [cache, setCache] = useState<{ weekKey: string; tt: Timetable } | null>(null);
  const [loaded, setLoaded] = useState(false);

  // 每次回到本页都重新读取, 导入 / 清除后预览立即更新
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const imp = await loadImportedTimetable();
        const c = await loadTimetableCache();
        if (!alive) return;
        setImported(imp);
        setCache(c);
        setLoaded(true);
      })();
      return () => {
        alive = false;
      };
    }, []),
  );

  const external = source === 'external';
  const tt = external ? imported?.tt ?? null : cache?.tt ?? null;
  const from = external
    ? imported
      ? '外置课表（导入）'
      : '外置课表（还没有数据）'
    : cache
      ? cache.weekKey === weekKeyOf(beijingNow())
        ? '内置课表（本周缓存）'
        : '内置课表（上次缓存）'
      : '内置课表（还没有缓存）';
  const courseCount = tt
    ? tt.rows.reduce((n, r) => n + r.days.reduce((m, list) => m + list.filter((c) => c.name).length, 0), 0)
    : 0;

  const toggle = useCallback(
    (next: boolean) => {
      setScheduleSource(next ? 'external' : 'builtin');
      const target = next ? imported?.tt : cache?.tt;
      if (target) void scheduleClassReminders(target).catch(() => {});
      void refreshWidgets().catch(() => {});
    },
    [imported, cache],
  );

  const clearImported = useCallback(() => {
    Alert.alert('清除外部课表', '删除已导入的课表，并切回内置课表？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清除',
        style: 'destructive',
        onPress: () => {
          void clearImportedTimetable().then(() => {
            setImported(null);
            setScheduleSource('builtin');
            void refreshWidgets().catch(() => {});
          });
        },
      },
    ]);
  }, []);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: pageBg }]} edges={['top']}>
      <PageBackdrop />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 16 }}>返回</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>课表数据设置</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 数据源开关: 内置(教务系统) / 外置(导入) */}
        <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
          <GlassSurface radius={14} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(37,99,235,0.14)',
              }}>
              <Ionicons name="swap-horizontal" size={19} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>使用外置课表</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11.5, marginTop: 2 }}>
                {external ? '已开启 · 课表、小组件与提醒都用导入的课表' : '关闭时使用教务系统内置课表'}
              </Text>
            </View>
            <Switch
              value={external}
              onValueChange={toggle}
              trackColor={{ false: 'rgba(120,120,128,0.35)', true: '#2563EB' }}
              thumbColor="#ffffff"
            />
          </View>

          <View
            style={{
              marginTop: 12,
              paddingTop: 10,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: 'rgba(128,128,128,0.28)',
              gap: 4,
            }}>
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
              当前数据源：{from}
            </Text>
            {external && imported && (
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                导入时间：{shortTime(imported.at)} · 共 {courseCount} 门课
              </Text>
            )}
            {external && !imported && (
              <Pressable
                onPress={() => router.push('/timetable-ocr' as never)}
                style={[styles.warnRow, { borderColor: 'rgba(234,179,8,0.55)' }]}>
                <Ionicons name="alert-circle-outline" size={16} color="#d97706" />
                <Text style={{ flex: 1, color: '#b45309', fontSize: 12 }}>
                  还没有导入外部课表，点这里去导入
                </Text>
                <Ionicons name="chevron-forward" size={14} color="#b45309" />
              </Pressable>
            )}
          </View>
        </View>

        {/* 课表预览: 当前数据源的整周课表 */}
        <View style={[styles.card, { backgroundColor: colors.backgroundElement, paddingHorizontal: 10 }]}>
          <GlassSurface radius={14} />
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, paddingBottom: 6 }}>
            <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' }}>
              课表预览{courseCount ? ` · ${courseCount} 门课` : ''}
            </Text>
            {!loaded && <ActivityIndicator size="small" color={colors.primary} />}
          </View>

          {tt ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ paddingBottom: 6 }}>
                <View style={{ flexDirection: 'row' }}>
                  <View style={[styles.cell, styles.headCell, { width: 44 }]}>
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
                    <View style={[styles.cell, { width: 44, justifyContent: 'center' }]}>
                      <Text style={{ color: colors.textSecondary, fontSize: 10 }}>{row.period}</Text>
                    </View>
                    {row.days.map((list, i) => (
                      <View key={i} style={styles.cell}>
                        {list
                          .filter((c) => c.name)
                          .map((c, k) => (
                            <View key={k} style={{ marginBottom: 2 }}>
                              <Text style={{ color: colors.text, fontSize: 10.5 }} numberOfLines={2}>
                                {c.name}
                              </Text>
                              {!!c.location && (
                                <Text style={{ color: colors.textSecondary, fontSize: 9.5 }} numberOfLines={1}>
                                  @{c.location}
                                </Text>
                              )}
                            </View>
                          ))}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          ) : (
            loaded && (
              <View style={{ alignItems: 'center', paddingVertical: 22, gap: 6 }}>
                <Ionicons name="calendar-outline" size={26} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, fontSize: 12.5, textAlign: 'center', lineHeight: 19 }}>
                  {external
                    ? '还没有外部课表\n先导入图片或数据文件，再打开上面的开关'
                    : '还没有内置课表缓存\n打开课表页刷新一次即可预览'}
                </Text>
              </View>
            )
          )}
        </View>

        {/* 快捷操作 */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            onPress={() => router.push('/timetable-ocr' as never)}
            style={[styles.action, { backgroundColor: colors.backgroundElement }]}>
            <GlassSurface radius={12} />
            <Ionicons name="cloud-upload-outline" size={19} color={colors.primary} />
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>导入外部课表</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/timetable-export' as never)}
            style={[styles.action, { backgroundColor: colors.backgroundElement }]}>
            <GlassSurface radius={12} />
            <Ionicons name="download-outline" size={19} color={colors.primary} />
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>导出课表</Text>
          </Pressable>
        </View>

        {imported && (
          <Pressable
            onPress={clearImported}
            style={[styles.clearRow, { backgroundColor: colors.backgroundElement }]}>
            <GlassSurface radius={12} />
            <Ionicons name="trash-outline" size={17} color="#ef4444" />
            <Text style={{ color: '#ef4444', fontSize: 13, fontWeight: '600' }}>清除外部课表</Text>
          </Pressable>
        )}

        <Text style={{ color: colors.textSecondary, fontSize: 11, lineHeight: 17, textAlign: 'center' }}>
          开关控制课表来源：关闭用教务系统课表，开启用导入的课表。{'\n'}
          数据源与导入的课表都会跟随「云端备份」同步到其他设备。
        </Text>
      </ScrollView>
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
  cell: {
    width: CELL_W,
    minHeight: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,128,128,0.28)',
    padding: 3,
  },
  headCell: { minHeight: 24, justifyContent: 'center', alignItems: 'center' },
  headText: { fontSize: 10.5, fontWeight: '700' },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 7,
    paddingHorizontal: 9,
    marginTop: 6,
  },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 13,
    overflow: 'hidden',
  },
  clearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 12,
    overflow: 'hidden',
  },
});
