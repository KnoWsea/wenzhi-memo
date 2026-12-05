export type BlankCategory =
  | '核心概念'
  | '高频定性'
  | '易混主体'
  | '时间数字'
  | '著作会议'
  | '法条权限'
  | '人物史实'
  | '逻辑关系';

export interface ClozeSpan {
  start: number;
  end: number;
  text: string;
  category: BlankCategory;
  weight: 1 | 2 | 3;
  distractors: string[];
}

export interface KnowledgePoint {
  id: string;
  chapter: string;
  section: string;
  topic: string;
  title: string;
  content: string;
  page: number;
  blanks: ClozeSpan[];
  examTip: string;
}

export interface KnowledgeBank {
  dataVersion: string;
  sourceTitle: string;
  updatedAt: string;
  totalCount: number;
  items: KnowledgePoint[];
}

export type PracticeMode = 'pick' | 'type' | 'reveal';
export type ClozeDensity = 'light' | 'standard' | 'hard';
export type ThemeId = 'strawberry' | 'matcha' | 'seasalt' | 'taro';

export interface EbbinghausRecord {
  pointId: string;
  /** 0..7 对应 8 个艾宾浩斯巩固阶段，8 表示已完全牢记 */
  stage: number;
  wrongCount: number;
  correctStreak: number;
  lastWrongAt: number;
  lastReviewedAt: number;
  nextReviewAt: number;
  /** 最近一次答错的挖空词，方便针对性复习 */
  missedWords: string[];
  mastered: boolean;
}

export interface DailyStats {
  /** YYYY-MM-DD */
  date: string;
  practicedCount: number;
  correctCount: number;
  reviewedCount: number;
}

export interface VersionManifest {
  appVersion: string;
  versionCode: number;
  /** 前端资源包热更新版本（仅变动界面/交互/题库时递增，无需重新安装 APK！） */
  bundleVersion?: string;
  bundleUrl?: string;
  bundleUrls?: string[];
  dataVersion: string;
  updatedAt: string;
  releaseTitle: string;
  releaseNotes: string[];
  forceUpdate: boolean;
  androidDownloadUrl: string;
  androidDownloadUrls?: string[];
  iosDownloadUrl: string;
  dataUrl: string;
}

export interface UpdateCheckResult {
  hasAppUpdate: boolean;
  hasBundleUpdate: boolean;
  hasDataUpdate: boolean;
  manifest: VersionManifest | null;
  checkedAt: number;
  error?: string;
}

export interface AppSettings {
  practiceMode: PracticeMode;
  clozeDensity: ClozeDensity;
  theme: ThemeId;
  /** 服务端更新检查地址，例如 KnoWsea/wenzhi-memo */
  updateServerUrl: string;
  autoCheckUpdate: boolean;
  /** 记录已点击“暂不更新”的版本 key，避免反复打扰 */
  dismissedUpdateKey: string;
}
