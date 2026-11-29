import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Edit3,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  calculateDeadlinePlan,
  calculateSceneMastery,
} from '../engine/learningEngine';
import { getLevelInfo } from '../engine/gamification';
import {
  ProjectProgress,
  ScriptProject,
  UserProfile,
} from '../types/offbook';

interface LibraryViewProps {
  projects: ScriptProject[];
  activeProjectId: string | null;
  progressByProject: Record<string, ProjectProgress>;
  profile: UserProfile;
  onSelectProject: (projectId: string) => void;
  onOpenCampaign: (projectId: string) => void;
  onQuickRehearse: (projectId: string) => void;
  onEditProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onNewScript: () => void;
}

import stageBackdropUrl from '../assets/images/rehearsal_stage_backdrop_1795976493121.jpg';

const STAGE_IMAGE_URL = stageBackdropUrl;

export const LibraryView: React.FC<LibraryViewProps> = ({
  projects,
  activeProjectId,
  progressByProject,
  profile,
  onSelectProject,
  onOpenCampaign,
  onQuickRehearse,
  onEditProject,
  onDeleteProject,
  onNewScript,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'dialogue' | 'monologue'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const levelInfo = getLevelInfo(profile.xp);
  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  const filteredProjects = projects.filter((p) =>
    filterMode === 'all' ? true : p.mode === filterMode
  );

  const dailyPct = Math.min(
    100,
    Math.round((profile.todayLinesCompleted / Math.max(1, profile.dailyGoalLines)) * 100)
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Cinematic Stage Hero Banner */}
      <section className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#14161B]">
        <div className="relative min-h-[260px] sm:min-h-[300px] flex flex-col justify-end p-6 sm:p-10">
          {!imgFailed ? (
            <img
              src={STAGE_IMAGE_URL}
              alt="Empty black-box theater rehearsal stage lit by a single warm ghost light"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-50"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_rgba(245,158,11,0.12)_0%,_rgba(12,13,16,0.96)_68%)]"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0C0D10] via-[#0C0D10]/70 to-[#0C0D10]/25"
          />

          <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[#C8C3B8]">
                <span>Level {levelInfo.level} · {levelInfo.title}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{profile.xp} XP</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Streak {profile.currentStreak}
                </span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F3EFE6]">
                From cold read to performance off-book.
              </h1>
              <p className="text-sm sm:text-base text-[#C8C3B8] max-w-xl leading-relaxed">
                Speak every thought aloud with live word-level alignment, adaptive recall stages, and a voiced rehearsal partner.
              </p>
            </div>

            {activeProject && (
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => onQuickRehearse(activeProject.id)}
                  className="inline-flex items-center gap-2.5 rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-[#08120E] transition-colors hover:bg-emerald-400 whitespace-nowrap cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Resume: {activeProject.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCampaign(activeProject.id)}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0C0D10]/75 px-4 py-3 text-sm font-medium text-[#F3EFE6] transition-colors hover:bg-[#1B1E25] whitespace-nowrap cursor-pointer"
                >
                  <span>Campaign Map</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Quiet full-width KPI strip below hero */}
        <div className="grid grid-cols-2 divide-x divide-y sm:divide-y-0 divide-white/[0.08] border-t border-white/[0.08] bg-[#111318] sm:grid-cols-4">
          <div className="px-5 py-4">
            <div className="text-xs text-[#9CA3AF]">Daily Objective</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
                {profile.todayLinesCompleted} / {profile.dailyGoalLines}
              </span>
              <span className="font-mono text-xs tabular-nums text-emerald-400">
                {dailyPct}%
              </span>
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs text-[#9CA3AF]">Scripts in Library</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
              {projects.length}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs text-[#9CA3AF]">Best Streak</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
              {profile.bestStreak} lines
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs text-[#9CA3AF]">Accuracy Setting</div>
            <div className="mt-1 text-sm font-medium text-[#F3EFE6]">
              {profile.settings.accuracyMode === 'word_perfect'
                ? 'Word Perfect'
                : profile.settings.accuracyMode === 'relaxed'
                  ? 'Relaxed'
                  : 'Actor'}
            </div>
          </div>
        </div>
      </section>

      {/* Script Library Header & Filter Controls */}
      <section className="space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F3EFE6]">
              Script Library
            </h2>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Select a script to enter its campaign map, rehearse dialogue, or edit casting and beats.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#14161B] p-1 border border-white/[0.08] self-start sm:self-auto">
            {(['all', 'dialogue', 'monologue'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterMode === mode
                    ? 'bg-[#232732] text-[#F3EFE6]'
                    : 'text-[#9CA3AF] hover:text-[#F3EFE6]'
                }`}
              >
                {mode === 'all' ? 'All Scripts' : mode === 'dialogue' ? 'Dialogue' : 'Monologue'}
              </button>
            ))}
          </div>
        </div>

        {/* Script Cards */}
        {filteredProjects.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#14161B] p-12 text-center space-y-4">
            <BookOpen className="mx-auto h-8 w-8 text-[#6B7280]" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-semibold text-[#F3EFE6]">
                No scripts in this category yet
              </h3>
              <p className="text-sm text-[#9CA3AF]">
                Import a TXT, PDF, or DOCX file or paste your sides directly to begin learning.
              </p>
            </div>
            <button
              type="button"
              onClick={onNewScript}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Import Script</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredProjects.map((project) => {
              const prog = progressByProject[project.id];
              const stats = calculateSceneMastery(project, prog);
              const deadlinePlan = calculateDeadlinePlan(project, prog);
              const isSelected = project.id === activeProject?.id;
              const beatsCount = new Set(project.lines.map((l) => l.beatTitle)).size;

              return (
                <article
                  key={project.id}
                  onClick={() => onSelectProject(project.id)}
                  className={`group flex flex-col justify-between rounded-xl border p-6 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-emerald-500/45 bg-[#161920]'
                      : 'border-white/[0.08] bg-[#14161B] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="space-y-4">
                    {/* Quiet unboxed metadata header */}
                    <div className="flex items-center justify-between gap-2 text-xs text-[#9CA3AF]">
                      <div className="flex items-center gap-2 truncate">
                        <span>{project.mode === 'dialogue' ? 'Dialogue' : 'Monologue'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{stats.totalPlayerLines} lines</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{beatsCount} {beatsCount === 1 ? 'beat' : 'beats'}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Edit ${project.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditProject(project.id);
                        }}
                        className="rounded-md p-1.5 text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3EFE6] transition-colors cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="font-display text-xl font-semibold text-[#F3EFE6] leading-snug">
                        {project.title}
                      </h3>
                      <p className="text-xs text-[#9CA3AF]">
                        Playing{' '}
                        <span className="font-medium text-[#E5E0D5]">
                          {project.playerCharacters.join(', ') || 'Unassigned'}
                        </span>
                        {project.characters.length > 1
                          ? ` · ${project.characters.length} characters`
                          : ''}
                      </p>
                    </div>

                    {project.sceneContext && (
                      <p className="line-clamp-2 text-sm text-[#9CA3AF] leading-relaxed">
                        {project.sceneContext}
                      </p>
                    )}

                    {/* Mastery bar */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#9CA3AF]">
                          Scene Mastery · {stats.retentionCount}/{stats.totalPlayerLines} retained
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-400">
                          {stats.overallPercent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${stats.overallPercent}%` }}
                        />
                      </div>
                    </div>

                    {deadlinePlan && (
                      <div className="flex items-center gap-2 text-xs text-[#B5B0A4]">
                        <Calendar className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" aria-hidden="true" />
                        <span className="truncate">
                          {deadlinePlan.daysRemaining}d left · {deadlinePlan.dailyNewLines} lines/day target
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="mt-6 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-4">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenCampaign(project.id);
                        }}
                        className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 whitespace-nowrap cursor-pointer"
                      >
                        Open Campaign
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickRehearse(project.id);
                        }}
                        className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#E5E0D5] transition-colors hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
                      >
                        Rehearse
                      </button>
                    </div>

                    {confirmDeleteId === project.id ? (
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteProject(project.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded px-2 py-1 text-xs font-medium text-red-300 bg-red-500/15 hover:bg-red-500/25 cursor-pointer"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded px-2 py-1 text-xs text-[#9CA3AF] hover:text-[#F3EFE6] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${project.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(project.id);
                        }}
                        className="rounded-md p-1.5 text-[#6B7280] opacity-70 hover:bg-white/[0.06] hover:text-red-400 hover:opacity-100 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};
