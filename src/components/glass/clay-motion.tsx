/** 轻拟物动效: 按压缩放与页面入场
 *  只在「轻拟物」主题(预设 clay + 界面模式 glass)下生效, 其他主题完全不改变原有交互。
 *  动效走 Reanimated 的 UI 线程, 不阻塞 JS, 弹簧参数偏柔和, 与 clay 的双向柔光质感一致。 */
import { type ReactNode, useCallback } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useFocusEffect } from 'expo-router';

import { usePresetId } from '@/hooks/use-preset-id';
import { useUiMode } from '@/hooks/use-ui-mode';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** 卡片/按钮按压: 按下轻柔缩到 0.96, 松开回弹; 用于替代普通 Pressable */
export function ClayPressable({
  onPress,
  disabled,
  style,
  children,
  ...rest
}: PressableProps & { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const clay = usePresetId() === 'clay' && useUiMode() === 'glass';
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      onPress={onPress}
      disabled={disabled}
      onPressIn={(e) => {
        if (clay) scale.value = withSpring(0.96, { damping: 22, stiffness: 320, mass: 0.5 });
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (clay) scale.value = withSpring(1, { damping: 12, stiffness: 220, mass: 0.6 });
        rest.onPressOut?.(e);
      }}
      style={[style, clay && anim]}>
      {children}
    </AnimatedPressable>
  );
}

/** 页面入场: 每次 tab 获得焦点时轻微上浮 + 淡入, 切页不再是硬切 */
export function ClayScreenEntrance({ children }: { children: ReactNode }) {
  const clay = usePresetId() === 'clay' && useUiMode() === 'glass';
  const opacity = useSharedValue(1);
  const translateY = useSharedValue(0);

  useFocusEffect(
    useCallback(() => {
      if (!clay) return;
      opacity.value = 0;
      translateY.value = 12;
      opacity.value = withTiming(1, { duration: 240, easing: Easing.out(Easing.quad) });
      translateY.value = withSpring(0, { damping: 20, stiffness: 180, mass: 0.7 });
    }, [clay, opacity, translateY]),
  );

  const anim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  if (!clay) return <>{children}</>;
  return <Animated.View style={[{ flex: 1 }, anim]}>{children}</Animated.View>;
}
