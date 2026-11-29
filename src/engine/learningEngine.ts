import {
  AlignmentResult,
  AppSettings,
  CampaignNode,
  LearningStage,
  LineProgress,
  ProjectProgress,
  ScriptLine,
  ScriptProject,
} from '../types/offbook';
import { normalizeWord } from './alignment';

export const STAGE_META: Record<
  LearningStage,
  { name: string; shortName: string; instruction: string }
> = {
  1: {
    name: 'Full Read',
    shortName: 'Stage 1 · Full Text',
    instruction: 'Read the full line aloud to anchor rhythm, breath, and meaning.',
  },
  2: {
    name: 'Cloze Recall',
    shortName: 'Stage 2 · Missing Words',
    instruction: 'Speak the complete line, filling in the hidden words from memory.',
  },
  3: {
    name: 'First-Letter Prompt',
    shortName: 'Stage 3 · First Letters',
    instruction: 'Deliver the line using only the opening letter of each word.',
  },
  4: {
    name: 'Off-Book',
    shortName: 'Stage 4 · From Memory',
    instruction: 'Deliver the entire line completely from memory without text.',
  },
  5: {
    name: 'Retention Check',
    shortName: 'Stage 5 · Retention',
    instruction: 'Reintroduced after other lines — verify long-term recall from memory.',
  },
};

export function createInitialLineProgress(lineId: string): LineProgress {
  return {
    lineId,
    stage: 1,
    stageRepsCompleted: 0,
    totalAttempts: 0,
    successfulAttempts: 0,
    consecutiveMisses: 0,
    assistBoost: 0,
    strugglingWords: {},
    immediateMastered: false,
    retentionVerified: false,
    masteryScore: 0,
    easeFactor: 2.5,
    intervalDays: 0,
    nextReviewAt: 0,
    lastPracticedAt: 0,
  };
}

export function getPlayerLines(project: ScriptProject): ScriptLine[] {
  const playerSet = new Set(project.playerCharacters.map((c) => c.toUpperCase()));
  return project.lines.filter(
    (l) => l.type === 'dialogue' && playerSet.has(l.character.toUpperCase())
  );
}

export function getPrecedingCueLine(project: ScriptProject, lineId: string): ScriptLine | null {
  const idx = project.lines.findIndex((l) => l.id === lineId);
  if (idx <= 0) return null;
  for (let i = idx - 1; i >= 0; i--) {
    if (project.lines[i].type === 'dialogue') {
      return project.lines[i];
    }
  }
  return null;
}

/**
 * Deterministic hash so masked words remain consistent for a line unless assistBoost changes.
 */
function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export interface MaskedToken {
  raw: string;
  display: string;
  hidden: boolean;
  isFirstLetter: boolean;
  isStruggling: boolean;
  revealedByHint: boolean;
}

/**
 * Generates progressive display masking for Stages 1-5, factoring in:
 * - strugglingWords (focuses practice on tricky words when strong, reveals them when assistBoost increases)
 * - assistBoost (progressively restores assistance after consecutive misses)
 * - hintLevel (0 = normal, 1 = reveal struggling/first letters, 2 = reveal half words, 3 = full flash)
 */
