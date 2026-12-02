/**
 * 应用变体: full=完整版 / mini=迷你版(只保留课表、天气、作息、通知)
 * mini 分支只在 app.json 的 extra.variant 标记, 代码与完整版共用;
 * 未标记时一律按完整版运行, 保证完整版行为不变。
 */
import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { variant?: string };

export const IS_MINI = extra.variant === 'mini';

/** 设置页等处的自称 */
export const APP_TITLE = IS_MINI ? '课表助手 Mini' : '学生综合管理平台';
