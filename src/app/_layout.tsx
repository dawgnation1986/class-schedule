import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, type View } from 'react-native';
import { Stack } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';

import { AnimatedSplashOverlay } from '@/components/brand/animated-icon';
import { BlurTargetProvider } from '@/components/glass/glass-surface';
import { UpdatePrompt } from '@/components/update/update-prompt';
import { NoticePrompt } from '@/components/dialogs/notice-prompt';
import { CoachTour, startCoachTour, shouldShowTour } from '@/components/onboarding/tour';
import { OnboardingModal, shouldShowOnboarding } from '@/components/onboarding/onboarding';
import { AgreementModal, shouldShowAgreement } from '@/components/onboarding/agreement';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { BackgroundLayer, GlassWallpaper, primeBackground } from '@/lib/appearance/background';
import { registerReminderRefreshTask } from '@/lib/reminders/background-refresh';
import { primeScheduleTimes } from '@/lib/timetable/schedule-times';
import { primeThemeMode } from '@/lib/appearance/theme';
import { primeUiMode } from '@/lib/appearance/ui-mode';
import { primeSuperGlass } from '@/lib/appearance/super-glass';
import { primeMinimalMode } from '@/lib/appearance/minimal-mode';
import { primeScheduleSource } from '@/lib/timetable/schedule-source';
import { primeThemePreset } from '@/lib/appearance/theme-preset';
import { primeNightGlass } from '@/lib/appearance/night-glass';
import { primeGlassSkin } from '@/lib/appearance/glass-skin';
import { primeTabBarLook } from '@/lib/appearance/tab-bar-style';
import { requestClassAccess, resetAccessAndEnsureDirs } from '@/lib/storage/class-folder';
import { writeCacheSnapshot } from '@/lib/storage/cache-snapshot';
import { checkGradeUpdates, initNotifications, maintainNotifications, primeReminders, refreshTimetableAndRemind } from '@/lib/reminders/notifications';
import { runNotifySelfCheck } from '@/lib/reminders/notify-log';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  // expo-blur 57: Android 的 BlurView 必须指向一个 BlurTargetView 才会真的模糊
  const blurTargetRef = useRef<View>(null);
  // 首次启动三步流程: 图文教程 → 用户协议 → 交互式新手引导
  const [flow, setFlow] = useState<'onboarding' | 'agreement' | null>(null);

  // 从后台回到前台: 静默拉一次最新课表并重排提醒(临时调课/换教室能及时生效)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let prev = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      const cameBack = prev === 'background' && next === 'active';
      prev = next;
      if (cameBack) void refreshTimetableAndRemind();
    });
    return () => sub.remove();
  }, []);

  // 启动时预热作息时间表/外观模式/自定义背景, 并自动创建/修复通知渠道 + 请求通知权限
  useEffect(() => {
    void primeScheduleTimes();
    void primeThemeMode();
    void primeUiMode();
    void primeSuperGlass();
    void primeMinimalMode();
    void primeScheduleSource();
    void primeThemePreset();
    void primeNightGlass();
    void primeGlassSkin();
    void primeTabBarLook();
    void primeBackground();
    // 注册后台补排: 系统空闲时每天重排一次未来提醒, 兜底"多天没打开 App"
    void registerReminderRefreshTask();
    // 先做通知维护(升级/重装时重建渠道并重置授权引导), 再申请权限并引导自启动
    void maintainNotifications().then(async (r) => {
      await initNotifications();
      // 维护时还没有权限(首次安装): 授权后补排一次提醒
      if (r.permission !== 'granted') void primeReminders();
      void checkGradeUpdates();
      // 通知自检: 每天最多一次, 结果写入 /Class/日志/通知自检-*.log, 不弹通知时有据可查
      void runNotifySelfCheck('启动自检');
    });
    // /Class 公共目录: 建齐子目录并写课表缓存快照; 未授权时仅首次自动跳系统授权页
    void resetAccessAndEnsureDirs().then((ok) => {
      void writeCacheSnapshot();
      if (!ok && Platform.OS === 'android') {
        void AsyncStorage.getItem('class-perm-auto-v2').then((asked) => {
          if (!asked) {
            void AsyncStorage.setItem('class-perm-auto-v2', '1');
            void shouldShowAgreement().then((needAgree) => {
              if (!needAgree) void requestClassAccess();
            });
          }
        });
      }
    });
    // 首次启动: 图文教程 → 用户协议(拒绝则退出) → 新手引导
    (async () => {
      // 协议未同意: 先图文(未看过才弹)再协议
      if (await shouldShowAgreement()) {
        if (await shouldShowOnboarding()) setFlow('onboarding');
        else setFlow('agreement');
        return;
      }
      // 协议已同意的老用户: 未看过交互式引导则触发
      if (await shouldShowTour()) startCoachTour();
    })();
    // 从系统授权页返回前台时重测权限: 授权立即生效, 无需重启 App
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void resetAccessAndEnsureDirs().then((ok) => ok && void writeCacheSnapshot());
    });
    return () => sub.remove();
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <BlurTargetProvider target={blurTargetRef}>
        {/* 背景 + 页面内容作为模糊源(底栏/弹窗的玻璃从这里面取景) */}
        <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
          {/* 液态玻璃: 最底层模糊流光壁纸(无自定义背景时显示) */}
          <GlassWallpaper />
          {/* 自定义背景图层(页面背景透明时露出) */}
          <BackgroundLayer />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: 'transparent' },
              // 页面切换过渡: 右侧滑入 + 返回手势, 全平台统一
              animation: 'slide_from_right',
              animationDuration: 220,
              gestureEnabled: true,
            }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="sponsor" />
            <Stack.Screen name="notices" />
            <Stack.Screen name="news" />
            <Stack.Screen name="welfare" />
            <Stack.Screen name="temp-query" />
            <Stack.Screen name="portal-page" />
            <Stack.Screen name="todos" />
            <Stack.Screen name="gpa" />
            <Stack.Screen name="timetable-ocr" />
            <Stack.Screen name="timetable-week" />
            <Stack.Screen name="timetable-edit" />
            <Stack.Screen name="timetable-export" />
            <Stack.Screen name="timetable-source" />
            <Stack.Screen name="profile-edit" />
            <Stack.Screen name="cloud-backup" />
            <Stack.Screen name="about-project" />
            <Stack.Screen name="today" />
          </Stack>
        </BlurTargetView>
        <AnimatedSplashOverlay />
        <UpdatePrompt />
        <NoticePrompt />
        {/* 交互式新手引导(全屏遮罩层, 首次启动自动/教程设置手动) */}
        <CoachTour />
        {/* 首次启动: 图文教程 → 用户协议 */}
        <OnboardingModal visible={flow === 'onboarding'} onClose={() => setFlow('agreement')} />
        <AgreementModal
          visible={flow === 'agreement'}
          mode="gate"
          onAccepted={() => {
            setFlow(null);
            // 等协议弹窗完全关闭后再启动引导, 否则两个 Modal 叠加会把引导步骤顶掉
            setTimeout(() => {
              void shouldShowTour().then((f) => f && startCoachTour());
            }, 450);
          }}
        />
      </BlurTargetProvider>
    </ThemeProvider>
  );
}
