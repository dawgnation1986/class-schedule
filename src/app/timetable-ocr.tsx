/** 课表导入: 图片识别 / Excel / JSON / TXT / CSV → 人工校正 → 写入外部课表 */
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

import { GlassCard } from '@/components/glass/glass-surface';
import { SuperGlassPill } from '@/components/glass/super-glass';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PageBackdrop, usePageBackground } from '@/lib/appearance/background';
import { recognizeImageLayout } from '@/lib/portal/captcha-ocr';
import { beijingNow } from '@/lib/timetable/timetable';
import { weekKeyOf, saveTimetableCache } from '@/lib/timetable/settings';
import { scheduleClassReminders } from '@/lib/reminders/notifications';
import { refreshWidgets } from '@/lib/widget/widget';
import { getScheduleSource } from '@/lib/timetable/schedule-source';
import {
  buildTimetableFromCourses,
  OCR_PERIODS,
  parseOcrCourses,
  type OcrCourse,
} from '@/lib/timetable/timetable-ocr';
import { loadSemester, saveWeekTimetable, setCurrentWeek } from '@/lib/timetable/timetable-semester';
import { buildFormatRules, parseTimetableData } from '@/lib/timetable/timetable-data';
import { parseWorkbookBase64 } from '@/lib/timetable/excel-data';

const DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

const RULES = buildFormatRules();

