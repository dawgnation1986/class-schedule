/**
 * iOS 液态玻璃底层: 放在任意卡片的第一个子节点, 自身绝对填满父容器。
 * - 原生 BlurView 实时模糊背后的壁纸
 * - 白色半透明染色 + 顶部 1px 高光 + 白色细描边
 * 只在「液态玻璃」模式且未关闭原生毛玻璃时渲染, 其他模式完全不占位、不影响布局。
 */
import type { ReactNode, RefObject } from 'react';
import { createContext, useContext } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';

import { useTheme } from '@/hooks/use-theme';
import { useUiMode } from '@/hooks/use-ui-mode';
import { usePresetId } from '@/hooks/use-preset-id';
import { useNightGlassDisabled } from '@/hooks/use-night-glass';
import { useSuperGlass } from '@/hooks/use-super-glass';
import { CLAY } from '@/constants/theme';
import { SuperGlass } from '@/components/glass/super-glass';
import { ClayPressable } from '@/components/glass/clay-motion';

/**
 * expo-blur 57 起, Android 必须给 BlurView 传 blurTarget(指向一个 BlurTargetView),
 * 否则原生直接回退成「不模糊」。这里用 context 把根布局的 BlurTargetView 传下去。
 */
const BlurTargetContext = createContext<RefObject<View | null> | null>(null);

export function BlurTargetProvider({
  target,
  children,
}: {
  target: RefObject<View | null>;
  children: ReactNode;
}) {
  return <BlurTargetContext.Provider value={target}>{children}</BlurTargetContext.Provider>;
}

export function useBlurTarget(): RefObject<View | null> | null {
  return useContext(BlurTargetContext);
}

/**
 * 弹窗遮罩的整屏模糊: 液态玻璃模式下让背后的页面"糊掉", 文字不再和弹窗抢焦点。
 * 放在 Modal 遮罩层里当第一个子节点。
 */
export function MaskBlur({ intensity = 26, tint = 'light' }: { intensity?: number; tint?: 'light' | 'dark' | 'default' }) {
  const mode = useUiMode();
  const blurOff = useNightGlassDisabled();
  const target = useBlurTarget();
  if (mode !== 'glass' || blurOff) return null;
  return (
    <BlurView
      blurTarget={target ?? undefined}
      intensity={intensity}
      tint={tint}
      blurMethod="dimezisBlurView"
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );
}

export const GLASS_LINE = 'rgba(255,255,255,0.62)';

/**
 * 弹窗 / 下拉面板的亚克力底: 模糊背后内容 + 高不透明度白底。
 * 直接当面板的第一个子节点使用, 面板自身不要再叠低 alpha 的背景色。
 */
export function AcrylicPanel({
  radius = 16,
  intensity = 60,
  style,
  children,
  onPress,
}: {
  radius?: number;
  intensity?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** 传了就渲染成 Pressable(用于吞掉点击, 避免点面板内部就关闭弹窗) */
  onPress?: () => void;
}) {
  const mode = useUiMode();
  const blurOff = useNightGlassDisabled();
  const target = useBlurTarget();
  const superOn = useSuperGlass();
  const clay = usePresetId() === 'clay' && mode === 'glass';
  const on = mode === 'glass' && !blurOff && !clay;
  const merged = [
    style,
    { borderRadius: radius },
    clay && {
      backgroundColor: CLAY.surface,
      boxShadow: CLAY.shadow,
      borderWidth: 0,
    },
    on && {
      backgroundColor: 'rgba(255,255,255,0.86)',
      borderWidth: 1,
      borderColor: GLASS_LINE,
      overflow: 'hidden' as const,
    },
  ];
  const inner = (
    <>
      {on && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
          {superOn ? (
            <>
              <SuperGlass radius={radius} tint="rgba(255,255,255,0.12)" />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.52)' }]} />
            </>
          ) : (
            <>
              <BlurView
                blurTarget={target ?? undefined}
                intensity={intensity}
                tint="light"
                blurMethod="dimezisBlurView"
                style={StyleSheet.absoluteFill}
              />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.10)' }]} />
            </>
          )}
          <View style={styles.sheen} />
        </View>
      )}
      {children}
    </>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={merged}>
        {inner}
      </Pressable>
    );
  }
  return <View style={merged}>{inner}</View>;
}

