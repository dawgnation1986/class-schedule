/**
 * 液态玻璃标签栏: 原生导航器 (react-native-bottom-tabs) + 原生玻璃 TabBar
 *
 * 玻璃部分用 expo-android-glass-view:
 * - Android 13+ 由 GlassBackdropSource 把页面内容录进 RenderNode, 玻璃直接采样,
 *   不存在 expo-blur 那种 "alpha = 0.44 x intensity" 的白色覆盖膜
 * - 边缘折射(refraction)、模糊、染色、可拖拽水滴全部由 Jetpack Compose 原生绘制
 * - Android 17 QPR / SDK 37.2+ 直接使用系统 setBackdropRenderEffect, 效果更接近 iOS 26
 * - 低版本自动退化为 fallbackColor 平面, 不会崩溃
 *
 * 空处发黑的修复: 采样源里必须自带背景图层。之前 Wallpaper/自定义背景只画在采样源外面,
 * 源里空白处是透明的, 玻璃采样到透明再合成就是黑色(有内容处能透、空处发黑)。
 * 现在把同一套背景再铺一份到源内, 空处采样到的是壁纸/流光, 不再是黑。
 */
import { useEffect, useState } from 'react';
import { usePathname, useRouter, withLayoutContext } from 'expo-router';
import { createNativeBottomTabNavigator } from '@bottom-tabs/react-navigation';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AndroidGlassTabs, GlassBackdropSource } from 'expo-android-glass-view';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, {
  FadeInDown,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { BackgroundLayer, GlassWallpaper } from '@/lib/appearance/background';
import { useUiMode } from '@/hooks/use-ui-mode';
import { usePresetId } from '@/hooks/use-preset-id';
import { CLAY } from '@/constants/theme';

const { Navigator } = createNativeBottomTabNavigator();
const Tabs = withLayoutContext(Navigator);

/** 原生玻璃底栏高度(与库的默认 64dp 胶囊一致) */
const BAR_H = 64;

const ITEMS = [
  { route: '/home', label: '主站', icon: 'compass-outline', active: 'compass' },
  { route: '/timetable', label: '课表', icon: 'calendar-outline', active: 'calendar' },
  { route: '/profile', label: '我的', icon: 'person-outline', active: 'person' },
] as const;

/** 悬浮玻璃底栏: 原生玻璃胶囊 + 可拖拽水滴 */
function GlassTabBar() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const activeIndex = Math.max(
    0,
    ITEMS.findIndex((i) => pathname === i.route || pathname.startsWith(`${i.route}/`)),
  );

  return (
    <AndroidGlassTabs
      backdropSource="screen"
      selectedIndex={activeIndex}
      onTabSelected={(i) => router.navigate(ITEMS[i].route as never)}
      accentColor="#2563EB"
      theme="light"
      glassEffectStyle="clear"
      tintColor="rgba(255,255,255,0.10)"
      fallbackColor="rgba(246,249,255,0.55)"
      style={[styles.bar, { bottom: Math.max(insets.bottom, 10) }]}>
      {ITEMS.map((item, i) => {
        const on = i === activeIndex;
        return (
          <View key={item.route} style={styles.item}>
            <Ionicons
              name={(on ? item.active : item.icon) as never}
              size={24}
              color={on ? '#2563EB' : 'rgba(60,60,67,0.62)'}
            />
            <Text style={[styles.label, { color: on ? '#2563EB' : 'rgba(60,60,67,0.62)' }]}>
              {item.label}
            </Text>
          </View>
        );
      })}
    </AndroidGlassTabs>
  );
}

/** 单个 tab: 选中时图标由线性过渡为实心、轻微放大, 文字颜色渐变; 按下有回落反馈 */
function ClayTabItem({
  item,
  on,
  onPress,
}: {
  item: (typeof ITEMS)[number];
  on: boolean;
  onPress: () => void;
}) {
  const prog = useSharedValue(on ? 1 : 0);
  const press = useSharedValue(1);

  useEffect(() => {
    prog.value = withSpring(on ? 1 : 0, { damping: 14, stiffness: 220, mass: 0.6 });
  }, [on, prog]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: (1 + 0.1 * prog.value) * press.value }],
  }));
  const outlineStyle = useAnimatedStyle(() => ({ opacity: 1 - prog.value }));
  const filledStyle = useAnimatedStyle(() => ({ opacity: prog.value }));
  const textStyle = useAnimatedStyle(() => ({
    color: interpolateColor(prog.value, [0, 1], ['#7C879E', '#2563EB']),
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        press.value = withSpring(0.9, { damping: 20, stiffness: 320, mass: 0.5 });
      }}
      onPressOut={() => {
        press.value = withSpring(1, { damping: 12, stiffness: 220, mass: 0.6 });
      }}
      style={styles.clayItem}>
      <Animated.View style={iconStyle}>
        <Animated.View style={outlineStyle}>
          <Ionicons name={item.icon as never} size={23} color="#7C879E" />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, filledStyle]}>
          <Ionicons name={item.active as never} size={23} color="#2563EB" />
        </Animated.View>
      </Animated.View>
      <Animated.Text style={[styles.label, textStyle]}>{item.label}</Animated.Text>
    </Pressable>
  );
}

