import React, { useState } from 'react';
import {
  Award,
  Check,
  Download,
  RotateCcw,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ACHIEVEMENTS, getLevelInfo } from '../engine/gamification';
import {
  AccuracyMode,
  AppSettings,
  LearningStage,
  ProjectProgress,
  ScriptProject,
  SpeechEngineMode,
  UserProfile,
} from '../types/offbook';

interface ProgressViewProps {
  profile: UserProfile;
  projects: ScriptProject[];
  progressByProject: Record<string, ProjectProgress>;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdateDailyGoal: (goal: number) => void;
  onExportBackup: () => void;
  onResetAllData: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  profile,
  projects,
  progressByProject,
  onUpdateSettings,
  onUpdateDailyGoal,
  onExportBackup,
  onResetAllData,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const levelInfo = getLevelInfo(profile.xp);

  let totalRetained = 0;
  let totalImmediate = 0;
  let totalAttempts = 0;

  for (const proj of Object.values(progressByProject)) {
    for (const lp of Object.values(proj.lines)) {
      if (lp.retentionVerified) totalRetained++;
      if (lp.immediateMastered) totalImmediate++;
      totalAttempts += lp.totalAttempts;
    }
  }

  const updateStageRep = (stage: LearningStage, value: number) => {
    const clamped = Math.max(1, Math.min(6, value));
    onUpdateSettings({
      stageReps: {
        ...profile.settings.stageReps,
        [stage]: clamped,
      },
    });
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Actor Profile Header */}
      <section className="rounded-xl border border-white/[0.08] bg-[#14161B] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-emerald-400">
              Actor Progression · Level {levelInfo.level}
            </div>
            <h1 className="font-display text-3xl font-semibold text-[#F3EFE6]">
              {levelInfo.title}
            </h1>
            <p className="text-sm text-[#9CA3AF]">
              Experience is earned from accurate recall, clearing weak words, and verified long-term retention.
            </p>
          </div>
          <div className="text-left sm:text-right font-mono tabular-nums">
            <div className="text-2xl font-semibold text-[#F3EFE6]">{profile.xp} XP</div>
            <div className="text-xs text-[#9CA3AF]">
              {levelInfo.nextLevelXp - levelInfo.currentXp} XP to Level {levelInfo.level + 1}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${levelInfo.progressPercent}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-2 sm:grid-cols-4 border-t border-white/[0.07]">
          <div>
            <div className="text-xs text-[#9CA3AF]">Current / Best Streak</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
              {profile.currentStreak} / {profile.bestStreak}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#9CA3AF]">Off-Book Lines</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
              {totalImmediate}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#9CA3AF]">Retention Verified</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-400">
              {totalRetained}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#9CA3AF]">Spoken Attempts</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F3EFE6]">
              {totalAttempts}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        {/* Left: Rehearsal Engine Settings */}
        <section className="lg:col-span-7 space-y-6">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            <h2 className="font-display text-2xl font-semibold text-[#F3EFE6]">
              Rehearsal &amp; Learning Settings
            </h2>
          </div>