export function GlassSurface({
  radius = 16,
  intensity = 48,
  tint = 'light',
  border = true,
  pill = false,
}: {
  radius?: number;
  intensity?: number;
  tint?: 'light' | 'dark' | 'default';
  border?: boolean;
  /** 胶囊控件: 圆角取半个高度, 与底栏 tab 同款胶囊(SuperGlass 材质也同步) */
  pill?: boolean;
}) {
  const mode = useUiMode();
  const blurOff = useNightGlassDisabled();
  const superOn = useSuperGlass();
  const clay = usePresetId() === 'clay' && mode === 'glass';
  if (clay) {
    // 轻拟物: 与背景同色系的凸起面 + 左上亮/右下暗的双向柔光, 不用描边区分层级
    const r = pill ? 999 : radius;
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: r,
            backgroundColor: CLAY.surface,
            boxShadow: pill ? CLAY.shadowSmall : CLAY.shadow,
          },
        ]}
      />
    );
  }
  if (mode !== 'glass' || blurOff) return null;
  const r = pill ? 999 : radius;
  // SuperGlass 模式: 换成原生液态玻璃材质, 彻底避开 expo-blur 的白色覆盖膜
  if (superOn) return <SuperGlass radius={r} />;
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: r, overflow: 'hidden' }]}>
      {/* 普通玻璃: 不用 BlurView —— 没有 blurTarget 时它本就不会模糊, 传根视图又会因递归取背景而闪退 */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.22)' }]} />
      <View style={styles.sheen} />
      {border && (
        <View style={[StyleSheet.absoluteFill, { borderRadius: r, borderWidth: 1, borderColor: GLASS_LINE }]} />
      )}
    </View>
  );
}

/**
 * 液态玻璃卡片: 与「我的」页同款材质(原生模糊 + 白色薄染 + 顶部高光)。
 * 同时承担卡片底色: 玻璃模式半透明透出壁纸, 其他模式用主题卡片色。
 * 替代「View 不透明底色 + GlassSurface」的写法, 避免白底盖住模糊层。
 */
export function GlassCard({
  radius = 14,
  style,
  onPress,
  disabled,
  children,
}: {
  radius?: number;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const colors = useTheme();
  const mode = useUiMode();
  const blurOff = useNightGlassDisabled();
  const superOn = useSuperGlass();
  const clay = usePresetId() === 'clay' && mode === 'glass';
  const on = mode === 'glass' && !blurOff && !clay;
  const merged = [
    style,
    { borderRadius: radius, overflow: 'hidden' as const },
    clay
      ? { backgroundColor: CLAY.surface, boxShadow: CLAY.shadow, borderWidth: 0 }
      : on
        ? superOn
          ? { backgroundColor: 'transparent', borderWidth: 0 }
          : { backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: GLASS_LINE }
        : { backgroundColor: colors.backgroundElement },
  ];
  const inner = (
    <>
      {on &&
        (superOn ? (
          <SuperGlass radius={radius} />
        ) : (
          <>
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.24)' }]} />
            <View pointerEvents="none" style={styles.sheen} />
          </>
        ))}
      {children}
    </>
  );
  if (onPress) {
    // 轻拟物: 卡片按压缩放, 让"软"的材质有触感; 其他主题保持原有按压行为
    if (clay) {
      return (
        <ClayPressable onPress={onPress} disabled={disabled} style={merged}>
          {inner}
        </ClayPressable>
      );
    }
    return (
      <Pressable onPress={onPress} disabled={disabled} style={merged}>
        {inner}
      </Pressable>
    );
  }
  return <View style={merged}>{inner}</View>;
}

const styles = StyleSheet.create({
  sheen: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
});
