export type ScriptMode = 'monologue' | 'dialogue';

export type AccuracyMode = 'relaxed' | 'actor' | 'word_perfect';

export type GameMode =
  | 'campaign'
  | 'monologue'
  | 'dialogue'
  | 'random_cue'
  | 'weakness'
  | 'performance'
  | 'daily_review';

export type LearningStage = 1 | 2 | 3 | 4 | 5;

export interface CharacterConfig {
  name: string;
  voiceURI?: string;
  rate: number;
  pitch: number;
  objective?: string;
}

export interface ScriptLine {
  id: string;
  index: number;
  type: 'dialogue' | 'stage_direction';
  character: string;
  text: string;
  sceneTitle: string;
  beatTitle: string;
  objective?: string;
  memoryCue?: string;
  isImportantCue?: boolean;
}

export interface ScriptProject {
  id: string;
  title: string;
  author?: string;
  mode: ScriptMode;
  rawText: string;
  sceneContext: string;
  characterBackground: string;
  deadline?: string; // ISO YYYY-MM-DD
  playerCharacters: string[];
  characters: CharacterConfig[];
  lines: ScriptLine[];
  aiAnalyzed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface LineProgress {
  lineId: string;
  stage: LearningStage;
  stageRepsCompleted: number;
  totalAttempts: number;
  successfulAttempts: number;
  consecutiveMisses: number;
  assistBoost: number; // 0 = normal, 1+ = extra words/letters revealed due to repeated mistakes
  strugglingWords: Record<string, number>; // normalized word -> miss count
  immediateMastered: boolean; // completed Stage 4
  retentionVerified: boolean; // passed Stage 5 or Daily Review after delay
  masteryScore: number; // 0..100
  easeFactor: number;
  intervalDays: number;
  nextReviewAt: number; // timestamp ms
  lastPracticedAt: number;
}

export type CampaignNodeType =
  | 'learn_line'
  | 'combine'
  | 'retention_check'
  | 'checkpoint'
  | 'full_scene';

export interface CampaignNode {
  id: string;
  index: number;
  type: CampaignNodeType;
  title: string;
  subtitle: string;
  beatTitle: string;
  lineIds: string[];
}

export interface CampaignNodeRecord {
  completed: boolean;
  bestAccuracy: number;
  completedAt?: number;
}

export interface ProjectProgress {
  projectId: string;
  lines: Record<string, LineProgress>;
  nodes: Record<string, CampaignNodeRecord>;
  lastNodeId?: string;
  fullScenePerformances: number;
  bestPerformanceAccuracy: number;
}

export interface StageRepConfig {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
}

export type SpeechEngineMode = 'whisper_local' | 'web_speech';

export interface AppSettings {
  speechEngine: SpeechEngineMode;
  accuracyMode: AccuracyMode;
  stageReps: StageRepConfig;
  soundEnabled: boolean;
  handsFreeMode: boolean;
  readerPauseMs: number;
  autoAdvanceDelayMs: number;
  silenceSubmitMs: number;
  showBeatNotes: boolean;
}

export interface SessionSummary {
  id: string;
  projectId: string;
  projectTitle: string;
  mode: GameMode;
  timestamp: number;
  attemptsCount: number;
  passedCount: number;
  averageAccuracy: number;
  xpEarned: number;
  linesMasteredNow: number;
  retentionVerifiedCount: number;
  newlyUnlockedAchievements: string[];
  weakWords: string[];
}

export interface UserProfile {
  xp: number;
  level: number;
  currentStreak: number;
  bestStreak: number;
  dailyGoalLines: number;
  todayLinesCompleted: number;
  lastActiveDate: string; // YYYY-MM-DD
  unlockedAchievements: string[];
  settings: AppSettings;
  sessionHistory: SessionSummary[];
}

export type TokenMatchStatus =
  | 'correct'
  | 'near'
  | 'missing'
  | 'incorrect'
  | 'extra'
  | 'out_of_order'
  | 'restart';

export interface AlignedToken {
  expected?: string; // original display token with punctuation
  spoken?: string;
  normalizedExpected?: string;
  normalizedSpoken?: string;
  status: TokenMatchStatus;
}

export interface AlignmentResult {
  accuracy: number; // 0..100
  passed: boolean;
  tokens: AlignedToken[];
  expectedWordCount: number;
  matchedCount: number;
  missedWords: string[];
  incorrectWords: string[];
  extraCount: number;
  orderErrors: number;
  restartsDetected: number;
  feedbackSummary: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  speechEngine: 'whisper_local',
  accuracyMode: 'actor',
  stageReps: {
    1: 3,
    2: 2,
    3: 2,
    4: 2,
    5: 1,
  },
  soundEnabled: true,
  handsFreeMode: true,
  readerPauseMs: 550,
  autoAdvanceDelayMs: 1100,
  silenceSubmitMs: 2400,
  showBeatNotes: true,
};