export default function TimetableImportScreen() {
  const colors = useTheme();
  const pageBg = usePageBackground(colors);
  const router = useRouter();
  const params = useLocalSearchParams<{ week?: string }>();
  // 从「第 N 周」详情页进入: 导入结果写入这一周
  const weekNo = Math.max(1, Number(params.week) || 1);

  const [mode, setMode] = useState<'image' | 'data' | 'manual'>('image');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [dataUri, setDataUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [via, setVia] = useState('');
  const [courses, setCourses] = useState<OcrCourse[]>([]);
  const [pasted, setPasted] = useState('');
  const [dataFile, setDataFile] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  // 手动录入: 保存后设为当前周(默认开); 首次切到手动录入时载入这一周已有课表以便直接改
  const [makeCurrent, setMakeCurrent] = useState(true);
  const [manualLoaded, setManualLoaded] = useState(false);

  useEffect(() => {
    if (mode !== 'manual' || manualLoaded) return;
    setManualLoaded(true);
    void loadSemester().then((s) => {
      const tt = s.weeks.find((w) => w.week === weekNo)?.tt;
      if (!tt || !tt.rows.length) return;
      const list: OcrCourse[] = [];
      tt.rows.forEach((row) => {
        row.days.forEach((dayCourses, day) => {
          dayCourses.forEach((c, i) => {
            list.push({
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
      });
      if (list.length) {
        setCourses(list);
        setVia(`第 ${weekNo} 周已导入的课表`);
      }
    });
  }, [mode, manualLoaded, weekNo]);

  const pickImage = useCallback(async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true });
      if (r.canceled) return;
      const asset = r.assets?.[0];
      if (!asset) return;
      const ext = (asset.name?.split('.').pop() || 'jpg').toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const b64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      setImageUri(asset.uri);
      setDataUri(`data:${mime};base64,${b64}`);
      setCourses([]);
      setError(null);
      setVia('');
    } catch {
      Alert.alert('读取失败', '无法读取这张图片，请换一张试试');
    }
  }, []);

  const recognize = useCallback(async () => {
    if (!dataUri || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await recognizeImageLayout(dataUri);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const parsed = parseOcrCourses(r.lines);
      setVia(r.via);
      if (!parsed.length) {
        setError('识别到了文字，但没找到课程信息。请确认截图包含完整课表、文字清晰，或换一张再试。');
        return;
      }
      setCourses(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : '识别失败，请重试');
    } finally {
      setBusy(false);
    }
  }, [busy, dataUri]);

  /** 统一的解析结果落地 */
  const applyCourseList = useCallback((list: OcrCourse[], from: string) => {
    setCourses(list);
    setError(null);
    setVia(from);
    const missing = list.filter((c) => c.day == null || !c.period).length;
    if (missing > 0) {
      Alert.alert('导入完成，还需补齐', `有 ${missing} 门课缺少星期或节次，请在下面补全后导入。`);
    }
  }, []);

  /** 把解析结果转成可编辑课程 */
  const applyData = useCallback((text: string, from: string) => {
    const r = parseTimetableData(text);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const list: OcrCourse[] = r.courses.map((c, i) => ({
      id: `data-${Date.now()}-${i}`,
      name: c.name,
      location: c.location,
      teacher: c.teacher,
      weeks: c.weeks,
      day: c.day,
      period: c.period,
    }));
    applyCourseList(list, from);
  }, [applyCourseList]);

  const pickDataFile = useCallback(async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/json',
          'text/plain',
          'text/csv',
          'text/comma-separated-values',
          '*/*',
        ],
        copyToCacheDirectory: true,
      });
      if (r.canceled) return;
      const asset = r.assets?.[0];
      if (!asset) return;
      const name = asset.name ?? '课表数据';
      if (/\.(pptx?|png|jpe?g|webp)$/i.test(name)) {
        setError('PPT / 图片请先转成 Excel、CSV，或切到「图片识别」。');
        return;
      }
      if (/\.(xlsx|xls)$/i.test(name)) {
        const b64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const res = parseWorkbookBase64(b64);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        const list: OcrCourse[] = res.courses.map((c, i) => ({
          id: `xlsx-${Date.now()}-${i}`,
          name: c.name,
          location: c.location,
          teacher: c.teacher,
          weeks: c.weeks,
          day: c.day,
          period: c.period,
        }));
        setDataFile(`${name} · ${res.sheet}`);
        applyCourseList(list, `${name}（${res.sheet}）`);
        return;
      }
      const text = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      setDataFile(name);
      setPasted(text.slice(0, 20000));
      applyData(text, name);
    } catch {
      Alert.alert('读取失败', '无法读取这个文件，请确认是未加密的 Excel / UTF-8 编码的 JSON / TXT / CSV');
    }
  }, [applyCourseList, applyData]);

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

  const doImport = useCallback(
    async (list: OcrCourse[]) => {
      setImporting(true);
      try {
        const tt = buildTimetableFromCourses(list);
        const state0 = await saveWeekTimetable(weekNo, tt);
        const state =
          makeCurrent && state0.currentWeek !== weekNo ? await setCurrentWeek(weekNo) : state0;
        // 数据源由「课表数据设置」的开关控制, 导入本身不改数据源
        const external = getScheduleSource() === 'external';
        const isCurrent = state.currentWeek === weekNo;
        if (external && isCurrent) {
          // 已开启外置课表: 同步到普通缓存, 桌面小组件也能看到
          await saveTimetableCache(tt, weekKeyOf(beijingNow())).catch(() => {});
          void scheduleClassReminders(tt).catch(() => {});
          void refreshWidgets().catch(() => {});
        }
        Alert.alert(
          '导入成功',
          external
            ? `已把 ${list.length} 门课程保存到第 ${weekNo} 周${isCurrent ? '，当前周课表已更新' : '。把它设为当前周后才会在课表页生效'}`
            : `已把 ${list.length} 门课程保存到第 ${weekNo} 周。到「课表数据设置」打开外置课表开关即可使用`,
          external
            ? [{ text: '完成', onPress: () => router.back() }]
            : [
                { text: '留在这里', style: 'cancel' },
                { text: '去开启', onPress: () => router.replace('/timetable-source' as never) },
              ],
        );
      } finally {
        setImporting(false);
      }
    },
    [makeCurrent, router, weekNo],
  );

  const onImport = useCallback(() => {
    const valid = courses.filter((c) => c.name.trim() && c.day != null && c.period);
    const skipped = courses.length - valid.length;
    if (!valid.length) {
      Alert.alert('还不能导入', '至少需要一门填好课程名、星期和节次的课');
      return;
    }
    if (skipped > 0) {
      Alert.alert('有课程没填完', `${skipped} 门缺少课程名/星期/节次，将被忽略。`, [
        { text: '返回修改', style: 'cancel' },
        { text: '仍然导入', onPress: () => void doImport(valid) },
      ]);
      return;
    }
    void doImport(valid);
  }, [courses, doImport]);

  const chipStyle = (active: boolean) => [
    styles.chip,
    {
      borderColor: active ? colors.primary : 'rgba(128,128,128,0.35)',
      backgroundColor: active ? 'rgba(37,99,235,0.12)' : 'transparent',
    },
  ];

  const tab = (key: 'image' | 'data' | 'manual', label: string, icon: string) => (
    <Pressable
      onPress={() => {
        setMode(key);
        setError(null);
      }}
      style={[
        styles.modeTab,
        {
          borderColor: mode === key ? colors.primary : 'rgba(128,128,128,0.35)',
          backgroundColor: mode === key ? 'rgba(37,99,235,0.12)' : 'transparent',
        },
      ]}>
      <Ionicons name={icon as never} size={14} color={mode === key ? colors.primary : colors.textSecondary} />
      <Text style={{ color: mode === key ? colors.primary : colors.text, fontSize: 12.5, fontWeight: '700' }}>
        {label}
      </Text>
    </Pressable>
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
        <Text style={[styles.title, { color: colors.text }]}>导入第 {weekNo} 周课表</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GlassCard style={styles.card}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>选择导入方式</Text>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            识别/解析结果会保存到「第 {weekNo} 周」；课表页、小组件与提醒只使用当前周的课表。
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            {tab('image', '图片识别', 'scan-outline')}
            {tab('data', '数据文件 / 粘贴', 'document-attach-outline')}
            {tab('manual', '手动录入', 'create-outline')}
          </View>
        </GlassCard>

        {mode === 'image' ? (
          <GlassCard style={styles.card}>
            {imageUri ? (
              <Image source={{ uri: imageUri }} style={styles.preview} resizeMode="contain" />
            ) : (
              <Pressable
                onPress={pickImage}
                style={[styles.pickBox, { borderColor: 'rgba(128,128,128,0.35)' }]}>
                <Ionicons name="image-outline" size={34} color={colors.textSecondary} />
                <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 8 }}>点这里选择课表图片</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 2 }}>支持相册 / 文件里的 png、jpg</Text>
              </Pressable>
            )}

            <View style={styles.btnRow}>
              <Pressable onPress={pickImage} style={[styles.btn, { backgroundColor: 'rgba(128,128,128,0.12)' }]}>
                <Ionicons name="images-outline" size={15} color={colors.text} />
                <Text style={{ color: colors.text, fontSize: 13 }}>{imageUri ? '换一张' : '选择图片'}</Text>
              </Pressable>
              <Pressable
                onPress={recognize}
                disabled={!dataUri || busy}
                style={[styles.btn, { backgroundColor: colors.primary, opacity: !dataUri || busy ? 0.5 : 1 }]}>
                {busy ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="scan-outline" size={15} color="#fff" />
                )}
                <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>
                  {busy ? '识别中…' : '识别文字'}
                </Text>
              </Pressable>
            </View>
            <Text style={[styles.hint, { color: colors.textSecondary, marginTop: 8 }]}>
              识别在云端完成，图片会上传到 OCR 服务；主站登录页的 OCR 设置里填了百度 AK/SK 会更准。
            </Text>
          </GlassCard>
        ) : mode === 'data' ? (
          <GlassCard style={styles.card}>
            <Pressable
              onPress={() => void pickDataFile()}
              style={[styles.pickBox, { borderColor: 'rgba(128,128,128,0.35)', height: 118 }]}>
              <Ionicons name="document-attach-outline" size={30} color={colors.textSecondary} />
              <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 8 }}>
                {dataFile || '选择 Excel / JSON / TXT / CSV 文件'}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 2 }}>
                也可以把内容粘贴到下面
              </Text>
            </Pressable>

            <TextInput
              value={pasted}
              onChangeText={setPasted}
              multiline
              placeholder={'粘贴课表数据，例如：\n周一,1-2,高等数学,张三,1-201,1-18周'}
              placeholderTextColor={colors.textSecondary}
              style={[
                styles.pasteBox,
                {
                  color: colors.text,
                  borderColor: 'rgba(128,128,128,0.35)',
                  backgroundColor: 'rgba(128,128,128,0.06)',
                },
              ]}
            />

            <View style={styles.btnRow}>
              <Pressable
                onPress={() => {
                  setPasted('');
                  setDataFile('');
                  setError(null);
                }}
                style={[styles.btn, { backgroundColor: 'rgba(128,128,128,0.12)' }]}>
                <Ionicons name="trash-outline" size={15} color={colors.text} />
                <Text style={{ color: colors.text, fontSize: 13 }}>清空</Text>
              </Pressable>
              <Pressable
                onPress={() => applyData(pasted, '粘贴内容')}
                disabled={!pasted.trim()}
                style={[styles.btn, { backgroundColor: colors.primary, opacity: pasted.trim() ? 1 : 0.5 }]}>
                <Ionicons name="checkmark-circle-outline" size={15} color="#fff" />
                <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>解析数据</Text>
              </Pressable>
            </View>
          </GlassCard>
        ) : (
          <GlassCard style={styles.card}>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>手动录入这一周的课程</Text>
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              直接在下面填课程名、星期、节次，可增删改；保存后写入「第 {weekNo} 周」，已存在的周课表会被覆盖。
            </Text>
            <Pressable
              onPress={addBlank}
              style={[styles.addBtn, { borderColor: 'rgba(128,128,128,0.35)', marginTop: 10 }]}>
              <Ionicons name="add" size={16} color={colors.primary} />
              <Text style={{ color: colors.primary, fontSize: 13 }}>添加一门课程</Text>
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 12.5 }}>保存后设为当前周</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 10.5, marginTop: 2 }}>
                  课表页 / 小组件 / 上课提醒立即使用这份课表
                </Text>
              </View>
              <Switch value={makeCurrent} onValueChange={setMakeCurrent} />
            </View>
          </GlassCard>
        )}

        {!!error && (
          <View style={[styles.card, { backgroundColor: 'rgba(239,68,68,0.10)' }]}>
            <Text style={{ color: '#ef4444', fontSize: 12.5, lineHeight: 18 }}>{error}</Text>
          </View>
        )}

        {!error && mode !== 'manual' && !!via && courses.length > 0 && (
          <Text style={[styles.via, { color: colors.textSecondary }]}>已从 {via} 读取，请核对下面的结果</Text>
        )}

        {mode !== 'manual' && (
          <GlassCard style={styles.card}>
            <Pressable onPress={() => setRulesOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="help-circle-outline" size={17} color={colors.primary} />
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800', flex: 1 }}>数据格式规则</Text>
            <Text style={{ color: colors.primary, fontSize: 12 }}>{rulesOpen ? '收起 ▲' : '展开 ▼'}</Text>
          </Pressable>
          {rulesOpen && (
            <View style={{ marginTop: 8, gap: 10 }}>
              {RULES.map((rule) => (
                <View key={rule.title}>
                  <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '700' }}>{rule.title}</Text>
                  <View style={{ backgroundColor: 'rgba(128,128,128,0.08)', borderRadius: 8, padding: 8, marginTop: 4 }}>
                    {rule.lines.map((line) => (
                      <Text
                        key={line}
                        style={{ color: colors.textSecondary, fontSize: 10.5, lineHeight: 16, fontFamily: 'monospace' }}>
                        {line}
                      </Text>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}
        </GlassCard>
        )}

        {courses.length > 0 && (
          <>
            <View style={styles.resultHead}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>
                 {mode === 'manual' ? `第 ${weekNo} 周课程` : '识别结果'} · {courses.length} 门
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
              <Text style={{ color: colors.primary, fontSize: 13 }}>手动添加一门</Text>
            </Pressable>

            <Pressable
              onPress={onImport}
              disabled={importing}
              style={[styles.importBtn, { opacity: importing ? 0.6 : 1 }]}>
              {importing && <ActivityIndicator size="small" color="#fff" />}
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800' }}>
                {importing ? '正在保存…' : mode === 'manual' ? `保存到第 ${weekNo} 周` : `导入到第 ${weekNo} 周`}
              </Text>
            </Pressable>
            <Text style={[styles.note, { color: colors.textSecondary }]}>
              导入后只在「当前周」生效；可在「课表数据设置」把这一周设为当前周。
            </Text>
          </>
        )}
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
  card: { borderRadius: 14, padding: 14 },
  hint: { fontSize: 11.5, lineHeight: 18, marginTop: 6 },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
  },
  preview: { width: '100%', height: 200, borderRadius: 10, backgroundColor: 'rgba(128,128,128,0.10)' },
  pickBox: {
    width: '100%',
    height: 160,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pasteBox: {
    minHeight: 110,
    maxHeight: 200,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    fontSize: 11.5,
    lineHeight: 17,
    textAlignVertical: 'top',
  },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 10,
    paddingVertical: 10,
  },
  via: { fontSize: 11, textAlign: 'center' },
  resultHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  courseCard: { borderRadius: 14, padding: 12, gap: 8 },
  nameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14.5,
    fontWeight: '700',
  },
  delBtn: { padding: 6 },
  inputRow: { flexDirection: 'row', gap: 8 },
  smallInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 7,
    fontSize: 12.5,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  missing: { color: '#d97706', fontSize: 10.5 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 11,
  },
  importBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16a34a',
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 4,
  },
  note: { fontSize: 11, textAlign: 'center', lineHeight: 16 },
});
