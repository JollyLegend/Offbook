import { useCallback, useEffect, useState } from 'react';
import { TopNav, AppView } from './components/TopNav';
import { LibraryView } from './components/LibraryView';
import { ScriptWorkshop } from './components/ScriptWorkshop';
import { CampaignView } from './components/CampaignView';
import { RehearsalStudio } from './components/RehearsalStudio';
import { ProgressView } from './components/ProgressView';
import { buildCampaignNodes } from './engine/learningEngine';
import { getLevelInfo } from './engine/gamification';
import {
  createInitialState,
  exportStateBackup,
  loadPersistedState,
  PersistedState,
  savePersistedState,
  todayIsoString,
} from './storage/persistence';
import {
  AppSettings,
  CampaignNode,
  GameMode,
  LineProgress,
  ScriptProject,
  SessionSummary,
} from './types/offbook';

interface RehearsalLaunch {
  key: number;
  projectId: string;
  mode: GameMode;
  node?: CampaignNode;
}

export default function App() {
  const [state, setState] = useState<PersistedState>(() => loadPersistedState());
  const [activeView, setActiveView] = useState<AppView>('library');
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [rehearsal, setRehearsal] = useState<RehearsalLaunch | null>(null);

  // Persist every state change cleanly to localStorage
  useEffect(() => {
    savePersistedState(state);
  }, [state]);

  const activeProject =
    state.projects.find((p) => p.id === state.activeProjectId) ??
    state.projects[0] ??
    null;

  const handleSelectProject = useCallback((projectId: string) => {
    setState((prev) => ({ ...prev, activeProjectId: projectId }));
  }, []);

  const handleOpenCampaign = useCallback((projectId: string) => {
    setState((prev) => ({ ...prev, activeProjectId: projectId }));
    setActiveView('campaign');
  }, []);

  const handleStartMode = useCallback(
    (projectId: string, mode: GameMode, node?: CampaignNode) => {
      let resolvedNode = node;
      if (mode === 'campaign' && !resolvedNode) {
        const proj = state.projects.find((p) => p.id === projectId);
        if (proj) {
          const nodes = buildCampaignNodes(proj);
          const prog = state.progressByProject[projectId];
          resolvedNode =
            nodes.find((n) => !prog?.nodes[n.id]?.completed) ?? nodes[0];
        }
      }

      setState((prev) => ({ ...prev, activeProjectId: projectId }));
      setRehearsal({
        key: Date.now(),
        projectId,
        mode,
        node: resolvedNode,
      });
      setActiveView('rehearse');
    },
    [state.projects, state.progressByProject]
  );

  const handleQuickRehearse = useCallback(
    (projectId: string) => {
      handleStartMode(projectId, 'campaign');
    },
    [handleStartMode]
  );

  const handleNavigate = useCallback(
    (view: AppView) => {
      if (view === 'rehearse') {
        if (!activeProject) return;
        if (!rehearsal || rehearsal.projectId !== activeProject.id) {
          handleStartMode(activeProject.id, 'campaign');
          return;
        }
      }
      setActiveView(view);
    },
    [activeProject, rehearsal, handleStartMode]
  );

  const handleNewScript = useCallback(() => {
    setEditingProjectId(null);
    setActiveView('workshop');
  }, []);

  const handleEditProject = useCallback((projectId: string) => {
    setEditingProjectId(projectId);
    setActiveView('workshop');
  }, []);

  const handleSaveProject = useCallback((project: ScriptProject) => {
    setState((prev) => {
      const exists = prev.projects.some((p) => p.id === project.id);
      const projects = exists
        ? prev.projects.map((p) => (p.id === project.id ? project : p))
        : [project, ...prev.projects];
      return {
        ...prev,
        projects,
        activeProjectId: project.id,
      };
    });
    setEditingProjectId(null);
    setActiveView('campaign');
  }, []);

  const handleDeleteProject = useCallback((projectId: string) => {
    setState((prev) => {
      const projects = prev.projects.filter((p) => p.id !== projectId);
      const nextProgress = { ...prev.progressByProject };
      delete nextProgress[projectId];
      return {
        ...prev,
        projects,
        activeProjectId:
          prev.activeProjectId === projectId
            ? projects[0]?.id ?? null
            : prev.activeProjectId,
        progressByProject: nextProgress,
      };
    });
  }, []);

  const handleUpdateLineProgress = useCallback(
    (
      projectId: string,
      lineId: string,
      updated: LineProgress,
      xpDelta: number,
      passed: boolean,
      newAchievementIds: string[],
      completedNode?: { nodeId: string; accuracy: number },
      performanceAccuracy?: number
    ) => {
      setState((prev) => {
        const existingProjProg = prev.progressByProject[projectId] ?? {
          projectId,
          lines: {},
          nodes: {},
          fullScenePerformances: 0,
          bestPerformanceAccuracy: 0,
        };

        const nextNodes = { ...existingProjProg.nodes };
        if (completedNode) {
          const prevRec = nextNodes[completedNode.nodeId];
          nextNodes[completedNode.nodeId] = {
            completed: true,
            bestAccuracy: Math.max(prevRec?.bestAccuracy ?? 0, completedNode.accuracy),
            completedAt: Date.now(),
          };
        }

        const nextProjProg = {
          ...existingProjProg,
          lines: {
            ...existingProjProg.lines,
            [lineId]: updated,
          },
          nodes: nextNodes,
          lastNodeId: completedNode?.nodeId ?? existingProjProg.lastNodeId,
          fullScenePerformances:
            performanceAccuracy !== undefined
              ? existingProjProg.fullScenePerformances + 1
              : existingProjProg.fullScenePerformances,
          bestPerformanceAccuracy:
            performanceAccuracy !== undefined
              ? Math.max(existingProjProg.bestPerformanceAccuracy, performanceAccuracy)
              : existingProjProg.bestPerformanceAccuracy,
        };

        const today = todayIsoString();
        const isSameDay = prev.profile.lastActiveDate === today;
        const nextXp = prev.profile.xp + xpDelta;
        const nextLevel = getLevelInfo(nextXp).level;
        const nextStreak = passed ? prev.profile.currentStreak + 1 : 0;
        const mergedAchievements = Array.from(
          new Set([...prev.profile.unlockedAchievements, ...newAchievementIds])
        );

        return {
          ...prev,
          progressByProject: {
            ...prev.progressByProject,
            [projectId]: nextProjProg,
          },
          profile: {
            ...prev.profile,
            xp: nextXp,
            level: nextLevel,
            currentStreak: nextStreak,
            bestStreak: Math.max(prev.profile.bestStreak, nextStreak),
            lastActiveDate: today,
            todayLinesCompleted:
              (isSameDay ? prev.profile.todayLinesCompleted : 0) + (passed ? 1 : 0),
            unlockedAchievements: mergedAchievements,
          },
        };
      });
    },
    []
  );

  const handleSaveSessionSummary = useCallback((summary: SessionSummary) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        sessionHistory: [summary, ...prev.profile.sessionHistory].slice(0, 30),
      },
    }));
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        settings: {
          ...prev.profile.settings,
          ...patch,
          stageReps: patch.stageReps
            ? { ...prev.profile.settings.stageReps, ...patch.stageReps }
            : prev.profile.settings.stageReps,
        },
      },
    }));
  }, []);

  const handleUpdateDailyGoal = useCallback((dailyGoalLines: number) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        dailyGoalLines,
      },
    }));
  }, []);

  const handleExportBackup = useCallback(() => {
    const json = exportStateBackup(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `offbook-backup-${todayIsoString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [state]);

  const handleResetAllData = useCallback(() => {
    const fresh = createInitialState();
    setState(fresh);
    setRehearsal(null);
    setActiveView('library');
  }, []);

  const editingProject = editingProjectId
    ? state.projects.find((p) => p.id === editingProjectId) ?? null
    : null;

  const rehearsalProject = rehearsal
    ? state.projects.find((p) => p.id === rehearsal.projectId) ?? activeProject
    : activeProject;

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F3EFE6]">
      <TopNav
        activeView={activeView}
        onNavigate={handleNavigate}
        onNewScript={handleNewScript}
        hasActiveProject={Boolean(activeProject)}
      />

      {activeView === 'library' && (
        <LibraryView
          projects={state.projects}
          activeProjectId={activeProject?.id ?? null}
          progressByProject={state.progressByProject}
          profile={state.profile}
          onSelectProject={handleSelectProject}
          onOpenCampaign={handleOpenCampaign}
          onQuickRehearse={handleQuickRehearse}
          onEditProject={handleEditProject}
          onDeleteProject={handleDeleteProject}
          onNewScript={handleNewScript}
        />
      )}

      {activeView === 'workshop' && (
        <ScriptWorkshop
          existingProject={editingProject}
          onSaveProject={handleSaveProject}
          onCancel={() => setActiveView(editingProject ? 'campaign' : 'library')}
        />
      )}

      {activeView === 'campaign' && activeProject && (
        <CampaignView
          projects={state.projects}
          project={activeProject}
          progress={state.progressByProject[activeProject.id]}
          onSelectProject={handleSelectProject}
          onEditProject={handleEditProject}
          onStartMode={(mode, node) => handleStartMode(activeProject.id, mode, node)}
        />
      )}

      {activeView === 'rehearse' && rehearsalProject && rehearsal && (
        <RehearsalStudio
          key={rehearsal.key}
          project={rehearsalProject}
          mode={rehearsal.mode}
          campaignNode={rehearsal.node}
          progress={state.progressByProject[rehearsalProject.id]}
          allProgress={state.progressByProject}
          profile={state.profile}
          onUpdateLineProgress={handleUpdateLineProgress}
          onSaveSessionSummary={handleSaveSessionSummary}
          onUpdateSettings={handleUpdateSettings}
          onExitToCampaign={() => setActiveView('campaign')}
          onLaunchNextNode={(nextNode) =>
            handleStartMode(rehearsalProject.id, 'campaign', nextNode)
          }
        />
      )}

      {activeView === 'progress' && (
        <ProgressView
          profile={state.profile}
          projects={state.projects}
          progressByProject={state.progressByProject}
          onUpdateSettings={handleUpdateSettings}
          onUpdateDailyGoal={handleUpdateDailyGoal}
          onExportBackup={handleExportBackup}
          onResetAllData={handleResetAllData}
        />
      )}
    </div>
  );
}
