/** 手动编辑某一周已导入的课表: 增删改课程后覆盖写回同一周 */
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { GlassCard } from '@/components/glass/glass-surface';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PageBackdrop, usePageBackground } from '@/lib/appearance/background';
import { beijingNow, type Timetable } from '@/lib/timetable/timetable';
import { weekKeyOf, saveTimetableCache } from '@/lib/timetable/settings';
import { scheduleClassReminders } from '@/lib/reminders/notifications';
import { refreshWidgets } from '@/lib/widget/widget';
import { getScheduleSource } from '@/lib/timetable/schedule-source';
import {
  buildTimetableFromCourses,
  OCR_PERIODS,
  type OcrCourse,
} from '@/lib/timetable/timetable-ocr';
import { loadSemester, saveWeekTimetable, setCurrentWeek } from '@/lib/timetable/timetable-semester';

const DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

/** 课表结构 → 可编辑课程列表 */
function coursesFromTimetable(tt: Timetable): OcrCourse[] {
  const out: OcrCourse[] = [];
  for (const row of tt.rows) {
    row.days.forEach((list, day) => {
      list.forEach((c, i) => {
        out.push({
          id: `edit-${row.index}-${day}-${i}`,
          name: c.name,
          location: c.location,
          teacher: c.teacher,
          weeks: c.weeks ?? '',
          day,
          period: row.period,
        });
      });
    });
  }
  return out;
}

