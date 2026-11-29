import React from 'react';
import {
  Calendar,
  Check,
  Clock,
  Edit3,
  Layers,
  Mic,
  Play,
  RefreshCw,
  Shuffle,
  Target,
  Users,
} from 'lucide-react';
import {
  buildCampaignNodes,
  calculateDeadlinePlan,
  calculateSceneMastery,
  getPlayerLines,
  STAGE_META,
} from '../engine/learningEngine';
import {
  CampaignNode,
  GameMode,
  ProjectProgress,
  ScriptProject,
} from '../types/offbook';

interface CampaignViewProps {
  projects: ScriptProject[];
  project: ScriptProject;
  progress: ProjectProgress | undefined;
  onSelectProject: (projectId: string) => void;
  onEditProject: (projectId: string) => void;
  onStartMode: (mode: GameMode, node?: CampaignNode) => void;
}

export const CampaignView: React.FC<CampaignViewProps> = ({
  projects,
  project,
  progress,
  onSelectProject,
  onEditProject,
  onStartMode,
}) => {
  const nodes = buildCampaignNodes(project);
  const stats = calculateSceneMastery(project, progress);
  const deadlinePlan = calculateDeadlinePlan(project, progress);
  const playerLines = getPlayerLines(project);

  // Determine the next recommended node (first uncompleted node)
  const nextNodeIndex = nodes.findIndex((n) => !progress?.nodes[n.id]?.completed);
  const activeNodeIdx = nextNodeIndex === -1 ? Math.max(0, nodes.length - 1) : nextNodeIndex;
  const recommendedNode = nodes[activeNodeIdx];

  // Group nodes by dramatic beat for visual campaign progression map
  const beatGroups: { beatTitle: string; nodes: CampaignNode[] }[] = [];
  for (const node of nodes) {
    const last = beatGroups[beatGroups.length - 1];
    if (last && last.beatTitle === node.beatTitle) {
      last.nodes.push(node);
    } else {
      beatGroups.push({ beatTitle: node.beatTitle, nodes: [node] });
    }
  }

  const completedNodesCount = nodes.filter((n) => progress?.nodes[n.id]?.completed).length;

  const gameModes: {
    id: GameMode;
    label: string;
    description: string;
    meta: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }[] = [
    {
      id: project.mode === 'dialogue' ? 'dialogue' : 'monologue',
      label: project.mode === 'dialogue' ? 'Dialogue Partner' : 'Monologue Flow',
      description:
        project.mode === 'dialogue'
          ? 'Rehearse with synthetic reader voices alternating naturally with your mic.'
          : 'Step through thoughts and chain them together into fluid delivery.',
      meta: `${stats.totalPlayerLines} lines`,
      icon: project.mode === 'dialogue' ? <Users className="h-4 w-4" /> : <Layers className="h-4 w-4" />,
    },
    {
      id: 'random_cue',
      label: 'Random Cue',
      description: 'Respond instantly to randomly pulled cue lines without chronological predictability.',
      meta: 'Reflex drill',
      icon: <Shuffle className="h-4 w-4" />,
    },
    {
      id: 'weakness',
      label: 'Weakness Training',
      description: 'Focus strictly on lines and words you have missed or hesitated on most.',
      meta: stats.weakLineCount > 0 ? `${stats.weakLineCount} trouble spots` : 'All lines clean',
      icon: <Target className="h-4 w-4" />,
    },
    {
      id: 'performance',
      label: 'Full Performance',
      description: 'Perform the entire scene without interruption and receive a complete post-scene report.',
      meta: progress?.bestPerformanceAccuracy
        ? `Best ${progress.bestPerformanceAccuracy}%`
        : 'Unassisted run',
      icon: <Mic className="h-4 w-4" />,
    },
    {
      id: 'daily_review',
      label: 'Daily Review',
      description: 'Spaced-repetition retention checks to turn short-term recall into permanent memory.',
      meta: stats.dueReviewCount > 0 ? `${stats.dueReviewCount} due now` : 'Up to date',
      icon: <RefreshCw className="h-4 w-4" />,
    },
  ];

  const getNodeKindLabel = (type: CampaignNode['type']) => {
    switch (type) {
      case 'learn_line':
        return 'Learn';
      case 'combine':
        return 'Combine';
      case 'retention_check':
        return 'Retention';
      case 'checkpoint':
        return 'Beat Checkpoint';
      case 'full_scene':
        return 'Full Scene';
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Top Project Selector & Overview */}
      <section className="space-y-6 border-b border-white/[0.08] pb-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
              <select
                aria-label="Switch script project"
                value={project.id}
                onChange={(e) => onSelectProject(e.target.value)}
                className="rounded-md border border-white/[0.12] bg-[#14161B] px-2.5 py-1 text-xs font-medium text-[#F3EFE6] focus:border-emerald-500 focus:outline-none cursor-pointer"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
              <span aria-hidden="true">·</span>
              <span>{project.mode === 'dialogue' ? 'Dialogue' : 'Monologue'}</span>
              <span aria-hidden="true">·</span>
              <span>Playing {project.playerCharacters.join(', ')}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F3EFE6]">
              {project.title}
            </h1>
            {project.sceneContext && (
              <p className="max-w-2xl text-sm text-[#9CA3AF] leading-relaxed">
                {project.sceneContext}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onEditProject(project.id)}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#14161B] px-3.5 py-2.5 text-sm font-medium text-[#E5E0D5] hover:bg-[#1D212A] transition-colors cursor-pointer"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              <span>Edit Script &amp; Voices</span>
            </button>
            {recommendedNode && (
              <button
                type="button"
                onClick={() => onStartMode('campaign', recommendedNode)}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 transition-colors cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>
                  {completedNodesCount === 0
                    ? 'Begin Campaign'
                    : `Continue: ${recommendedNode.title}`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Scene Mastery + Deadline Schedule Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-white/[0.08] bg-[#14161B] p-5 space-y-3 lg:col-span-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-sm font-semibold text-[#F3EFE6]">Scene Memorisation Progress</div>
              <div className="flex items-center gap-3 text-xs text-[#9CA3AF] font-mono tabular-nums">
                <span>Immediate: {stats.immediateCount}/{stats.totalPlayerLines}</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400">
                  Retained: {stats.retentionCount}/{stats.totalPlayerLines}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#F3EFE6] font-semibold">{stats.overallPercent}%</span>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${stats.overallPercent}%` }}
              />
            </div>
            <p className="text-xs text-[#9CA3AF]">
              Lines reach 82% upon immediate off-book recall (Stage 4) and 100% once verified through Stage 5 retention or Daily Review.
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#14161B] p-5 flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#E5E0D5]">
                <Calendar className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Performance Schedule</span>
              </span>
              {project.deadline && (
                <span className="font-mono tabular-nums">{project.deadline}</span>
              )}
            </div>
            {deadlinePlan ? (
              <div className="space-y-1">
                <div className="font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
                  {deadlinePlan.daysRemaining} {deadlinePlan.daysRemaining === 1 ? 'day' : 'days'} remaining
                </div>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  {deadlinePlan.statusLabel}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  Add a performance deadline in Edit Script to generate a daily memorisation pace.
                </p>
                <button
                  type="button"
                  onClick={() => onEditProject(project.id)}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  Set deadline
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Split: Visual Campaign Map (Left 7 cols) + Practice Modes & Mastery Ledger (Right 5 cols) */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Left: Visual Campaign Progression Map */}
        <section className="lg:col-span-7 space-y-6">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F3EFE6]">
                Campaign Progression Map
              </h2>
              <p className="mt-1 text-sm text-[#9CA3AF]">
                Structured by dramatic beat — learn each thought, link them cumulatively, verify retention, and lock the scene.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-[#9CA3AF] whitespace-nowrap">
              {completedNodesCount} / {nodes.length} steps
            </span>
          </div>

          <div className="space-y-8">
            {beatGroups.map((group) => (
              <div key={group.beatTitle} className="space-y-3">
                <div className="flex items-center gap-3">
                  <h3 className="font-display text-base font-semibold text-[#E5E0D5]">
                    {group.beatTitle}
                  </h3>
                  <div className="h-px flex-1 bg-white/[0.08]" />
                </div>

                <div className="relative pl-5 space-y-2.5">
                  {/* Vertical progression spine */}
                  <div
                    aria-hidden="true"
                    className="absolute top-3 bottom-3 left-[9px] w-px bg-white/[0.1]"
                  />

                  {group.nodes.map((node) => {
                    const record = progress?.nodes[node.id];
                    const isCompleted = Boolean(record?.completed);
                    const isNext = node.index === activeNodeIdx;
                    const isMilestone =
                      node.type === 'checkpoint' || node.type === 'full_scene';

                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => onStartMode('campaign', node)}
                        className={`group relative flex w-full items-center justify-between gap-4 rounded-xl border p-4 text-left transition-all cursor-pointer ${
                          isNext
                            ? 'border-emerald-500/60 bg-[#151D1B]'
                            : isCompleted
                              ? 'border-white/[0.08] bg-[#14161B] hover:border-emerald-500/35'
                              : isMilestone
                                ? 'border-white/[0.12] bg-[#161922] hover:border-white/[0.22]'
                                : 'border-white/[0.07] bg-[#121419] hover:border-white/[0.16]'
                        }`}
                      >
                        {/* Spine Node Marker */}
                        <span
                          aria-hidden="true"
                          className={`absolute -left-[20px] flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-mono ${
                            isCompleted
                              ? 'border-emerald-500 bg-emerald-500 text-[#08120E]'
                              : isNext
                                ? 'border-emerald-400 bg-[#0C0D10] text-emerald-400'
                                : 'border-white/20 bg-[#0C0D10] text-[#6B7280]'
                          }`}
                        >
                          {isCompleted ? <Check className="h-3 w-3 stroke-[3]" /> : node.index + 1}
                        </span>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
                            <span
                              className={
                                isMilestone
                                  ? 'font-semibold text-emerald-400'
                                  : node.type === 'retention_check'
                                    ? 'font-medium text-amber-300'
                                    : 'text-[#9CA3AF]'
                              }
                            >
                              {getNodeKindLabel(node.type)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {node.lineIds.length} {node.lineIds.length === 1 ? 'line' : 'lines'}
                            </span>
                            {record?.bestAccuracy ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-emerald-400">
                                  Best {record.bestAccuracy}%
                                </span>
                              </>
                            ) : null}
                          </div>

                          <div className="text-sm sm:text-base font-semibold text-[#F3EFE6] truncate">
                            {node.title}
                          </div>
                          <div className="text-xs text-[#9CA3AF] truncate">
                            {node.subtitle}
                          </div>
                        </div>

                        <div className="shrink-0">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                              isNext
                                ? 'bg-emerald-500 text-[#08120E] group-hover:bg-emerald-400'
                                : isCompleted
                                  ? 'bg-white/[0.06] text-[#E5E0D5] group-hover:bg-white/[0.12]'
                                  : 'bg-white/[0.04] text-[#9CA3AF] group-hover:bg-white/[0.09] group-hover:text-[#F3EFE6]'
                            }`}
                          >
                            {isNext ? 'Start' : isCompleted ? 'Replay' : 'Practice'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right: Rehearsal Game Modes & Line Mastery Ledger */}
        <aside className="lg:col-span-5 space-y-8">
          {/* Training Modes */}
          <section className="space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
              Rehearsal Modes
            </h2>
            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#14161B]">
              {gameModes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onStartMode(m.id)}
                  className="flex w-full items-start justify-between gap-4 p-4 text-left transition-colors hover:bg-white/[0.03] first:rounded-t-xl last:rounded-b-xl cursor-pointer"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-lg bg-white/[0.05] p-2 text-emerald-400">
                      {m.icon}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#F3EFE6]">{m.label}</span>
                        <span className="text-xs text-[#9CA3AF]">· {m.meta}</span>
                      </div>
                      <p className="text-xs text-[#9CA3AF] leading-relaxed">
                        {m.description}
                      </p>
                    </div>
                  </div>
                  <Play className="mt-1 h-4 w-4 shrink-0 text-[#6B7280]" aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>

          {/* Individual Line Mastery Ledger */}
          <section className="space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
                Line Mastery
              </h2>
              <span className="text-xs text-[#9CA3AF] tabular-nums">
                {playerLines.length} playable lines
              </span>
            </div>

            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#14161B] max-h-[440px] overflow-y-auto">
              {playerLines.map((line, idx) => {
                const lp = progress?.lines[line.id];
                const score = lp?.masteryScore ?? 0;
                const stageLabel = lp
                  ? lp.retentionVerified
                    ? 'Retention Verified'
                    : lp.immediateMastered
                      ? 'Off-Book (Review Pending)'
                      : STAGE_META[lp.stage].shortName
                  : 'Unstarted';
                const weakWords = lp ? Object.keys(lp.strugglingWords).slice(0, 4) : [];

                return (
                  <div key={line.id} className="p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[#6B7280] tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          className={`truncate font-medium ${
                            lp?.retentionVerified
                              ? 'text-emerald-400'
                              : lp?.immediateMastered
                                ? 'text-amber-300'
                                : 'text-[#9CA3AF]'
                          }`}
                        >
                          {stageLabel}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[#E5E0D5]">{score}%</span>
                    </div>

                    <p className="text-xs text-[#E5E0D5] line-clamp-1">
                      “{line.text}”
                    </p>

                    <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full ${
                          lp?.retentionVerified ? 'bg-emerald-400' : 'bg-emerald-500/75'
                        }`}
                        style={{ width: `${score}%` }}
                      />
                    </div>

                    {weakWords.length > 0 && (
                      <div className="text-[11px] text-amber-300/90">
                        Watch words: {weakWords.join(', ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Subtle legend noting how retention works */}
          <div className="flex items-start gap-2.5 text-xs text-[#9CA3AF]">
            <Clock className="h-4 w-4 shrink-0 mt-0.5 text-[#6B7280]" aria-hidden="true" />
            <p className="leading-relaxed">
              Immediate recall never permanently locks mastery. Revisit lines through Stage 5 nodes or Daily Review to verify long-term retention.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
};