          <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#14161B]">
            {/* Speech Recognition Engine */}
            <div className="p-5 space-y-3">
              <div>
                <div className="text-sm font-semibold text-[#F3EFE6]">Speech Recognition Engine</div>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Local Whisper runs 100% on-device in your browser with zero cloud speech errors (ideal for Brave, Firefox, Safari, and GitHub Pages).
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'whisper_local',
                      title: 'Local Whisper (On-Device)',
                      desc: '100% private & offline after a one-time ~40 MB browser cache download.',
                    },
                    {
                      id: 'web_speech',
                      title: 'Browser Web Speech API',
                      desc: 'Instant streaming in Chrome/Edge, requires browser cloud speech access.',
                    },
                  ] as { id: SpeechEngineMode; title: string; desc: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ speechEngine: opt.id })}
                    className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                      (profile.settings.speechEngine ?? 'whisper_local') === opt.id
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-white/[0.08] bg-[#0C0D10] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#F3EFE6]">{opt.title}</div>
                    <p className="mt-1 text-[11px] text-[#9CA3AF] leading-snug">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Accuracy Mode */}
            <div className="p-5 space-y-3">
              <div>
                <div className="text-sm font-semibold text-[#F3EFE6]">Speech Accuracy Strictness</div>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Punctuation, capitalisation, accents, and dramatic pauses are never penalised.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {(
                  [
                    {
                      id: 'relaxed',
                      title: 'Relaxed',
                      desc: 'Permits minor paraphrasing & filler words.',
                    },
                    {
                      id: 'actor',
                      title: 'Actor',
                      desc: 'Accurate wording with ASR & hesitation tolerance.',
                    },
                    {
                      id: 'word_perfect',
                      title: 'Word Perfect',
                      desc: 'Exact script wording & exact word order required.',
                    },
                  ] as { id: AccuracyMode; title: string; desc: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ accuracyMode: opt.id })}
                    className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                      profile.settings.accuracyMode === opt.id
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-white/[0.08] bg-[#0C0D10] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#F3EFE6]">{opt.title}</div>
                    <p className="mt-1 text-[11px] text-[#9CA3AF] leading-snug">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Configurable Repetition Counts */}
            <div className="p-5 space-y-3">
              <div>
                <div className="text-sm font-semibold text-[#F3EFE6]">
                  Required Repetitions per Stage
                </div>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Configure how many accurate spoken repetitions advance each stage.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {([1, 2, 3, 4, 5] as LearningStage[]).map((stage) => (
                  <div
                    key={stage}
                    className="rounded-lg border border-white/[0.08] bg-[#0C0D10] p-3 space-y-2"
                  >
                    <div className="text-[11px] text-[#9CA3AF]">
                      Stage {stage}
                    </div>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        aria-label={`Decrease Stage ${stage} repetitions`}
                        onClick={() => updateStageRep(stage, profile.settings.stageReps[stage] - 1)}
                        className="h-6 w-6 rounded bg-white/[0.06] text-xs font-semibold text-[#F3EFE6] hover:bg-white/[0.14] cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#F3EFE6]">
                        {profile.settings.stageReps[stage]}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase Stage ${stage} repetitions`}
                        onClick={() => updateStageRep(stage, profile.settings.stageReps[stage] + 1)}
                        className="h-6 w-6 rounded bg-white/[0.06] text-xs font-semibold text-[#F3EFE6] hover:bg-white/[0.14] cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Hands-Free, Timing & Audio Toggles */}
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#F3EFE6]">Hands-Free Rehearsal Flow</div>
                  <p className="text-xs text-[#9CA3AF]">
                    Automatically activates the mic after reader cues and advances after passing attempts.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={profile.settings.handsFreeMode}
                  onClick={() =>
                    onUpdateSettings({ handsFreeMode: !profile.settings.handsFreeMode })
                  }
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                    profile.settings.handsFreeMode ? 'bg-emerald-500' : 'bg-white/[0.15]'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-[#0C0D10] transition-transform ${
                      profile.settings.handsFreeMode ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#F3EFE6]">Studio Sound Effects</div>
                  <p className="text-xs text-[#9CA3AF]">
                    Subtle acoustic chimes for successful recall, stage advances, and checkpoints.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ soundEnabled: !profile.settings.soundEnabled })
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0C0D10] px-3 py-1.5 text-xs font-medium text-[#E5E0D5] hover:bg-white/[0.06] cursor-pointer"
                >
                  {profile.settings.soundEnabled ? (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Enabled</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-3.5 w-3.5 text-[#9CA3AF]" />
                      <span>Muted</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
                <label className="space-y-1.5 block">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#C8C3B8]">Pause After Reader Cue</span>
                    <span className="font-mono tabular-nums text-emerald-400">
                      {(profile.settings.readerPauseMs / 1000).toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={250}
                    max={1500}
                    step={50}
                    value={profile.settings.readerPauseMs}
                    onChange={(e) =>
                      onUpdateSettings({ readerPauseMs: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-500"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#C8C3B8]">Hands-Free Silence Window</span>
                    <span className="font-mono tabular-nums text-emerald-400">
                      {(profile.settings.silenceSubmitMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1200}
                    max={4500}
                    step={200}
                    value={profile.settings.silenceSubmitMs}
                    onChange={(e) =>
                      onUpdateSettings({ silenceSubmitMs: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-500"
                  />
                </label>
              </div>

              <label className="space-y-1.5 block pt-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#C8C3B8]">Daily Learning Objective</span>
                  <span className="font-mono tabular-nums text-emerald-400">
                    {profile.dailyGoalLines} successful lines / day
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={30}
                  step={1}
                  value={profile.dailyGoalLines}
                  onChange={(e) => onUpdateDailyGoal(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </label>
            </div>

            {/* Backup & Reset */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div className="text-xs text-[#9CA3AF]">
                {projects.length} scripts saved locally in your browser.
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onExportBackup}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0C0D10] px-3 py-1.5 text-xs font-medium text-[#E5E0D5] hover:bg-white/[0.06] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export JSON</span>
                </button>
                {confirmReset ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onResetAllData();
                        setConfirmReset(false);
                      }}
                      className="rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30 cursor-pointer"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="rounded-lg px-2 py-1.5 text-xs text-[#9CA3AF] hover:text-[#F3EFE6] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs font-medium text-[#9CA3AF] hover:text-red-300 hover:border-red-500/30 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset Progress</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Right: Achievements & Recent Sessions */}
        <aside className="lg:col-span-5 space-y-8">
          <section className="space-y-4">
            <div className="flex items-baseline justify-between">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
                  Achievements
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#9CA3AF]">
                {profile.unlockedAchievements.length} / {ACHIEVEMENTS.length}
              </span>
            </div>

            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#14161B]">
              {ACHIEVEMENTS.map((ach) => {
                const unlocked = profile.unlockedAchievements.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`flex items-start justify-between gap-3 p-3.5 ${
                      unlocked ? 'opacity-100' : 'opacity-50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          unlocked
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-400'
                            : 'border-white/15 text-[#6B7280]'
                        }`}
                      >
                        {unlocked && <Check className="h-3 w-3" />}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-[#F3EFE6]">{ach.title}</div>
                        <p className="text-xs text-[#9CA3AF] mt-0.5">{ach.description}</p>
                      </div>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-emerald-400 shrink-0">
                      +{ach.xpBonus} XP
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
              Recent Sessions
            </h2>
            {profile.sessionHistory.length === 0 ? (
              <div className="rounded-xl border border-white/[0.08] bg-[#14161B] p-6 text-center text-xs text-[#9CA3AF]">
                Completed rehearsal sessions will appear here with accuracy and XP summaries.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#14161B]">
                {profile.sessionHistory.slice(0, 8).map((sess) => (
                  <div key={sess.id} className="flex items-center justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F3EFE6] truncate">
                        {sess.projectTitle}
                      </div>
                      <div className="text-xs text-[#9CA3AF]">
                        {sess.mode.replace('_', ' ')} · {sess.passedCount}/{sess.attemptsCount} passed ·{' '}
                        {new Date(sess.timestamp).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-emerald-400">
                        {sess.averageAccuracy}%
                      </div>
                      <div className="text-[11px] text-[#9CA3AF]">+{sess.xpEarned} XP</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
};