export function generateMaskedTokens(
  text: string,
  stage: LearningStage,
  progress: LineProgress | undefined,
  hintLevel: number
): MaskedToken[] {
  const rawTokens = text.trim().split(/\s+/).filter(Boolean);
  const strugglingMap = progress?.strugglingWords ?? {};
  const assistBoost = progress?.assistBoost ?? 0;

  // Effective stage steps back gently if player struggles repeatedly (adaptive assistance without losing stage!)
  const effectiveStage: LearningStage =
    hintLevel >= 3
      ? 1
      : assistBoost >= 2 && stage >= 3
        ? ((stage - 1) as LearningStage)
        : stage;

  return rawTokens.map((raw, idx) => {
    const norm = normalizeWord(raw);
    const isStruggling = Boolean(norm && (strugglingMap[norm] ?? 0) > 0);

    // Stage 1: Full line displayed
    if (effectiveStage === 1) {
      return {
        raw,
        display: raw,
        hidden: false,
        isFirstLetter: false,
        isStruggling,
        revealedByHint: hintLevel >= 3 && stage > 1,
      };
    }

    // Helper to build first-letter cue preserving exact leading/trailing punctuation
    const toFirstLetter = (token: string): string => {
      let seenLetter = false;
      return token
        .split('')
        .map((ch) => {
          if (/[A-Za-z0-9]/.test(ch)) {
            if (!seenLetter) {
              seenLetter = true;
              return ch;
            }
            return '_';
          }
          return ch;
        })
        .join('');
    };

    const toBlank = (token: string): string => {
      return token
        .split('')
        .map((ch) => (/[A-Za-z0-9]/.test(ch) ? '_' : ch))
        .join('');
    };

    // Stage 2: Hide selected words (~45%), prioritizing meaningful words & previously missed words
    if (effectiveStage === 2) {
      const h = deterministicHash(`${norm}_${idx}`);
      // Keep word visible if hint is active or assistBoost helps struggling words
      const shouldHide =
        norm.length >= 3 &&
        (isStruggling ? assistBoost === 0 : h % 100 < (assistBoost > 0 ? 32 : 52));

      if (!shouldHide || (hintLevel >= 2 && idx % 2 === 0) || (hintLevel >= 1 && isStruggling)) {
        return {
          raw,
          display: raw,
          hidden: false,
          isFirstLetter: false,
          isStruggling,
          revealedByHint: shouldHide,
        };
      }

      return {
        raw,
        display: hintLevel >= 1 ? toFirstLetter(raw) : toBlank(raw),
        hidden: true,
        isFirstLetter: hintLevel >= 1,
        isStruggling,
        revealedByHint: false,
      };
    }

    // Stage 3: First letter of each word preserving punctuation & word order
    if (effectiveStage === 3) {
      const revealThisWord =
        (assistBoost >= 1 && isStruggling) ||
        (hintLevel >= 1 && (idx === 0 || isStruggling)) ||
        (hintLevel >= 2 && idx % 2 === 0);

      if (revealThisWord) {
        return {
          raw,
          display: raw,
          hidden: false,
          isFirstLetter: false,
          isStruggling,
          revealedByHint: hintLevel > 0,
        };
      }

      return {
        raw,
        display: toFirstLetter(raw),
        hidden: true,
        isFirstLetter: true,
        isStruggling,
        revealedByHint: false,
      };
    }

    // Stage 4 & 5: Entire line hidden from memory
    if (hintLevel >= 2) {
      return {
        raw,
        display: toFirstLetter(raw),
        hidden: true,
        isFirstLetter: true,
        isStruggling,
        revealedByHint: true,
      };
    }
    if (hintLevel === 1 && (idx < 2 || isStruggling)) {
      return {
        raw,
        display: idx < 2 ? raw : toFirstLetter(raw),
        hidden: idx >= 2,
        isFirstLetter: idx >= 2,
        isStruggling,
        revealedByHint: true,
      };
    }
    if (assistBoost >= 1 && isStruggling) {
      return {
        raw,
        display: toFirstLetter(raw),
        hidden: true,
        isFirstLetter: true,
        isStruggling,
        revealedByHint: false,
      };
    }

    return {
      raw,
      display: toBlank(raw),
      hidden: true,
      isFirstLetter: false,
      isStruggling,
      revealedByHint: false,
    };
  });
}

/**
 * Updates a line's learning state deterministically after a genuine speech/transcript attempt.
 * Never punishes with lost lives or wiped stage progress.
 */
