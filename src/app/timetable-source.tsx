/** 课表数据设置: 开关切换内置(教务系统)/外置(导入)课表, 外置课表按学期分周管理 */
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { GlassCard } from '@/components/glass/glass-surface';
import { TimetablePreview } from '@/components/timetable/timetable-preview';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PageBackdrop, usePageBackground } from '@/lib/appearance/background';
import { useScheduleSource } from '@/hooks/use-schedule-source';
import { setScheduleSource } from '@/lib/timetable/schedule-source';
import { beijingNow, type Timetable } from '@/lib/timetable/timetable';
import {
  addWeek,
  clearSemester,
  courseCountOf,
  currentWeekTimetable,
  generateWeeks,
  loadSemester,
  missingWeeks,
  removeWeek,
  saveWeekTimetable,
  setCurrentWeek,
  type SemesterTimetable,
} from '@/lib/timetable/timetable-semester';
import { loadTimetableCache, saveTimetableCache, weekKeyOf } from '@/lib/timetable/settings';
import { scheduleClassReminders } from '@/lib/reminders/notifications';
import { refreshWidgets } from '@/lib/widget/widget';

/** 时间戳 → 9月12日 14:05 */
function shortTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

export default function TimetableSourceScreen() {
  const colors = useTheme();
  const pageBg = usePageBackground(colors);
  const router = useRouter();
  const source = useScheduleSource();

  const [semester, setSemester] = useState<SemesterTimetable | null>(null);
  const [cache, setCache] = useState<{ weekKey: string; tt: Timetable } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  const [genText, setGenText] = useState('18');
  // 批量管理: 勾选多个周次后统一删除/清空
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);

  // 每次回到本页都重新读取, 导入 / 删除后列表与预览立即更新
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const sem = await loadSemester();
        const c = await loadTimetableCache();
        if (!alive) return;
        setSemester(sem);
        setCache(c);
        setLoaded(true);
        setSelectMode(false);
        setSelected([]);
      })();
      return () => {
        alive = false;
      };
    }, []),
  );

  const external = source === 'external';
  const weeks = semester?.weeks ?? [];
  const currentWeek = semester?.currentWeek ?? 1;
  const externalTt = semester ? currentWeekTimetable(semester) : null;
  const tt = external ? externalTt : cache?.tt ?? null;
  const from = external
    ? externalTt
      ? `外置课表（第 ${currentWeek} 周）`
      : `外置课表（第 ${currentWeek} 周 · 还没有课表）`
    : cache
      ? cache.weekKey === weekKeyOf(beijingNow())
        ? '内置课表（本周缓存）'
        : '内置课表（上次缓存）'
      : '内置课表（还没有缓存）';
  const courseCount = courseCountOf(tt);

  /** 当前周同步到小组件/提醒(仅外置课表生效时) */
  const applyRuntime = useCallback(
    (state: SemesterTimetable, active: boolean) => {
      if (!active) return;
      const current = currentWeekTimetable(state);
      if (current) {
        void saveTimetableCache(current, weekKeyOf(beijingNow())).catch(() => {});
        void scheduleClassReminders(current).catch(() => {});
      }
      void refreshWidgets().catch(() => {});
    },
    [],
  );

  const toggle = useCallback(
    (next: boolean) => {
      setScheduleSource(next ? 'external' : 'builtin');
      if (next) {
        void (async () => {
          const s = semester ?? (await loadSemester());
          const target = currentWeekTimetable(s);
          if (target) {
            await saveTimetableCache(target, weekKeyOf(beijingNow())).catch(() => {});
            void scheduleClassReminders(target).catch(() => {});
          }
          void refreshWidgets().catch(() => {});
        })();
      } else {
        void refreshWidgets().catch(() => {});
      }
    },
    [semester],
  );

  const onAddWeek = useCallback(() => {
    void addWeek().then(setSemester);
  }, []);

  const onGenerate = useCallback(() => {
    const n = Number(genText);
    if (!Number.isFinite(n) || n < 1 || n > 60) {
      Alert.alert('周数不对', '请输入 1 - 60 之间的学期总周数');
      return;
    }
    void generateWeeks(n).then((s) => {
      setSemester(s);
      setGenOpen(false);
    });
  }, [genText]);

  const setAsCurrent = useCallback(
    (week: number) => {
      void setCurrentWeek(week).then((s) => {
        setSemester(s);
        applyRuntime(s, external);
      });
    },
    [applyRuntime, external],
  );

  /** 删除单周(列表页直接操作, 不用进详情) */
  const confirmRemoveWeek = useCallback(
    (week: number) => {
      Alert.alert(`删除第 ${week} 周`, '这一周已导入的课表会一起删除，确定？', [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void removeWeek(week).then((s) => {
              setSemester(s);
              setSelected((list) => list.filter((n) => n !== week));
              applyRuntime(s, external);
            });
          },
        },
      ]);
    },
    [applyRuntime, external],
  );

  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelected([]);
  }, []);

  const toggleSelect = useCallback((week: number) => {
    setSelected((list) => (list.includes(week) ? list.filter((n) => n !== week) : [...list, week]));
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelected((list) => (list.length === weeks.length ? [] : weeks.map((w) => w.week)));
  }, [weeks]);

  /** 批量清空所选周的课表(保留周次) */
  const batchClear = useCallback(() => {
    if (!selected.length) return;
    Alert.alert(`清空所选 ${selected.length} 周的课表`, '周次会保留，只清空课表内容。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            for (const week of selected) await saveWeekTimetable(week, null);
            const s = await loadSemester();
            setSemester(s);
            exitSelect();
            applyRuntime(s, external);
          })();
        },
      },
    ]);
  }, [applyRuntime, exitSelect, external, selected]);

  /** 批量删除所选周(周次和课表一起删除) */
  const batchRemove = useCallback(() => {
    if (!selected.length) return;
    Alert.alert(`删除所选 ${selected.length} 周`, '周次和已导入的课表都会删除。', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            for (const week of selected) await removeWeek(week);
            const s = await loadSemester();
            setSemester(s);
            exitSelect();
            applyRuntime(s, external);
          })();
        },
      },
    ]);
  }, [applyRuntime, exitSelect, external, selected]);

  /** 快捷导入: 还没有周次时自动先加第 1 周 */
  const importCurrent = useCallback(async () => {
    let s = semester ?? (await loadSemester());
    if (!s.weeks.length) s = await addWeek();
    setSemester(s);
    router.push(`/timetable-ocr?week=${s.currentWeek}` as never);
  }, [semester, router]);

  const clearAll = useCallback(() => {
    Alert.alert('清除所有外部课表', '删除全部周次和已导入的课表，并切回内置课表？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清除',
        style: 'destructive',
        onPress: () => {
          void clearSemester().then((s) => {
            setSemester(s);
            setScheduleSource('builtin');
            void refreshWidgets().catch(() => {});
          });
        },
      },
    ]);
  }, []);

  /** 返回前检查还有哪些周没导入 */
  const leave = useCallback(() => {
    const missing = semester ? missingWeeks(semester) : [];
    if (missing.length) {
      const names = missing.slice(0, 6).map((w) => `第 ${w} 周`).join('、');
      Alert.alert(
        '还有周次没导入',
        `${names}${missing.length > 6 ? ` 等 ${missing.length} 周` : ''}还没有课表，确定先离开？`,
        [
          { text: '继续编辑', style: 'cancel' },
          { text: '仍要返回', onPress: () => router.back() },
        ],
      );
      return;
    }
    router.back();
  }, [router, semester]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: pageBg }]} edges={['top']}>
      <PageBackdrop />
      <View style={styles.header}>
        <Pressable onPress={leave} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 16 }}>返回</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>课表数据设置</Text>
        <Pressable onPress={leave} style={[styles.backBtn, { justifyContent: 'flex-end' }]}>
          <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '700' }}>完成</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 数据源开关: 内置(教务系统) / 外置(导入) */}
        <GlassCard style={styles.card}>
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
                {external ? '已开启 · 课表、小组件与提醒都用当前周的外置课表' : '关闭时使用教务系统内置课表'}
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
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>当前数据源：{from}</Text>
            {external && externalTt && (
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                共 {courseCount} 门课 · 第 {currentWeek} 周
              </Text>
            )}
            {external && !externalTt && (
              <Pressable
                onPress={() => router.push(`/timetable-week?week=${currentWeek}` as never)}
                style={[styles.warnRow, { borderColor: 'rgba(234,179,8,0.55)' }]}>
                <Ionicons name="alert-circle-outline" size={16} color="#d97706" />
                <Text style={{ flex: 1, color: '#b45309', fontSize: 12 }}>
                  第 {currentWeek} 周还没有课表，点这里去导入
                </Text>
                <Ionicons name="chevron-forward" size={14} color="#b45309" />
              </Pressable>
            )}
          </View>
        </GlassCard>

        {/* 周次列表: 一个学期可以有任意多周, 每周一张课表 */}
        <GlassCard style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>外置课表 · 按周管理</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11.5, marginTop: 3, lineHeight: 16 }}>
                点某一周查看或导入；课表页、小组件与提醒使用「当前周」。
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 11.5 }}>共 {weeks.length} 周</Text>
              {weeks.length > 0 && (
                <Pressable
                  onPress={() =>
                    selectMode ? exitSelect() : (setGenOpen(false), setSelectMode(true))
                  }
                  hitSlop={8}>
                  <Text
                    style={{
                      color: selectMode ? colors.textSecondary : colors.primary,
                      fontSize: 12,
                      fontWeight: '700',
                    }}>
                    {selectMode ? '取消' : '批量'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          {selectMode && (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 9 }}>
              <Pressable onPress={toggleSelectAll} hitSlop={8}>
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
                  {selected.length === weeks.length ? '取消全选' : '全选'}
                </Text>
              </Pressable>
              <Text style={{ flex: 1, textAlign: 'right', color: colors.textSecondary, fontSize: 11.5 }}>
                已选 {selected.length} 周
              </Text>
            </View>
          )}

          {weeks.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: 18, gap: 5 }}>
              {!loaded ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <Ionicons name="albums-outline" size={26} color={colors.textSecondary} />
                  <Text style={{ color: colors.textSecondary, fontSize: 12.5 }}>还没有周次</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 11.5, textAlign: 'center' }}>
                    点下面「添加一周」，或按学期总周数一次生成
                  </Text>
                </>
              )}
            </View>
          ) : (
            <View style={{ gap: 7, marginTop: 11 }}>
              {weeks.map((w) => {
                const isCurrent = w.week === currentWeek;
                const checked = selected.includes(w.week);
                return (
                  <Pressable
                    key={w.week}
                    onPress={() =>
                      selectMode
                        ? toggleSelect(w.week)
                        : router.push(`/timetable-week?week=${w.week}` as never)
                    }
                    style={[
                      styles.weekRow,
                      {
                        borderColor: selectMode && checked
                          ? 'rgba(37,99,235,0.75)'
                          : isCurrent
                            ? 'rgba(37,99,235,0.55)'
                            : 'rgba(128,128,128,0.26)',
                        backgroundColor:
                          selectMode && checked
                            ? 'rgba(37,99,235,0.13)'
                            : isCurrent
                              ? 'rgba(37,99,235,0.09)'
                              : 'transparent',
                      },
                    ]}>
                    {selectMode && (
                      <Ionicons
                        name={checked ? 'checkbox' : 'square-outline'}
                        size={18}
                        color={checked ? colors.primary : colors.textSecondary}
                      />
                    )}
                    <View
                      style={{
                        minWidth: 62,
                        paddingVertical: 4,
                        paddingHorizontal: 7,
                        borderRadius: 8,
                        alignItems: 'center',
                        backgroundColor: w.tt ? 'rgba(37,99,235,0.13)' : 'rgba(239,68,68,0.10)',
                      }}>
                      <Text
                        style={{
                          color: w.tt ? colors.primary : '#ef4444',
                          fontSize: 11.5,
                          fontWeight: '800',
                        }}>
                        第 {w.week} 周
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      {w.tt ? (
                        <Text style={{ color: colors.textSecondary, fontSize: 11.5 }} numberOfLines={1}>
                          已导入 · {courseCountOf(w.tt)} 门课 · {shortTime(w.at)}
                        </Text>
                      ) : (
                        <Text style={{ color: '#ef4444', fontSize: 11.5 }}>未导入 · 点这里去导入</Text>
                      )}
                    </View>
                    {isCurrent ? (
                      <View style={styles.currentBadge}>
                        <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>当前周</Text>
                      </View>
                    ) : (
                      !selectMode && (
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            setAsCurrent(w.week);
                          }}
                          hitSlop={6}
                          style={[styles.setBtn, { borderColor: 'rgba(37,99,235,0.5)' }]}>
                          <Text style={{ color: colors.primary, fontSize: 10.5, fontWeight: '700' }}>设为当前</Text>
                        </Pressable>
                      )
                    )}
                    {!selectMode && (
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          confirmRemoveWeek(w.week);
                        }}
                        hitSlop={8}
                        accessibilityLabel={`删除第 ${w.week} 周`}>
                        <Ionicons name="trash-outline" size={15} color="#ef4444" />
                      </Pressable>
                    )}
                    {!selectMode && <Ionicons name="chevron-forward" size={15} color={colors.textSecondary} />}
                  </Pressable>
                );
              })}
            </View>
          )}

          {selectMode && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Pressable
                onPress={batchClear}
                disabled={!selected.length}
                style={[
                  styles.miniBtn,
                  { borderColor: 'rgba(234,179,8,0.55)', opacity: selected.length ? 1 : 0.45 },
                ]}>
                <Ionicons name="remove-circle-outline" size={14} color="#b45309" />
                <Text style={{ color: '#b45309', fontSize: 12.5, fontWeight: '700' }}>清空课表</Text>
              </Pressable>
              <Pressable
                onPress={batchRemove}
                disabled={!selected.length}
                style={[
                  styles.miniBtn,
                  { borderColor: 'rgba(239,68,68,0.55)', opacity: selected.length ? 1 : 0.45 },
                ]}>
                <Ionicons name="trash-outline" size={14} color="#ef4444" />
                <Text style={{ color: '#ef4444', fontSize: 12.5, fontWeight: '700' }}>
                  删除所选{selected.length ? ` (${selected.length})` : ''}
                </Text>
              </Pressable>
            </View>
          )}

          {!selectMode && (
          <>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <Pressable
              onPress={onAddWeek}
              style={[styles.miniBtn, { borderColor: 'rgba(37,99,235,0.5)' }]}>
              <Ionicons name="add" size={15} color={colors.primary} />
              <Text style={{ color: colors.primary, fontSize: 12.5, fontWeight: '700' }}>添加一周</Text>
            </Pressable>
            <Pressable
              onPress={() => setGenOpen((v) => !v)}
              style={[styles.miniBtn, { borderColor: 'rgba(128,128,128,0.4)' }]}>
              <Ionicons name="grid-outline" size={14} color={colors.text} />
              <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '700' }}>按学期生成</Text>
            </Pressable>
          </View>

          {genOpen && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 }}>
              <TextInput
                value={genText}
                onChangeText={setGenText}
                keyboardType="number-pad"
                placeholder="学期总周数"
                placeholderTextColor={colors.textSecondary}
                style={[
                  styles.genInput,
                  { color: colors.text, borderColor: 'rgba(128,128,128,0.35)' },
                ]}
              />
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>周</Text>
              <Pressable
                onPress={onGenerate}
                style={{
                  borderRadius: 9,
                  backgroundColor: '#2563EB',
                  paddingVertical: 8,
                  paddingHorizontal: 16,
                }}>
                <Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '800' }}>生成</Text>
              </Pressable>
            </View>
          )}

          <Text style={{ color: colors.textSecondary, fontSize: 10.5, marginTop: 9, lineHeight: 15 }}>
            按学期生成会补齐第 1…N 周（已导入的周保持不变），适合每周课表不同的大学课表。
          </Text>
          </>
          )}
        </GlassCard>

        {/* 课表预览: 当前数据源的整周课表 */}
        <GlassCard style={[styles.card, { paddingHorizontal: 10 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, paddingBottom: 6 }}>
            <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' }}>
              课表预览{external ? ` · 第 ${currentWeek} 周` : ''}
              {courseCount ? ` · ${courseCount} 门课` : ''}
            </Text>
            {!loaded && <ActivityIndicator size="small" color={colors.primary} />}
          </View>

          {tt ? (
            <TimetablePreview tt={tt} />
          ) : (
            loaded && (
              <View style={{ alignItems: 'center', paddingVertical: 22, gap: 6 }}>
                <Ionicons name="calendar-outline" size={26} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, fontSize: 12.5, textAlign: 'center', lineHeight: 19 }}>
                  {external
                    ? `第 ${currentWeek} 周还没有课表\n点上面的周次进去导入，或先添加一周`
                    : '还没有内置课表缓存\n打开课表页刷新一次即可预览'}
                </Text>
              </View>
            )
          )}
        </GlassCard>

        {/* 快捷操作 */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <GlassCard
            radius={12}
            style={styles.action}
            onPress={() => void importCurrent()}>
            <Ionicons name="cloud-upload-outline" size={19} color={colors.primary} />
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
              导入第 {currentWeek} 周
            </Text>
          </GlassCard>
          <GlassCard radius={12} style={styles.action} onPress={() => router.push('/timetable-export' as never)}>
            <Ionicons name="download-outline" size={19} color={colors.primary} />
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>导出课表</Text>
          </GlassCard>
        </View>

        {weeks.length > 0 && (
          <GlassCard radius={12} style={styles.clearRow} onPress={clearAll}>
            <Ionicons name="trash-outline" size={17} color="#ef4444" />
            <Text style={{ color: '#ef4444', fontSize: 13, fontWeight: '600' }}>清除所有外部课表</Text>
          </GlassCard>
        )}

        <Text style={{ color: colors.textSecondary, fontSize: 11, lineHeight: 17, textAlign: 'center' }}>
          开关控制课表来源：关闭用教务系统课表，开启用导入的课表。{'\n'}
          周次与课表都会跟随「云端备份」同步到其他设备。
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
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 11,
    paddingVertical: 9,
    paddingHorizontal: 9,
  },
  currentBadge: {
    borderRadius: 7,
    paddingVertical: 3,
    paddingHorizontal: 7,
    backgroundColor: '#2563EB',
  },
  setBtn: {
    borderWidth: 1,
    borderRadius: 7,
    paddingVertical: 3,
    paddingHorizontal: 7,
  },
  miniBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
  },
  genInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 7,
    paddingHorizontal: 10,
    fontSize: 13,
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
