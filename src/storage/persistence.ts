import {
  DEFAULT_SETTINGS,
  ProjectProgress,
  ScriptProject,
  UserProfile,
} from '../types/offbook';
import { createDemoScripts } from './demoScripts';

const STORAGE_KEY = 'offbook_studio_state_v1';

export interface PersistedState {
  version: number;
  projects: ScriptProject[];
  activeProjectId: string | null;
  progressByProject: Record<string, ProjectProgress>;
  profile: UserProfile;
}

export function todayIsoString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createInitialProfile(): UserProfile {
  return {
    xp: 0,
    level: 1,
    currentStreak: 0,
    bestStreak: 0,
    dailyGoalLines: 6,
    todayLinesCompleted: 0,
    lastActiveDate: todayIsoString(),
    unlockedAchievements: [],
    settings: { ...DEFAULT_SETTINGS, stageReps: { ...DEFAULT_SETTINGS.stageReps } },
    sessionHistory: [],
  };
}

export function createInitialState(): PersistedState {
  const demos = createDemoScripts();
  return {
    version: 1,
    projects: demos,
    activeProjectId: demos[0]?.id ?? null,
    progressByProject: {},
    profile: createInitialProfile(),
  };
}

export function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialState();
      savePersistedState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const fallback = createInitialState();

    const projects =
      Array.isArray(parsed.projects) && parsed.projects.length > 0
        ? parsed.projects
        : fallback.projects;

    const mergedProfile: UserProfile = {
      ...createInitialProfile(),
      ...(parsed.profile ?? {}),
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.profile?.settings ?? {}),
        stageReps: {
          ...DEFAULT_SETTINGS.stageReps,
          ...(parsed.profile?.settings?.stageReps ?? {}),
        },
      },
      sessionHistory: Array.isArray(parsed.profile?.sessionHistory)
        ? parsed.profile!.sessionHistory
        : [],
      unlockedAchievements: Array.isArray(parsed.profile?.unlockedAchievements)
        ? parsed.profile!.unlockedAchievements
        : [],
    };

    // Reset daily counter cleanly if it's a new calendar day
    const today = todayIsoString();
    if (mergedProfile.lastActiveDate !== today) {
      mergedProfile.todayLinesCompleted = 0;
      mergedProfile.lastActiveDate = today;
    }

    const activeProjectId =
      parsed.activeProjectId && projects.some((p) => p.id === parsed.activeProjectId)
        ? parsed.activeProjectId
        : projects[0]?.id ?? null;

    return {
      version: 1,
      projects,
      activeProjectId,
      progressByProject: parsed.progressByProject ?? {},
      profile: mergedProfile,
    };
  } catch {
    return createInitialState();
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Could not persist OFFBOOK state to localStorage:', err);
  }
}

export function exportStateBackup(state: PersistedState): string {
  return JSON.stringify(state, null, 2);
}
