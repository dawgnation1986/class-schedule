/** 内置 APK 下载视图: 进度 / 速度 / 剩余时间 + 可折叠日志, 两处更新入口共用 */
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { type Palette } from '@/constants/theme';
import {
  downloadApk,
  fmtDuration,
  fmtSize,
  installApk,
  openDownload,
  type DlEvent,
  type UpdateInfo,
} from '@/lib/updates/updates';

type Phase = 'idle' | 'downloading' | 'done' | 'error';

export function ApkDownload({
  info,
  colors,
  onSkip,
}: {
  info: UpdateInfo;
  colors: Palette;
  /** 传了就显示「忽略此版本」 */
  onSkip?: () => void;
}) {
  const [logs, setLogs] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [written, setWritten] = useState(0);
  const [total, setTotal] = useState(info.sizeHint ?? 0);
  const [speed, setSpeed] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [fileUri, setFileUri] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);
  const cancelled = useRef({ current: false });
  const logRef = useRef<ScrollView>(null);

  // 下载计时: 每 0.5 秒刷新已用时间(同时驱动剩余时间显示)
  useEffect(() => {
    if (phase !== 'downloading') return;
    const t = setInterval(() => setElapsed((Date.now() - startedAt.current) / 1000), 500);
    return () => clearInterval(t);
  }, [phase]);

  const push = (line: string) => {
    const t = new Date();
    const stamp = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(
      t.getSeconds(),
    ).padStart(2, '0')}`;
    setLogs((prev) => [...prev.slice(-80), `[${stamp}] ${line}`]);
  };

  const onEvent = (e: DlEvent) => {
    if (e.type === 'log') push(e.line);
    else {
      setSpeed(e.speed);
      setWritten(e.written);
      if (e.total > 0) setTotal(e.total);
      setProgress(e.total > 0 ? Math.min(e.written / e.total, 1) : 0);
    }
  };

  const start = () => {
    setLogs([]);
    setProgress(0);
    setWritten(0);
    setSpeed(0);
    setErrMsg(null);
    setFileUri(null);
    setShowLogs(false);
    setElapsed(0);
    setPhase('downloading');
    startedAt.current = Date.now();
    cancelled.current.current = false;
    downloadApk(info, onEvent, cancelled.current)
      .then((uri) => {
        if (cancelled.current.current) {
          setPhase('idle');
          push('已取消下载');
          return;
        }
        setFileUri(uri);
        setPhase('done');
        push('正在拉起安装程序…');
        void installApk(uri);
      })
      .catch((e) => {
        if (cancelled.current.current) {
          setPhase('idle');
          push('已取消下载');
          return;
        }
        setErrMsg(e instanceof Error ? e.message : '下载失败');
        setPhase('error');
      });
  };

  const eta = speed > 0 && total > 0 ? Math.max(0, (total - written) / speed) : 0;

  if (phase === 'idle' || phase === 'error') {
    return (
      <View style={{ gap: 10 }}>
        {phase === 'error' && (
          <View style={[styles.alertRow, { backgroundColor: 'rgba(239,68,68,0.10)' }]}>
            <Ionicons name="alert-circle" size={16} color="#ef4444" />
            <Text style={{ color: '#ef4444', fontSize: 13, flex: 1 }}>下载失败：{errMsg}</Text>
          </View>
        )}
        <Pressable onPress={start} style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
          <Ionicons name="cloud-download-outline" size={18} color="#fff" />
          <Text style={styles.primaryBtnText}>{phase === 'error' ? '重试下载' : '下载并安装'}</Text>
        </Pressable>
        {!!info.apkUrl && (
          <Pressable onPress={() => openDownload(info)} style={styles.ghostBtn} hitSlop={6}>
            <Text style={{ color: colors.textSecondary, fontSize: 12.5 }}>下载不动？改用浏览器打开下载页</Text>
          </Pressable>
        )}
        {!!onSkip && (
          <Pressable onPress={onSkip} style={styles.ghostBtn} hitSlop={6}>
            <Text style={{ color: colors.textSecondary, fontSize: 12.5 }}>忽略此版本（不再提示 v{info.latest}）</Text>
          </Pressable>
        )}
      </View>
    );
  }

  if (phase === 'done') {
    return (
      <View style={{ gap: 10 }}>
        <View style={[styles.alertRow, { backgroundColor: 'rgba(22,163,74,0.10)' }]}>
          <Ionicons name="checkmark-circle" size={16} color="#16a34a" />
          <Text style={{ color: '#16a34a', fontSize: 13, flex: 1, fontWeight: '700' }}>
            下载完成 · {fmtSize(total || written)} · 用时 {fmtDuration(elapsed)}
          </Text>
        </View>
        <Pressable
          onPress={() => fileUri && void installApk(fileUri)}
          style={[styles.primaryBtn, { backgroundColor: '#16a34a' }]}>
          <Ionicons name="cube-outline" size={18} color="#fff" />
          <Text style={styles.primaryBtnText}>立即安装</Text>
        </Pressable>
        <Pressable onPress={start} style={styles.ghostBtn} hitSlop={6}>
          <Text style={{ color: colors.textSecondary, fontSize: 12.5 }}>重新下载</Text>
        </Pressable>
      </View>
    );
  }

  // downloading
  const pct = (progress * 100).toFixed(1);
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.pctRow}>
        <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.5 }}>
          {pct}
          <Text style={{ fontSize: 15, fontWeight: '700' }}>%</Text>
        </Text>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {fmtSize(written)}
            {total > 0 ? ` / ${fmtSize(total)}` : ''}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {speed > 0 ? `${fmtSize(speed)}/s` : '连接中…'}
            {eta > 0 ? ` · 剩余 ${fmtDuration(eta)}` : ''}
          </Text>
        </View>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.max(progress * 100, 2)}%`, backgroundColor: colors.primary }]} />
      </View>
      <View style={styles.steps}>
        {[
          { k: '测速', on: true },
          { k: '下载', on: true },
          { k: '安装', on: false },
        ].map((s) => (
          <View
            key={s.k}
            style={[styles.step, { backgroundColor: s.on ? 'rgba(37,99,235,0.12)' : 'rgba(128,128,128,0.14)' }]}>
            <View
              style={[
                styles.stepDot,
                { backgroundColor: s.on ? colors.primary : 'rgba(128,128,128,0.5)' },
              ]}
            />
            <Text style={{ color: s.on ? colors.primary : colors.textSecondary, fontSize: 11.5, fontWeight: '600' }}>
              {s.k}
            </Text>
          </View>
        ))}
        <Text style={{ color: colors.textSecondary, fontSize: 11.5, marginLeft: 'auto' }}>已用 {fmtDuration(elapsed)}</Text>
      </View>
      <Pressable onPress={() => setShowLogs((v) => !v)} hitSlop={6}>
        <Text style={{ color: colors.primary, fontSize: 12.5 }}>
          {showLogs ? '收起下载日志' : `查看下载日志（${logs.length}）`}
        </Text>
      </Pressable>
      {showLogs && (
        <ScrollView
          ref={logRef}
          style={[styles.logBox, { backgroundColor: colors.backgroundElement }]}
          contentContainerStyle={styles.logContent}
          onContentSizeChange={() => logRef.current?.scrollToEnd({ animated: false })}
          nestedScrollEnabled>
          {logs.map((l, i) => (
            <Text key={i} style={[styles.logLine, { color: colors.textSecondary }]}>
              {l}
            </Text>
          ))}
        </ScrollView>
      )}
      <Pressable
        onPress={() => {
          cancelled.current.current = true;
          // 立刻回到初始状态, 后台的传输会在下一个进度回调里被中止
          setPhase('idle');
          push('已取消下载');
        }}
        style={[styles.cancelBtn, { backgroundColor: colors.backgroundElement }]}>
        <Ionicons name="close" size={15} color="#ef4444" />
        <Text style={{ color: '#ef4444', fontWeight: '600', fontSize: 13 }}>取消下载</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 13,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  ghostBtn: { alignItems: 'center', paddingVertical: 2 },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  pctRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  progressTrack: { height: 10, borderRadius: 5, backgroundColor: 'rgba(128,128,128,0.20)', overflow: 'hidden' },
  progressFill: { height: 10, borderRadius: 5 },
  steps: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  stepDot: { width: 5, height: 5, borderRadius: 3 },
  logBox: {
    height: 110,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(128,128,128,0.3)',
  },
  logContent: { padding: 8, gap: 2 },
  logLine: { fontSize: 11, lineHeight: 16 },
  cancelBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 10, paddingVertical: 9 },
});
