/**
 * App 入口: 先注册 Android 桌面小组件的 Headless JS 任务, 再交给 expo-router。
 * 小组件原生模块只存在于原生包中(Expo Go 没有), 这里用 try/catch 兜住。
 */
const { Platform } = require('react-native');

if (Platform.OS === 'android') {
  try {
    require('./src/lib/widget/widget').registerClassScheduleWidget();
  } catch {
    // Expo Go / 未安装原生模块时忽略
  }
  // 后台补排提醒: 必须在入口就定义任务, 后台被唤醒时不会渲染任何页面
  try {
    require('./src/lib/reminders/background-refresh');
  } catch {
    // 后台任务模块不可用时忽略, 不影响前台提醒
  }
}

require('expo-router/entry');
