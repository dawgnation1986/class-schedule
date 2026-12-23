/** 启动自动检查更新: 静默查询 GitHub Releases, 有新版本时弹窗提示(下载/忽略) */
import { useEffect, useState, type ElementType } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useTheme } from '@/hooks/use-theme';
import { useUiMode } from '@/hooks/use-ui-mode';
import { NightCard } from '@/components/glass/night-kit';
import { AcrylicPanel, MaskBlur } from '@/components/glass/glass-surface';
import { ApkDownload } from '@/components/update/download-view';
import { checkUpdate, fmtSize, getSkippedVersion, setSkippedVersion, type UpdateInfo } from '@/lib/updates/updates';

export function UpdatePrompt() {
  const colors = useTheme(); // 墨夜模式下返回深色配色
  const uiMode = useUiMode();
  const night = uiMode === 'night';
  const glass = uiMode === 'glass';
  // 墨夜模式: 弹窗容器交给 NightCard 重绘(去掉原背景色)
  const BoxWrap: ElementType = night ? NightCard : AcrylicPanel;
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let alive = true;
    // 稍等启动动画结束再检查, 避免弹窗抢在首帧前弹出
    const t = setTimeout(() => {
      void checkUpdate().then(async (r) => {
        if (!alive || !r?.hasUpdate) return;
        // 用户点过「忽略此版本」就不再打扰
        if ((await getSkippedVersion()) === r.latest) return;
        if (alive) setInfo(r);
      });
    }, 2000);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);

  const skip = () => {
    if (!info) return;
    void setSkippedVersion(info.latest);
    setDownloading(false);
    setInfo(null);
  };

  if (!info) return null;

  const dateText = info.publishedAt ? new Date(info.publishedAt) : null;
  const dateLabel =
    dateText && !Number.isNaN(dateText.getTime())
      ? `${dateText.getMonth() + 1}月${dateText.getDate()}日发布`
      : '';

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        setDownloading(false);
        setInfo(null);
      }}>
      <View style={styles.mask}>
        <MaskBlur intensity={30} />
        <BoxWrap
          {...(night ? {} : { radius: 20 })}
          style={[styles.box, !night && !glass && { backgroundColor: colors.background }]}>
          {/* 顶部标题区: 图标 + 版本号 + 关闭 */}
          <View style={[styles.header, { backgroundColor: glass ? 'rgba(255,255,255,0.35)' : `${colors.primary}14` }]}>
            <View style={[styles.iconWrap, { backgroundColor: colors.primary }]}>
              <Ionicons name="rocket-outline" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>
                {info.prerelease ? '发现体验版' : '发现新版本'}
              </Text>
              <Text style={[styles.verText, { color: colors.primary }]}>v{info.latest}</Text>
            </View>
            <Pressable
              hitSlop={10}
              onPress={() => {
                setDownloading(false);
                setInfo(null);
              }}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.body}>
            {/* 版本对比 + 体积 + 发布时间 */}
            <View style={styles.chipRow}>
              <View style={[styles.chip, { backgroundColor: glass ? 'rgba(255,255,255,0.55)' : colors.backgroundElement }]}>
                <Text style={{ color: colors.textSecondary, fontSize: 11.5 }}>当前</Text>
                <Text style={{ color: colors.text, fontSize: 11.5, fontWeight: '700' }}>v{info.current}</Text>
              </View>
              <Ionicons name="arrow-forward" size={13} color={colors.textSecondary} />
              <View style={[styles.chip, { backgroundColor: `${colors.primary}18` }]}>
                <Text style={{ color: colors.primary, fontSize: 11.5 }}>最新</Text>
                <Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: '700' }}>v{info.latest}</Text>
              </View>
              {!!info.sizeHint && (
                <View style={[styles.chip, { backgroundColor: glass ? 'rgba(255,255,255,0.55)' : colors.backgroundElement }]}>
                  <Text style={{ color: colors.textSecondary, fontSize: 11.5 }}>{fmtSize(info.sizeHint)}</Text>
                </View>
              )}
              {!!dateLabel && (
                <Text style={{ color: colors.textSecondary, fontSize: 11.5, marginLeft: 'auto' }}>{dateLabel}</Text>
              )}
            </View>

            {!!info.notes && (
              <>
                <Text style={[styles.notesTitle, { color: colors.text }]}>更新内容</Text>
                <ScrollView
                  style={[
                    styles.notesBox,
                    { backgroundColor: glass ? 'rgba(255,255,255,0.45)' : colors.backgroundElement },
                  ]}
                  nestedScrollEnabled>
                  <Text style={[styles.notes, { color: colors.textSecondary }]}>{info.notes.trim()}</Text>
                </ScrollView>
              </>
            )}

            <ApkDownload info={info} colors={colors} onSkip={skip} />
          </View>
        </BoxWrap>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  mask: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { width: '100%', maxWidth: 360, borderRadius: 20, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  iconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 12.5, fontWeight: '600', opacity: 0.75 },
  verText: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3, marginTop: 1 },
  body: { padding: 16, paddingTop: 12, gap: 10 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  notesTitle: { fontSize: 12.5, fontWeight: '700', marginTop: 2 },
  notesBox: { maxHeight: 150, borderRadius: 12 },
  notes: { fontSize: 12.5, lineHeight: 19, padding: 10 },
});
