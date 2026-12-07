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

export type QuestionKind = 'cloze' | 'choice';

export interface ChoiceOption {
  key: string;
  text: string;
}

export interface KnowledgePoint {
  id: string;
  chapter: string;
  section: string;
  topic: string;
  title: string;
  content: string;
  page: number;
  /** 题型：缺省或 'cloze' 为随机挖空题；'choice' 为单选/多选题 */
  kind?: QuestionKind;
  blanks: ClozeSpan[];
  /** 仅 kind === 'choice' 使用 */
  options?: ChoiceOption[];
  correctAnswers?: string[];
  multi?: boolean;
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

export interface SyncConfig {
  /** 私有数据同步仓库，例如 KnoWsea/wenzhi-memo-sync */
  repo: string;
  /** 仅限该私有数据仓 Contents 读写的 Fine-grained PAT（仅存本地，绝不进代码） */
  token: string;
  updatedAt: number;
}

export interface ConfuseGroup {
  id: string;
  name: string;
  pointIds: string[];
  /** 可选辨析口诀或区分要点 */
  tip?: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserPreferencesSnapshot {
  practiceMode: PracticeMode;
  clozeDensity: ClozeDensity;
  theme: ThemeId;
}

export interface UserProgressPayload {
  ebbinghaus: Record<string, EbbinghausRecord>;
  practicedIds: string[];
  dailyStats: Record<string, DailyStats>;
  lastMasks: Record<string, string>;
  preferences: UserPreferencesSnapshot;
  /** 记录被用户主动移出错题本的条目时间戳，防多设备合并复活 */
  deletedWrongAt: Record<string, number>;
  /** 记录每道题最近一次答对时间戳（用于 24 小时冷却防重复出题） */
  lastCorrectAt?: Record<string, number>;
  /** 记录被用户主动标记「已记熟」的截止时间戳（0=已恢复，超大值=永久不再展示） */
  snoozedUntil?: Record<string, number>;
  /** 记录「已记熟」/「恢复出题」最后操作时间戳，用于多设备云同步准确合并 */
  snoozedUpdatedAt?: Record<string, number>;
  /** 每道题的个人备注（查词释义、助记口诀等），支持多设备云同步 */
  notes?: Record<string, string>;
  /** 每道题备注最后更新时间戳（用于多设备准确合并与清空同步） */
  notesUpdatedAt?: Record<string, number>;
  /** 易混对比组（按组 ID 索引），支持多设备云同步 */
  confuseGroups?: Record<string, ConfuseGroup>;
  /** 已删除易混对比组的时间戳墓碑，防多设备合并复活 */
  deletedConfuseGroupAt?: Record<string, number>;
  /** 记录全量清空进度时间戳，防多设备合并回滚 */
  resetAt: number;
  updatedAt: number;
}

export interface CloudUserFile {
  schemaVersion: 1;
  username: string;
  usernameKey: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
  lastDevice?: string;
  progress: UserProgressPayload;
}

export interface AuthSession {
  username: string;
  usernameKey: string;
  passwordSalt: string;
  passwordHash: string;
  loggedInAt: number;
  lastSyncedAt: number | null;
  remoteSha: string | null;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