/** 轻拟物底栏: 同色系凸起胶囊, 选中项用内阴影"按进去", 不采样页面内容
 *  切换时内阴影指示器弹簧滑到新位置, 而不是直接跳变 */
function ClayTabBar() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [barW, setBarW] = useState(0);
  const activeIndex = Math.max(
    0,
    ITEMS.findIndex((i) => pathname === i.route || pathname.startsWith(`${i.route}/`)),
  );
  // 栏内左右各 6 的 padding, 三个 item 等宽; item 自身左右各 3 margin
  const slot = barW > 0 ? (barW - 12) / ITEMS.length : 0;
  const x = useSharedValue(0);
  const ready = useSharedValue(0);

  useEffect(() => {
    x.value = withSpring(activeIndex * slot, { damping: 20, stiffness: 220, mass: 0.7 });
    ready.value = withTiming(slot > 0 ? 1 : 0, { duration: 180 });
  }, [activeIndex, slot, x, ready]);

  const indStyle = useAnimatedStyle(() => ({
    opacity: ready.value,
    width: Math.max(slot - 6, 0),
    transform: [{ translateX: x.value }],
  }));

  return (
    <Animated.View
      entering={FadeInDown.duration(320)}
      style={[styles.clayBar, { bottom: Math.max(insets.bottom, 10) }]}
      onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
      <Animated.View pointerEvents="none" style={[styles.clayIndicator, indStyle]} />
      {ITEMS.map((item, i) => (
        <ClayTabItem
          key={item.route}
          item={item}
          on={i === activeIndex}
          onPress={() => router.navigate(item.route as never)}
        />
      ))}
    </Animated.View>
  );
}

/** 液态玻璃悬浮底栏为页面内容预留的底部高度(不含页面自身 padding) */
export function useGlassTabReserve(): number {
  const mode = useUiMode();
  const insets = useSafeAreaInsets();
  return mode === 'glass' || mode === 'night' ? BAR_H + 12 + Math.max(insets.bottom, 10) + 16 : 0;
}

/** 三个 tab 页(底栏由各模式自己渲染) */
function TabScreens({ hideBar }: { hideBar: boolean }) {
  return (
    <Tabs tabBar={hideBar ? () => null : undefined} hapticFeedbackEnabled={true} sidebarAdaptable={false}>
      <Tabs.Screen
        name="home"
        options={{
          title: '主站',
          sceneStyle: { backgroundColor: 'transparent' },
          tabBarIcon: () => require('@/assets/images/tabIcons/explore.png'),
        }}
      />
      <Tabs.Screen
        name="timetable"
        options={{
          title: '课表',
          sceneStyle: { backgroundColor: 'transparent' },
          tabBarIcon: () => require('@/assets/images/tabIcons/home.png'),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我的',
          sceneStyle: { backgroundColor: 'transparent' },
          tabBarIcon: () => require('@/assets/images/tabIcons/person.png'),
        }}
      />
    </Tabs>
  );
}

export default function NightTabs() {
  const mode = useUiMode();
  const clay = usePresetId() === 'clay' && mode === 'glass';
  const glass = !clay && (mode === 'glass' || mode === 'night');
  if (clay) {
    return (
      <View style={{ flex: 1 }}>
        <TabScreens hideBar />
        <ClayTabBar />
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      {/* 玻璃的采样源: 背景 + 三个 tab 页的内容; 底栏必须放在它外面, 否则会采到自己 */}
      <GlassBackdropSource name="screen" style={{ flex: 1 }}>
        {/* 源内的背景副本: 让"没有内容的地方"也采到壁纸, 而不是透明(透明=黑) */}
        {glass && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <GlassWallpaper />
            <BackgroundLayer />
          </View>
        )}
        <TabScreens hideBar={glass} />
      </GlassBackdropSource>
      {glass && <GlassTabBar />}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: BAR_H,
  },
  clayBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: BAR_H,
    borderRadius: BAR_H / 2,
    backgroundColor: CLAY.surface,
    boxShadow: CLAY.shadow,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  clayItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    marginHorizontal: 3,
    borderRadius: 999,
  },
  // 选中指示器: 内阴影"按进去"的凹槽, 位置/宽度由动画驱动
  clayIndicator: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    left: 6,
    borderRadius: 999,
    backgroundColor: CLAY.surfaceSoft,
    boxShadow: CLAY.inset,
  },
  item: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  label: { fontSize: 11, fontWeight: '600' },
});