export function recordLineAttempt(
  current: LineProgress | undefined,
  lineId: string,
  alignment: AlignmentResult,
  settings: AppSettings,
  options?: {
    overrideStage?: LearningStage;
    isRetentionTest?: boolean;
    hintUsed?: boolean;
  }
): {
  updated: LineProgress;
  stageAdvanced: boolean;
  lineImmediateMasteredNow: boolean;
  retentionVerifiedNow: boolean;
  improvedWeakWord: boolean;
} {
  const prev = current ? { ...current, strugglingWords: { ...current.strugglingWords } } : createInitialLineProgress(lineId);
  const now = Date.now();
  const activeStage = options?.overrideStage ?? prev.stage;
  const requiredReps = Math.max(1, settings.stageReps[activeStage] ?? 2);

  prev.totalAttempts += 1;
  prev.lastPracticedAt = now;

  let stageAdvanced = false;
  let lineImmediateMasteredNow = false;
  let retentionVerifiedNow = false;
  let improvedWeakWord = false;

  // Track missed/incorrect words for targeted Weakness Training & adaptive hints
  const problemWords = new Set([...alignment.missedWords, ...alignment.incorrectWords]);
  for (const w of problemWords) {
    prev.strugglingWords[w] = (prev.strugglingWords[w] ?? 0) + 1;
  }

  // Reward improvement when previously struggling words are now spoken accurately
  for (const tok of alignment.tokens) {
    if (
      (tok.status === 'correct' || tok.status === 'near') &&
      tok.normalizedExpected &&
      (prev.strugglingWords[tok.normalizedExpected] ?? 0) > 0
    ) {
      prev.strugglingWords[tok.normalizedExpected] = Math.max(
        0,
        prev.strugglingWords[tok.normalizedExpected] - 1
      );
      if (prev.strugglingWords[tok.normalizedExpected] === 0) {
        delete prev.strugglingWords[tok.normalizedExpected];
      }
      improvedWeakWord = true;
    }
  }

  if (alignment.passed) {
    prev.successfulAttempts += 1;
    prev.consecutiveMisses = 0;
    prev.assistBoost = Math.max(0, prev.assistBoost - 1);

    // If user needed a full-text flash hint on Stage 4/5, count attempt as helpful practice without prematurely finalizing off-book mastery
    const countsTowardRep = !(options?.hintUsed && activeStage >= 4);

    if (options?.isRetentionTest || activeStage === 5) {
      if (countsTowardRep) {
        if (!prev.retentionVerified) {
          retentionVerifiedNow = true;
        }
        prev.retentionVerified = true;
        prev.immediateMastered = true;
        prev.stage = 5;
        prev.stageRepsCompleted = requiredReps;

        // SM-2 spaced repetition progression
        const quality = alignment.accuracy >= 96 ? 5 : 4;
        prev.easeFactor = Math.max(1.3, prev.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
        prev.intervalDays = prev.intervalDays === 0 ? 1 : prev.intervalDays === 1 ? 3 : Math.round(prev.intervalDays * prev.easeFactor);
        prev.nextReviewAt = now + prev.intervalDays * 24 * 60 * 60 * 1000;
      }
    } else if (activeStage === prev.stage && countsTowardRep) {
      prev.stageRepsCompleted += 1;
      if (prev.stageRepsCompleted >= requiredReps) {
        stageAdvanced = true;
        if (prev.stage < 4) {
          prev.stage = (prev.stage + 1) as LearningStage;
          prev.stageRepsCompleted = 0;
        } else if (prev.stage === 4) {
          if (!prev.immediateMastered) {
            lineImmediateMasteredNow = true;
          }
          prev.immediateMastered = true;
          prev.stage = 5;
          prev.stageRepsCompleted = 0;
          // Schedule first retention review in 12 hours (or via Stage 5 campaign retention node)
          prev.intervalDays = 0.5;
          prev.nextReviewAt = now + 12 * 60 * 60 * 1000;
        }
      }
    }
  } else {
    // Compassionate adaptive support: never lose lives or reset stage
    prev.consecutiveMisses += 1;
    if (prev.consecutiveMisses >= 2) {
      prev.assistBoost = Math.min(3, prev.assistBoost + 1);
    }
    // If retention check failed, bring nextReviewAt sooner so Daily Review reinforces it
    if (options?.isRetentionTest || activeStage === 5) {
      prev.retentionVerified = false;
      prev.intervalDays = 0.25;
      prev.nextReviewAt = now + 2 * 60 * 60 * 1000;
    }
  }

  // Recompute mastery score (0..100):
  // Distinguishes immediate memorisation (caps at 82%) from long-term verified retention (up to 100%)
  const stageBase: Record<LearningStage, number> = {
    1: 10,
    2: 30,
    3: 52,
    4: 70,
    5: prev.retentionVerified ? 95 : 82,
  };
  const repRatio = Math.min(1, prev.stageRepsCompleted / Math.max(1, requiredReps));
  const stageBonus = prev.stage < 5 ? Math.round(repRatio * 14) : prev.retentionVerified ? 5 : 0;
  const accuracyRatio = prev.totalAttempts > 0 ? prev.successfulAttempts / prev.totalAttempts : 0;
  const penalty = Math.min(12, Object.keys(prev.strugglingWords).length * 3);

  prev.masteryScore = Math.max(
    0,
    Math.min(
      prev.retentionVerified ? 100 : 82,
      Math.round(stageBase[prev.stage] + stageBonus + accuracyRatio * 5 - penalty)
    )
  );

  return {
    updated: prev,
    stageAdvanced,
    lineImmediateMasteredNow,
    retentionVerifiedNow,
    improvedWeakWord,
  };
}

/**
 * Builds the deterministic cumulative memorisation campaign structured around dramatic beats:
 * - Learn line 1 -> Learn line 2 -> Recite 1+2 -> Learn line 3 -> Recite 1+2+3
 * - Reintroduce earlier line (Stage 5 retention check) after practicing subsequent lines
 * - Beat checkpoint combining the beat
 * - Full Scene unassisted run at the end
 */
export function buildCampaignNodes(project: ScriptProject): CampaignNode[] {
  const playerLines = getPlayerLines(project);
  if (playerLines.length === 0) return [];

  // Group player lines by dramatic beat
  const beats: { beatTitle: string; lines: ScriptLine[] }[] = [];
  for (const line of playerLines) {
    const beatTitle = line.beatTitle || 'Beat 1';
    const last = beats[beats.length - 1];
    if (last && last.beatTitle === beatTitle) {
      last.lines.push(line);
    } else {
      beats.push({ beatTitle, lines: [line] });
    }
  }

  const nodes: CampaignNode[] = [];
  let nodeIdx = 0;

  const pushNode = (
    type: CampaignNode['type'],
    title: string,
    subtitle: string,
    beatTitle: string,
    lineIds: string[]
  ) => {
    nodes.push({
      id: `node_${project.id}_${nodeIdx}_${type}_${lineIds[0]}`,
      index: nodeIdx++,
      type,
      title,
      subtitle,
      beatTitle,
      lineIds,
    });
  };

  const learnedSoFar: ScriptLine[] = [];

  beats.forEach((beat, bIdx) => {
    const beatLines = beat.lines;
    const windowIds: string[] = [];

    beatLines.forEach((line, lIdx) => {
      const globalNum = learnedSoFar.length + 1;
      const snippet = line.text.length > 42 ? `${line.text.slice(0, 42).trim()}…` : line.text;

      // 1. Learn individual thought/line (Stages 1 -> 4)
      pushNode(
        'learn_line',
        `Line ${globalNum}`,
        `"${snippet}"`,
        beat.beatTitle,
        [line.id]
      );

      learnedSoFar.push(line);
      windowIds.push(line.id);

      // 2. Cumulative combination after 2nd & 3rd line in a beat (bounded to avoid excessive repetition)
      if (lIdx === 1 && beatLines.length >= 2) {
        pushNode(
          'combine',
          `Link Lines ${globalNum - 1}–${globalNum}`,
          'Recite both thoughts together from memory',
          beat.beatTitle,
          [beatLines[0].id, beatLines[1].id]
        );
      } else if (lIdx === 2 && beatLines.length >= 3) {
        pushNode(
          'combine',
          `Link Lines ${globalNum - 2}–${globalNum}`,
          'Chain all three thoughts seamlessly',
          beat.beatTitle,
          [beatLines[0].id, beatLines[1].id, beatLines[2].id]
        );
      } else if (lIdx > 2 && lIdx % 2 === 0 && lIdx < beatLines.length - 1) {
        const recent = beatLines.slice(Math.max(0, lIdx - 2), lIdx + 1).map((x) => x.id);
        pushNode(
          'combine',
          `Chain Beat Segment`,
          `Recite lines ${globalNum - recent.length + 1}–${globalNum} together`,
          beat.beatTitle,
          recent
        );
      }

      // 3. Stage 5 Retention Reintroduction after learning 3+ subsequent lines
      if (learnedSoFar.length >= 4 && learnedSoFar.length % 3 === 1) {
        const earlierLine = learnedSoFar[learnedSoFar.length - 4];
        pushNode(
          'retention_check',
          `Retention Check`,
          `Revisit earlier line from memory after practising new material`,
          beat.beatTitle,
          [earlierLine.id]
        );
      }
    });

    // 4. Beat Checkpoint combining all lines in this beat
    if (beatLines.length >= 2) {
      pushNode(
        'checkpoint',
        `Checkpoint: ${beat.beatTitle}`,
        `Perform all ${beatLines.length} lines in ${beat.beatTitle} unassisted`,
        beat.beatTitle,
        beatLines.map((l) => l.id)
      );
    }

    // Cross-beat bridge if there are multiple beats
    if (bIdx > 0 && learnedSoFar.length >= 4) {
      const bridgeStart = Math.max(0, learnedSoFar.length - Math.min(6, learnedSoFar.length));
      const prevBeatAnchor = beats[bIdx - 1].lines[0];
      if (prevBeatAnchor) {
        pushNode(
          'retention_check',
          `Retention Bridge`,
          `Verify long-term recall from ${beats[bIdx - 1].beatTitle}`,
          beat.beatTitle,
          [prevBeatAnchor.id]
        );
      }
      void bridgeStart;
    }
  });

  // 5. Final Full Scene Performance node
  pushNode(
    'full_scene',
    'Full Scene Off-Book',
    `Perform all ${playerLines.length} lines from start to finish without assistance`,
    'Complete Scene',
    playerLines.map((l) => l.id)
  );

  return nodes;
}

export function calculateSceneMastery(
  project: ScriptProject,
  progress: ProjectProgress | undefined
): {
  overallPercent: number;
  immediateCount: number;
  retentionCount: number;
  totalPlayerLines: number;
  dueReviewCount: number;
  weakLineCount: number;
} {
  const playerLines = getPlayerLines(project);
  const totalPlayerLines = playerLines.length;
  if (totalPlayerLines === 0) {
    return {
      overallPercent: 0,
      immediateCount: 0,
      retentionCount: 0,
      totalPlayerLines: 0,
      dueReviewCount: 0,
      weakLineCount: 0,
    };
  }

  const now = Date.now();
  let sum = 0;
  let immediateCount = 0;
  let retentionCount = 0;
  let dueReviewCount = 0;
  let weakLineCount = 0;

  for (const line of playerLines) {
    const lp = progress?.lines[line.id];
    if (!lp) continue;
    sum += lp.masteryScore;
    if (lp.immediateMastered) immediateCount++;
    if (lp.retentionVerified) retentionCount++;
    if (lp.immediateMastered && (lp.nextReviewAt <= now || !lp.retentionVerified)) {
      dueReviewCount++;
    }
    if (
      Object.keys(lp.strugglingWords).length > 0 ||
      (lp.totalAttempts >= 2 && lp.successfulAttempts / lp.totalAttempts < 0.7)
    ) {
      weakLineCount++;
    }
  }

  return {
    overallPercent: Math.round(sum / totalPlayerLines),
    immediateCount,
    retentionCount,
    totalPlayerLines,
    dueReviewCount,
    weakLineCount,
  };
}

export interface DeadlinePlan {
  daysRemaining: number;
  linesRemaining: number;
  dailyNewLines: number;
  dailyReviews: number;
  statusLabel: string;
}

export function calculateDeadlinePlan(
  project: ScriptProject,
  progress: ProjectProgress | undefined
): DeadlinePlan | null {
  if (!project.deadline) return null;
  const target = new Date(`${project.deadline}T23:59:59`).getTime();
  if (Number.isNaN(target)) return null;

  const stats = calculateSceneMastery(project, progress);
  const msLeft = target - Date.now();
  const daysRemaining = Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
  const linesRemaining = Math.max(0, stats.totalPlayerLines - stats.immediateCount);

  if (linesRemaining === 0 && stats.retentionCount === stats.totalPlayerLines) {
    return {
      daysRemaining,
      linesRemaining: 0,
      dailyNewLines: 0,
      dailyReviews: Math.min(4, stats.totalPlayerLines),
      statusLabel: 'Off-book and retention verified — maintain with light runs.',
    };
  }

  if (daysRemaining <= 1) {
    return {
      daysRemaining,
      linesRemaining,
      dailyNewLines: linesRemaining,
      dailyReviews: stats.dueReviewCount,
      statusLabel:
        daysRemaining === 0
          ? 'Performance day — focus on full run-throughs and cue drills.'
          : '1 day remaining — finish remaining lines today and run the full scene.',
    };
  }

  // Reserve the final 20% of days (min 1 day) purely for retention & full performance polish
  const learningDays = Math.max(1, Math.floor(daysRemaining * 0.8));
  const dailyNewLines = Math.max(1, Math.ceil(linesRemaining / learningDays));
  const dailyReviews = Math.max(2, Math.min(stats.totalPlayerLines, Math.ceil(stats.immediateCount * 0.4) + stats.dueReviewCount));

  return {
    daysRemaining,
    linesRemaining,
    dailyNewLines,
    dailyReviews,
    statusLabel: `Learn ${dailyNewLines} ${dailyNewLines === 1 ? 'line' : 'lines'}/day and review ${dailyReviews} to be off-book with polish days to spare.`,
  };
}