export default function TimetableEditScreen() {
  const colors = useTheme();
  const pageBg = usePageBackground(colors);
  const router = useRouter();
  const params = useLocalSearchParams<{ week?: string }>();
  const weekNo = Math.max(1, Number(params.week) || 1);

  const [courses, setCourses] = useState<OcrCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [makeCurrent, setMakeCurrent] = useState(false);

  useEffect(() => {
    void loadSemester().then((s) => {
      const tt = s.weeks.find((w) => w.week === weekNo)?.tt;
      setCourses(tt ? coursesFromTimetable(tt) : []);
      setMakeCurrent(s.currentWeek === weekNo);
      setLoading(false);
    });
  }, [weekNo]);

  const update = useCallback((id: string, patch: Partial<OcrCourse>) => {
    setCourses((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  const remove = useCallback((id: string) => {
    setCourses((list) => list.filter((c) => c.id !== id));
  }, []);

  const addBlank = useCallback(() => {
    setCourses((list) => [
      ...list,
      {
        id: `manual-${Date.now()}`,
        name: '',
        location: '',
        teacher: '',
        weeks: '1-18周',
        day: null,
        period: null,
      },
    ]);
  }, []);

  const onSave = useCallback(async () => {
    const valid = courses.filter((c) => c.name.trim() && c.day != null && c.period);
    if (!valid.length) {
      Alert.alert('还不能保存', '至少需要一门填好课程名、星期和节次的课');
      return;
    }
    const skipped = courses.length - valid.length;
    const run = async () => {
      setSaving(true);
      try {
        const tt = buildTimetableFromCourses(valid);
        let state = await saveWeekTimetable(weekNo, tt);
        if (makeCurrent && state.currentWeek !== weekNo) {
          state = await setCurrentWeek(weekNo);
        }
        if (getScheduleSource() === 'external' && state.currentWeek === weekNo) {
          await saveTimetableCache(tt, weekKeyOf(beijingNow())).catch(() => {});
          void scheduleClassReminders(tt).catch(() => {});
          void refreshWidgets().catch(() => {});
        }
        Alert.alert('已保存', `第 ${weekNo} 周已更新，共 ${valid.length} 门课程`, [
          { text: '完成', onPress: () => router.back() },
        ]);
      } finally {
        setSaving(false);
      }
    };
    if (skipped > 0) {
      Alert.alert('有课程没填完', `${skipped} 门缺少课程名/星期/节次，将被忽略。`, [
        { text: '返回修改', style: 'cancel' },
        { text: '仍然保存', onPress: () => void run() },
      ]);
      return;
    }
    await run();
  }, [courses, makeCurrent, router, weekNo]);

  const chipStyle = (active: boolean) => [
    styles.chip,
    {
      borderColor: active ? colors.primary : 'rgba(128,128,128,0.35)',
      backgroundColor: active ? 'rgba(37,99,235,0.12)' : 'transparent',
    },
  ];

  return (
    <View style={{ flex: 1 }}>
      <PageBackdrop />
      <SafeAreaView style={[styles.safe, { backgroundColor: pageBg }]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <Ionicons name="chevron-back" size={22} color={colors.text} />
            <Text style={{ color: colors.text, fontSize: 14 }}>返回</Text>
          </Pressable>
          <Text style={[styles.title, { color: colors.text }]}>编辑第 {weekNo} 周课表</Text>
          <View style={{ width: 64 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <GlassCard style={styles.card}>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>手动编辑课程</Text>
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              可修改课程名、教室、教师、周次，也可切换星期 / 节次；保存后覆盖写回「第 {weekNo} 周」。
            </Text>
            <Pressable
              onPress={addBlank}
              style={[styles.addBtn, { borderColor: 'rgba(128,128,128,0.35)', marginTop: 10 }]}>
              <Ionicons name="add" size={16} color={colors.primary} />
              <Text style={{ color: colors.primary, fontSize: 13 }}>添加一门课程</Text>
            </Pressable>
            <Pressable onPress={() => setMakeCurrent((v) => !v)} style={styles.switchRow}>
              <Ionicons
                name={makeCurrent ? 'checkbox' : 'square-outline'}
                size={19}
                color={makeCurrent ? colors.primary : colors.textSecondary}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 12.5 }}>保存后设为当前周</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 10.5, marginTop: 1 }}>
                  课表页 / 小组件 / 上课提醒立即使用这份课表
                </Text>
              </View>
            </Pressable>
          </GlassCard>

          {loading ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : courses.length === 0 ? (
            <GlassCard style={styles.card}>
              <Text style={{ color: colors.textSecondary, fontSize: 12.5, lineHeight: 19 }}>
                这一周还没有课表。点上面「添加一门课程」开始录入，或返回上一页重新导入。
              </Text>
            </GlassCard>
          ) : (
            <>
              <View style={styles.resultHead}>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>
                  共 {courses.length} 门
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 11 }}>点字段可直接修改</Text>
              </View>

              {courses.map((c) => (
                <GlassCard key={c.id} style={styles.courseCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TextInput
                      value={c.name}
                      onChangeText={(v) => update(c.id, { name: v })}
                      placeholder="课程名称"
                      placeholderTextColor={colors.textSecondary}
                      style={[styles.nameInput, { color: colors.text, borderColor: 'rgba(128,128,128,0.35)' }]}
                    />
                    <Pressable onPress={() => remove(c.id)} style={styles.delBtn}>
                      <Ionicons name="trash-outline" size={17} color="#ef4444" />
                    </Pressable>
                  </View>

                  <View style={styles.inputRow}>
                    <TextInput
                      value={c.location}
                      onChangeText={(v) => update(c.id, { location: v })}
                      placeholder="教室"
                      placeholderTextColor={colors.textSecondary}
                      style={[styles.smallInput, { color: colors.text, borderColor: 'rgba(128,128,128,0.35)' }]}
                    />
                    <TextInput
                      value={c.teacher}
                      onChangeText={(v) => update(c.id, { teacher: v })}
                      placeholder="教师"
                      placeholderTextColor={colors.textSecondary}
                      style={[styles.smallInput, { color: colors.text, borderColor: 'rgba(128,128,128,0.35)' }]}
                    />
                    <TextInput
                      value={c.weeks}
                      onChangeText={(v) => update(c.id, { weeks: v })}
                      placeholder="1-18周"
                      placeholderTextColor={colors.textSecondary}
                      style={[styles.smallInput, { color: colors.text, borderColor: 'rgba(128,128,128,0.35)' }]}
                    />
                  </View>

                  <View style={styles.chipRow}>
                    {DAY_LABELS.map((label, i) => (
                      <Pressable
                        key={label}
                        onPress={() => update(c.id, { day: c.day === i ? null : i })}
                        style={chipStyle(c.day === i)}>
                        <Text style={{ color: c.day === i ? colors.primary : colors.text, fontSize: 11.5 }}>
                          周{label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.chipRow}>
                    {OCR_PERIODS.map((p) => (
                      <Pressable
                        key={p}
                        onPress={() => update(c.id, { period: c.period === p ? null : p })}
                        style={chipStyle(c.period === p)}>
                        <Text style={{ color: c.period === p ? colors.primary : colors.text, fontSize: 11.5 }}>
                          {p === '中午' ? '中午' : `${p} 节`}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {(c.day == null || !c.period || !c.name.trim()) && (
                    <Text style={styles.missing}>
                      还差：{!c.name.trim() ? '课程名 ' : ''}
                      {c.day == null ? '星期 ' : ''}
                      {!c.period ? '节次' : ''}
                    </Text>
                  )}
                </GlassCard>
              ))}

              <Pressable onPress={addBlank} style={[styles.addBtn, { borderColor: 'rgba(128,128,128,0.35)' }]}>
                <Ionicons name="add" size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 13 }}>再添加一门</Text>
              </Pressable>

              <Pressable
                onPress={() => void onSave()}
                disabled={saving}
                style={[styles.importBtn, { opacity: saving ? 0.6 : 1 }]}>
                {saving && <ActivityIndicator size="small" color="#fff" />}
                <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800' }}>
                  {saving ? '正在保存…' : '保存修改'}
                </Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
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
  card: { borderRadius: 14, padding: 14 },
  hint: { fontSize: 11.5, lineHeight: 18, marginTop: 6 },
  resultHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  courseCard: { borderRadius: 14, padding: 12, gap: 8 },
  nameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13.5,
    fontWeight: '700',
  },
  delBtn: { padding: 6 },
  inputRow: { flexDirection: 'row', gap: 8 },
  smallInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 7,
    fontSize: 12,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  missing: { color: '#d97706', fontSize: 10.5 },
  addBtn: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  importBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
