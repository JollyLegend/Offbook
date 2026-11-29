import { ProjectProgress, UserProfile } from '../types/offbook';

export interface LevelInfo {
  level: number;
  title: string;
  currentXp: number;
  levelFloorXp: number;
  nextLevelXp: number;
  progressPercent: number;
}

const LEVEL_TITLES = [
  'Table Read',
  'First Rehearsal',
  'Blocking Pass',
  'Stumble-Through',
  'Prompt Book',
  'Half Off-Book',
  'Off-Book',
  'Cue-to-Cue',
  'Tech Week',
  'Dress Rehearsal',
  'Opening Night',
  'Lead Player',
  'Stage Veteran',
];

export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  // Gentle quadratic curve: L2=120, L3=280, L4=480, L5=720...
  return Math.round(80 * (level - 1) + 40 * (level - 1) * (level - 1));
}

export function getLevelInfo(xp: number): LevelInfo {
  let level = 1;
  while (xp >= xpRequiredForLevel(level + 1) && level < 30) {
    level++;
  }
  const levelFloorXp = xpRequiredForLevel(level);
  const nextLevelXp = xpRequiredForLevel(level + 1);
  const span = Math.max(1, nextLevelXp - levelFloorXp);
  const progressPercent = Math.min(100, Math.round(((xp - levelFloorXp) / span) * 100));
  const title = LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, level - 1)];

  return {
    level,
    title,
    currentXp: xp,
    levelFloorXp,
    nextLevelXp,
    progressPercent,
  };
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  xpBonus: number;
}

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'first_line',
    title: 'First Line Spoken',
    description: 'Complete your first accurate spoken rehearsal attempt.',
    xpBonus: 25,
  },
  {
    id: 'word_perfect',
    title: 'Word Perfect',
    description: 'Deliver a line with 100% verbatim accuracy.',
    xpBonus: 40,
  },
  {
    id: 'from_memory',
    title: 'Off the Page',
    description: 'Advance a line through Stage 4 completely from memory.',
    xpBonus: 60,
  },
  {
    id: 'streak_5',
    title: 'In the Pocket',
    description: 'Reach a streak of 5 consecutive successful deliveries.',
    xpBonus: 50,
  },
  {
    id: 'streak_12',
    title: 'Unshakeable Rhythm',
    description: 'Reach a streak of 12 consecutive successful deliveries.',
    xpBonus: 100,
  },
  {
    id: 'retention_verified',
    title: 'Long-Term Recall',
    description: 'Pass a Stage 5 Retention Check or Daily Review from memory.',
    xpBonus: 75,
  },
  {
    id: 'weakness_conquered',
    title: 'Trouble Spot Cleared',
    description: 'Deliver a previously missed word cleanly on a follow-up attempt.',
    xpBonus: 45,
  },
  {
    id: 'checkpoint_clear',
    title: 'Beat Locked',
    description: 'Complete a cumulative beat checkpoint unassisted.',
    xpBonus: 80,
  },
  {
    id: 'dialogue_partner',
    title: 'Scene Partner',
    description: 'Complete a rehearsal session with the synthetic voice reader.',
    xpBonus: 55,
  },
  {
    id: 'full_scene',
    title: 'Curtain Up',
    description: 'Perform a full scene from start to finish in Performance or Full Scene mode.',
    xpBonus: 150,
  },
];

export function evaluateAchievements(params: {
  profile: UserProfile;
  allProgress: Record<string, ProjectProgress>;
  latestAccuracy: number;
  improvedWeakWord: boolean;
  retentionVerifiedNow: boolean;
  checkpointCleared?: boolean;
  dialogueCompleted?: boolean;
  fullSceneCompleted?: boolean;
}): AchievementDefinition[] {
  const unlocked = new Set(params.profile.unlockedAchievements);
  const newlyUnlocked: AchievementDefinition[] = [];

  const grant = (id: string) => {
    if (unlocked.has(id)) return;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) {
      unlocked.add(id);
      newlyUnlocked.push(def);
    }
  };

  if (params.latestAccuracy > 0) grant('first_line');
  if (params.latestAccuracy === 100) grant('word_perfect');
  if (params.profile.currentStreak >= 5 || params.profile.bestStreak >= 5) grant('streak_5');
  if (params.profile.currentStreak >= 12 || params.profile.bestStreak >= 12) grant('streak_12');
  if (params.retentionVerifiedNow) grant('retention_verified');
  if (params.improvedWeakWord) grant('weakness_conquered');
  if (params.checkpointCleared) grant('checkpoint_clear');
  if (params.dialogueCompleted) grant('dialogue_partner');
  if (params.fullSceneCompleted) grant('full_scene');

  // Check if any line across projects has reached immediateMastered
  for (const proj of Object.values(params.allProgress)) {
    for (const lp of Object.values(proj.lines)) {
      if (lp.immediateMastered) {
        grant('from_memory');
      }
      if (lp.retentionVerified) {
        grant('retention_verified');
      }
    }
  }

  return newlyUnlocked;
}

export function calculateAttemptXp(params: {
  passed: boolean;
  accuracy: number;
  stage: number;
  stageAdvanced: boolean;
  retentionVerifiedNow: boolean;
  improvedWeakWord: boolean;
  streak: number;
}): number {
  if (!params.passed) return 0; // Reward recall, improvement & retention — never idle clicks

  let xp = 12 + params.stage * 5;
  if (params.accuracy === 100) xp += 10;
  else if (params.accuracy >= 94) xp += 5;
  if (params.stageAdvanced) xp += 20;
  if (params.retentionVerifiedNow) xp += 35;
  if (params.improvedWeakWord) xp += 12;
  xp += Math.min(20, params.streak * 2);

  return xp;
}
