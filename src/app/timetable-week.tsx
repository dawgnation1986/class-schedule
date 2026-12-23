/** 某一周的课表: 预览 / 导入 / 设为当前周 / 清空 / 删除 */
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { GlassCard } from '@/components/glass/glass-surface';
import { TimetablePreview } from '@/components/timetable/timetable-preview';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PageBackdrop, usePageBackground } from '@/lib/appearance/background';
import { useScheduleSource } from '@/hooks/use-schedule-source';
import { beijingNow } from '@/lib/timetable/timetable';
import {
  courseCountOf,
  currentWeekTimetable,
  loadSemester,
  removeWeek,
  saveWeekTimetable,
  setCurrentWeek,
  type SemesterTimetable,
} from '@/lib/timetable/timetable-semester';
import { clearTimetableCache, saveTimetableCache, weekKeyOf } from '@/lib/timetable/settings';
import { scheduleClassReminders } from '@/lib/reminders/notifications';
import { refreshWidgets } from '@/lib/widget/widget';

/** 时间戳 → 9月12日 14:05 */
function shortTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

export default function TimetableWeekScreen() {
  const colors = useTheme();
  const pageBg = usePageBackground(colors);
  const router = useRouter();
  const source = useScheduleSource();
  const params = useLocalSearchParams<{ week?: string }>();
  const week = Math.max(1, Number(params.week) || 1);

  const [semester, setSemester] = useState<SemesterTimetable | null>(null);
  const [loaded, setLoaded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void loadSemester().then((s) => {
        if (!alive) return;
        setSemester(s);
        setLoaded(true);
      });
      return () => {
        alive = false;
      };
    }, []),
  );

  const external = source === 'external';
  const entry = semester?.weeks.find((w) => w.week === week) ?? null;
  const tt = entry?.tt ?? null;
  const isCurrent = semester?.currentWeek === week;
  const courseCount = courseCountOf(tt);

  /** 当前周同步到小组件/提醒(仅外置课表生效时) */
  const applyRuntime = useCallback(
    (state: SemesterTimetable) => {
      if (!external) return;
      const current = currentWeekTimetable(state);
      if (current) {
        void saveTimetableCache(current, weekKeyOf(beijingNow())).catch(() => {});
        void scheduleClassReminders(current).catch(() => {});
      } else {
        void clearTimetableCache();
      }
      void refreshWidgets().catch(() => {});
    },
    [external],
  );

  const goImport = useCallback(() => {
    router.push(`/timetable-ocr?week=${week}` as never);
  }, [router, week]);

  /** 手动编辑这一周已导入的课表 */
  const goEdit = useCallback(() => {
    router.push(`/timetable-edit?week=${week}` as never);
  }, [router, week]);

  const makeCurrent = useCallback(() => {
    void setCurrentWeek(week).then((s) => {
      setSemester(s);
      applyRuntime(s);
    });
  }, [applyRuntime, week]);

  const clearWeek = useCallback(() => {
    Alert.alert('清空这一周', `删除第 ${week} 周已导入的课表？其他周不受影响。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => {
          void saveWeekTimetable(week, null).then((s) => {
            setSemester(s);
            if (external) applyRuntime(s);
          });
        },
      },
    ]);
  }, [applyRuntime, external, week]);

  const deleteWeek = useCallback(() => {
    Alert.alert('删除这一周', `删除第 ${week} 周？已导入的课表也会一起删除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void removeWeek(week).then((s) => {
            setSemester(s);
            applyRuntime(s);
            router.back();
          });
        },
      },
    ]);
  }, [applyRuntime, router, week]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: pageBg }]} edges={['top']}>
      <PageBackdrop />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 16 }}>返回</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>第 {week} 周</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GlassCard style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(37,99,235,0.14)',
              }}>
              <Ionicons name="calendar-number-outline" size={19} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>第 {week} 周</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11.5, marginTop: 2 }}>
                {!loaded
                  ? '读取中…'
                  : tt
                    ? `已导入 ${courseCount} 门课 · ${shortTime(entry?.at ?? 0)}`
                    : '这一周还没有课表'}
              </Text>
            </View>
            {isCurrent ? (
              <View style={styles.currentBadge}>
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>当前周</Text>
              </View>
            ) : (
              <Pressable onPress={makeCurrent} style={[styles.setBtn, { borderColor: 'rgba(37,99,235,0.5)' }]}>
                <Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: '700' }}>设为当前周</Text>
              </Pressable>
            )}
          </View>
          {!loaded && <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 10 }} />}
        </GlassCard>

        <GlassCard style={[styles.card, { paddingHorizontal: 10 }]}>
          <View style={{ paddingHorizontal: 4, paddingBottom: 6 }}>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>
              课表预览{courseCount ? ` · ${courseCount} 门课` : ''}
            </Text>
          </View>
          {tt ? (
            <TimetablePreview tt={tt} />
          ) : (
            loaded && (
              <View style={{ alignItems: 'center', paddingVertical: 26, gap: 7 }}>
                <Ionicons name="calendar-outline" size={28} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, fontSize: 12.5, textAlign: 'center', lineHeight: 19 }}>
                  第 {week} 周还没有课表{'\n'}点下面的按钮识别图片或导入数据文件
                </Text>
              </View>
            )
          )}
        </GlassCard>

        <Pressable
          onPress={goImport}
          style={{
            borderRadius: 12,
            backgroundColor: '#2563EB',
            paddingVertical: 13,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}>
          <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
          <Text style={{ color: '#fff', fontSize: 14, fontWeight: '800' }}>
            {tt ? '重新导入这一周' : '导入这一周的课表'}
          </Text>
        </Pressable>

        {!!tt && (
          <Pressable
            onPress={goEdit}
            style={{
              borderRadius: 12,
              borderWidth: 1,
              borderColor: 'rgba(37,99,235,0.45)',
              paddingVertical: 12,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}>
            <Ionicons name="create-outline" size={18} color={colors.primary} />
            <Text style={{ color: colors.primary, fontSize: 14, fontWeight: '800' }}>
              手动编辑这一周的课程
            </Text>
          </Pressable>
        )}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          {!isCurrent && (
            <GlassCard radius={12} style={styles.action} onPress={makeCurrent}>
              <Ionicons name="checkmark-circle-outline" size={18} color="#16a34a" />
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>设为当前周</Text>
            </GlassCard>
          )}
          {!!tt && (
            <GlassCard radius={12} style={styles.action} onPress={clearWeek}>
              <Ionicons name="trash-bin-outline" size={18} color="#d97706" />
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>清空本周课表</Text>
            </GlassCard>
          )}
        </View>

        <GlassCard radius={12} style={styles.clearRow} onPress={deleteWeek}>
          <Ionicons name="trash-outline" size={17} color="#ef4444" />
          <Text style={{ color: '#ef4444', fontSize: 13, fontWeight: '600' }}>删除这一周</Text>
        </GlassCard>

        <Text style={{ color: colors.textSecondary, fontSize: 11, lineHeight: 17, textAlign: 'center' }}>
          课表页、桌面小组件和上课提醒只使用「当前周」的课表。{'\n'}
          导入的文件支持图片识别、JSON / TXT / CSV 或直接粘贴文本。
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
  currentBadge: {
    borderRadius: 7,
    paddingVertical: 4,
    paddingHorizontal: 9,
    backgroundColor: '#2563EB',
  },
  setBtn: { borderWidth: 1, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 9 },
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
