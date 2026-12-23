import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { type Palette } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useUiMode } from '@/hooks/use-ui-mode';
import { useBgSetting } from '@/lib/appearance/background';
import { ApkDownload } from '@/components/update/download-view';
import { MirrorSettings } from '@/components/update/mirror-settings';
import { GlassSurface, GLASS_LINE } from '@/components/glass/glass-surface';
import {
  checkUpdate,
  currentVersion,
  fmtSize,
  getSkippedVersion,
  RELEASES_PAGE,
  setSkippedVersion,
  type UpdateInfo,
} from '@/lib/updates/updates';

/** 检查更新卡片: 当前/最新版本对比 + 更新日志 + 内置下载 APK + 忽略此版本 */
export function UpdateCard({ colors }: { colors: Palette }) {
  const scheme = useColorScheme();
  const bgSetting = useBgSetting();
  // 控件全透明模式: 与各页面一致, 卡片只留文字 + 1px 外轮廓
  const uiMode = useUiMode();
  const glass = !!bgSetting.ctrl || uiMode === 'glass';
  const glassLine =
    uiMode === 'glass'
      ? GLASS_LINE
      : scheme === 'dark'
        ? 'rgba(255,255,255,0.40)'
        : 'rgba(0,0,0,0.30)';
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const [latest, setLatest] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [skipped, setSkipped] = useState<string | null>(null);

  useEffect(() => {
    void getSkippedVersion().then(setSkipped);
    void checkUpdate()
      .then((r) => {
        if (r) {
          setLatest(r.latest);
          setUpdate(r);
        }
      })
      .catch(() => {});
  }, []);

  const ignored = !!update?.hasUpdate && skipped === update.latest;

  return (
    <View
      style={[
        styles.card,
        glass ? { borderWidth: 1, borderColor: glassLine } : null,
        { backgroundColor: glass ? 'transparent' : colors.backgroundElement },
      ]}>
      <GlassSurface radius={12} />
      <View style={styles.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="phone-portrait-outline" size={14} color={colors.textSecondary} />
          <Text style={{ color: colors.text, fontWeight: '700' }}>当前版本 v{currentVersion()}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable hitSlop={8} onPress={() => setMirrorOpen(true)}>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>镜像设置</Text>
          </Pressable>
          <Pressable
            disabled={checking}
            hitSlop={8}
            onPress={async () => {
              setChecking(true);
              setErr(null);
              setUpdate(null);
              try {
                const r = await checkUpdate();
                if (r) setUpdate(r);
                else setErr('查询失败，请稍后再试');
              } finally {
                setChecking(false);
              }
            }}>
            {checking ? (
              <ActivityIndicator size="small" />
            ) : (
              <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>检查更新</Text>
            )}
          </Pressable>
        </View>
      </View>

      {!!err && <Text style={[styles.msg, { color: '#ef4444' }]}>{err}</Text>}

      {/* 已是最新 */}
      {latest && !update?.hasUpdate && (
        <View style={[styles.statusRow, { backgroundColor: 'rgba(22,163,74,0.10)' }]}>
          <Ionicons name="checkmark-circle" size={15} color="#16a34a" />
          <Text style={{ color: '#16a34a', fontSize: 12.5, flex: 1 }}>
            已是最新版本{update ? `（GitHub v${latest}）` : ''}
          </Text>
        </View>
      )}

      {/* 已是最新时也展示本版更新内容, 避免页面看起来是空的 */}
      {!!update && !update.hasUpdate && !!update.notes && (
        <View style={{ gap: 4, marginTop: 2 }}>
          <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '700' }}>本版更新内容</Text>
          <Text style={[styles.msg, { color: colors.textSecondary }]} numberOfLines={showNotes ? undefined : 4}>
            {update.notes.trim()}
          </Text>
          {update.notes.length > 160 && (
            <Pressable hitSlop={6} onPress={() => setShowNotes((v) => !v)}>
              <Text style={{ color: colors.primary, fontSize: 12 }}>{showNotes ? '收起' : '展开全部'}</Text>
            </Pressable>
          )}
        </View>
      )}

      {update?.hasUpdate && (
        <View style={{ gap: 8 }}>
          <View style={styles.row}>
            <View style={[styles.chip, { backgroundColor: `${colors.primary}18` }]}>
              <Ionicons name="arrow-up-circle" size={13} color={colors.primary} />
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>可更新到 v{update.latest}</Text>
            </View>
            {!!update.sizeHint && (
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{fmtSize(update.sizeHint)}</Text>
            )}
          </View>
          {!!update.notes && (
            <Text style={[styles.msg, { color: colors.textSecondary }]} numberOfLines={showNotes ? undefined : 5}>
              {update.notes.trim()}
            </Text>
          )}
          {!!update.notes && update.notes.length > 200 && (
            <Pressable hitSlop={6} onPress={() => setShowNotes((v) => !v)}>
              <Text style={{ color: colors.primary, fontSize: 12 }}>{showNotes ? '收起更新日志' : '展开更新日志'}</Text>
            </Pressable>
          )}
          {ignored ? (
            <View style={[styles.statusRow, { backgroundColor: 'rgba(128,128,128,0.12)' }]}>
              <Ionicons name="notifications-off-outline" size={15} color={colors.textSecondary} />
              <Text style={{ color: colors.textSecondary, fontSize: 12.5, flex: 1 }}>
                已忽略 v{update.latest}，不再主动提示
              </Text>
              <Pressable
                hitSlop={6}
                onPress={() => {
                  void setSkippedVersion(null);
                  setSkipped(null);
                }}>
                <Text style={{ color: colors.primary, fontSize: 12.5, fontWeight: '600' }}>恢复提示</Text>
              </Pressable>
            </View>
          ) : (
            <ApkDownload
              info={update}
              colors={colors}
              onSkip={() => {
                void setSkippedVersion(update.latest);
                setSkipped(update.latest);
              }}
            />
          )}
        </View>
      )}

      <Pressable onPress={() => void Linking.openURL(RELEASES_PAGE)} hitSlop={8} style={{ marginTop: 2 }}>
        <Text style={{ color: colors.primary, fontSize: 12.5 }}>查看全部版本与更新日志 →</Text>
      </Pressable>
      <MirrorSettings visible={mirrorOpen} onClose={() => setMirrorOpen(false)} colors={colors} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: 14, marginTop: 14, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  msg: { fontSize: 12.5, lineHeight: 19 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
});
