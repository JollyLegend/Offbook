import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  Eye,
  Flag,
  Flame,
  Keyboard,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { alignTranscript } from '../engine/alignment';
import {
  calculateAttemptXp,
  evaluateAchievements,
  ACHIEVEMENTS,
} from '../engine/gamification';
import {
  buildCampaignNodes,
  generateMaskedTokens,
  getPlayerLines,
  getPrecedingCueLine,
  recordLineAttempt,
  STAGE_META,
} from '../engine/learningEngine';
import { soundEffects } from '../engine/soundEffects';
import {
  defaultSpeechRecognition,
  MicPermissionState,
  RecognitionStatus,
} from '../engine/speechRecognition';
import {
  localWhisperRecognition,
  WhisperModelProgress,
} from '../engine/whisperRecognition';
import { defaultSpeechSynthesis } from '../engine/speechSynthesis';
import {
  AlignmentResult,
  AppSettings,
  CampaignNode,
  GameMode,
  LearningStage,
  LineProgress,
  ProjectProgress,
  ScriptLine,
  ScriptProject,
  SessionSummary,
  UserProfile,
} from '../types/offbook';

interface RehearsalStudioProps {
  project: ScriptProject;
  mode: GameMode;
  campaignNode?: CampaignNode;
  progress: ProjectProgress | undefined;
  allProgress: Record<string, ProjectProgress>;
  profile: UserProfile;
  onUpdateLineProgress: (
    projectId: string,
    lineId: string,
    updated: LineProgress,
    xpDelta: number,
    passed: boolean,
    newAchievementIds: string[],
    completedNode?: { nodeId: string; accuracy: number },
    performanceAccuracy?: number
  ) => void;
  onSaveSessionSummary: (summary: SessionSummary) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onExitToCampaign: () => void;
  onLaunchNextNode: (node: CampaignNode) => void;
}

interface QueueItem {
  line: ScriptLine;
  cueLines: ScriptLine[];
  forcedStage?: LearningStage;
  isRetentionTest?: boolean;
  singlePass?: boolean; // true for combine/checkpoint/performance/dialogue/random_cue
}

interface PerformanceRecord {
  line: ScriptLine;
  transcript: string;
  alignment: AlignmentResult;
}

function getInterveningPartnerLines(
  project: ScriptProject,
  targetLineId: string,
  previousPlayerLineId: string | null
): ScriptLine[] {
  if (project.mode !== 'dialogue') return [];
  const playerSet = new Set(project.playerCharacters.map((c) => c.toUpperCase()));
  const targetIdx = project.lines.findIndex((l) => l.id === targetLineId);
  if (targetIdx <= 0) return [];

  let startIdx = 0;
  if (previousPlayerLineId) {
    const prevIdx = project.lines.findIndex((l) => l.id === previousPlayerLineId);
    if (prevIdx >= 0 && prevIdx < targetIdx) {
      startIdx = prevIdx + 1;
    }
  } else {
    // Only take immediately preceding partner lines before this player line
    startIdx = targetIdx;
    while (startIdx > 0) {
      const prev = project.lines[startIdx - 1];
      if (prev.type === 'dialogue' && playerSet.has(prev.character.toUpperCase())) {
        break;
      }
      startIdx--;
    }
  }

  return project.lines
    .slice(startIdx, targetIdx)
    .filter((l) => l.type === 'dialogue' && !playerSet.has(l.character.toUpperCase()));
}

function buildSessionQueue(
  project: ScriptProject,
  mode: GameMode,
  campaignNode: CampaignNode | undefined,
  progress: ProjectProgress | undefined
): QueueItem[] {
  const playerLines = getPlayerLines(project);
  if (playerLines.length === 0) return [];

  const lineById = new Map(project.lines.map((l) => [l.id, l]));

  if (mode === 'campaign' && campaignNode) {
    const targetLines = campaignNode.lineIds
      .map((id) => lineById.get(id))
      .filter((l): l is ScriptLine => Boolean(l));

    if (campaignNode.type === 'learn_line' && targetLines[0]) {
      const line = targetLines[0];
      const cue = getPrecedingCueLine(project, line.id);
      const isPartnerCue =
        cue && !project.playerCharacters.includes(cue.character.toUpperCase());
      const alreadyMastered = Boolean(progress?.lines[line.id]?.immediateMastered);
      return [
        {
          line,
          cueLines: isPartnerCue && cue ? [cue] : [],
          forcedStage: alreadyMastered ? 4 : undefined,
          singlePass: alreadyMastered,
        },
      ];
    }

    if (campaignNode.type === 'retention_check' && targetLines[0]) {
      const line = targetLines[0];
      const cue = getPrecedingCueLine(project, line.id);
      const isPartnerCue =
        cue && !project.playerCharacters.includes(cue.character.toUpperCase());
      return [
        {
          line,
          cueLines: isPartnerCue && cue ? [cue] : [],
          forcedStage: 5,
          isRetentionTest: true,
          singlePass: true,
        },
      ];
    }

    // combine, checkpoint, full_scene: chain lines seamlessly from memory
    return targetLines.map((line, idx) => ({
      line,
      cueLines: getInterveningPartnerLines(
        project,
        line.id,
        idx > 0 ? targetLines[idx - 1].id : null
      ),
      forcedStage: 4,
      singlePass: true,
    }));
  }

  if (mode === 'performance' || mode === 'dialogue') {
    return playerLines.map((line, idx) => ({
      line,
      cueLines: getInterveningPartnerLines(
        project,
        line.id,
        idx > 0 ? playerLines[idx - 1].id : null
      ),
      forcedStage: mode === 'performance' ? 4 : undefined,
      singlePass: true,
    }));
  }

  if (mode === 'monologue') {
    const unmastered = playerLines.filter((l) => !progress?.lines[l.id]?.immediateMastered);
    const chosen = unmastered.length > 0 ? unmastered.slice(0, 4) : playerLines;
    return chosen.map((line) => ({
      line,
      cueLines: [],
      forcedStage: unmastered.length === 0 ? 4 : undefined,
      singlePass: unmastered.length === 0,
    }));
  }

  if (mode === 'random_cue') {
    const shuffled = [...playerLines].sort(() => Math.random() - 0.5).slice(0, 8);
    return shuffled.map((line) => {
      const cue = getPrecedingCueLine(project, line.id);
      return {
        line,
        cueLines: cue ? [cue] : [],
        forcedStage: 4,
        singlePass: true,
      };
    });
  }

  if (mode === 'weakness') {
    const scored = playerLines
      .map((line) => {
        const lp = progress?.lines[line.id];
        const weakCount = lp ? Object.keys(lp.strugglingWords).length : 0;
        const missRate =
          lp && lp.totalAttempts > 0 ? 1 - lp.successfulAttempts / lp.totalAttempts : 0.25;
        return { line, weight: weakCount * 3 + missRate * 5 + (100 - (lp?.masteryScore ?? 0)) / 50 };
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 6);

    return scored.map(({ line }) => {
      const cue = getPrecedingCueLine(project, line.id);
      const isPartner = cue && !project.playerCharacters.includes(cue.character.toUpperCase());
      return {
        line,
        cueLines: isPartner && cue ? [cue] : [],
        forcedStage: 3,
        singlePass: true,
      };
    });
  }

  // daily_review: spaced repetition due lines
  const now = Date.now();
  const due = playerLines.filter((l) => {
    const lp = progress?.lines[l.id];
    return lp && lp.immediateMastered && (lp.nextReviewAt <= now || !lp.retentionVerified);
  });
  const pool =
    due.length > 0
      ? due
      : [...playerLines]
          .sort(
            (a, b) =>
              (progress?.lines[a.id]?.masteryScore ?? 0) -
              (progress?.lines[b.id]?.masteryScore ?? 0)
          )
          .slice(0, 6);

  return pool.map((line) => {
    const cue = getPrecedingCueLine(project, line.id);
    const isPartner = cue && !project.playerCharacters.includes(cue.character.toUpperCase());
    return {
      line,
      cueLines: isPartner && cue ? [cue] : [],
      forcedStage: 5,
      isRetentionTest: true,
      singlePass: true,
    };
  });
}

export const RehearsalStudio: React.FC<RehearsalStudioProps> = ({
  project,
  mode,
  campaignNode,
  progress,
  allProgress,
  profile,
  onUpdateLineProgress,
  onSaveSessionSummary,
  onUpdateSettings,
  onExitToCampaign,
  onLaunchNextNode,
}) => {
  const settings = profile.settings;

  // Build deterministic queue once per session launch
  const [queue] = useState<QueueItem[]>(() =>
    buildSessionQueue(project, mode, campaignNode, progress)
  );

  const [queueIdx, setQueueIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hintLevel, setHintLevel] = useState(0);

  // Speech Recognition Engine (Local On-Device Whisper by default, or Browser Web Speech)
  const useLocalWhisper = settings.speechEngine !== 'web_speech';
  const activeSpeechProvider = useLocalWhisper
    ? localWhisperRecognition
    : defaultSpeechRecognition;
  const speechSupported = useMemo(
    () => activeSpeechProvider.isSupported(),
    [activeSpeechProvider]
  );
  const [whisperProgress, setWhisperProgress] = useState<WhisperModelProgress>(() =>
    localWhisperRecognition.getModelProgress()
  );
  const [inputMode, setInputMode] = useState<'mic' | 'typed'>(speechSupported ? 'mic' : 'typed');
  const [micPermission, setMicPermission] = useState<MicPermissionState>(
    speechSupported ? 'unknown' : 'unsupported'
  );
  const [recStatus, setRecStatus] = useState<RecognitionStatus>(
    speechSupported ? 'idle' : 'unsupported'
  );
  const [interimText, setInterimText] = useState('');
  const [finalText, setFinalText] = useState('');
  const [typedRecall, setTypedRecall] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [recError, setRecError] = useState<string | null>(null);
  const [recErrorCode, setRecErrorCode] = useState<string | null>(null);

  // Partner TTS State
  const [partnerSpeaking, setPartnerSpeaking] = useState(false);
  const [activePartnerLine, setActivePartnerLine] = useState<ScriptLine | null>(null);

  // Attempt Feedback & Transcription Report State
  const [lastAttempt, setLastAttempt] = useState<{
    transcript: string;
    alignment: AlignmentResult;
    stageAdvanced: boolean;
    xpEarned: number;
    retentionVerifiedNow: boolean;
    assistActivated: boolean;
  } | null>(null);
  const [showReportPanel, setShowReportPanel] = useState(false);
  const [showStageBanner, setShowStageBanner] = useState<string | null>(null);

  // Session Metrics & Performance Log
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionStats, setSessionStats] = useState({
    attempts: 0,
    passed: 0,
    accuracySum: 0,
    xpEarned: 0,
    linesMasteredNow: 0,
    retentionVerifiedCount: 0,
    newAchievements: [] as string[],
    weakWords: new Set<string>(),
  });
  const [performanceLog, setPerformanceLog] = useState<PerformanceRecord[]>([]);

  // Refs to prevent stale closures & echo loops
  const silenceTimerRef = useRef<number | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const cuePlaybackIdRef = useRef(0);
  const mountedRef = useRef(true);
  const evaluateTranscriptRef = useRef<(transcript: string, manualOverride?: boolean) => void>(() => {});

  const currentItem = queue[queueIdx];
  const currentLine = currentItem?.line;
  const currentLineProgress = currentLine ? progress?.lines[currentLine.id] : undefined;

  // Effective stage for current prompt
  const effectiveStage: LearningStage = useMemo(() => {
    if (!currentItem) return 1;
    if (currentItem.forcedStage) return currentItem.forcedStage;
    const saved = currentLineProgress?.stage ?? 1;
    return saved >= 5 ? 4 : saved;
  }, [currentItem, currentLineProgress]);

  const requiredReps = currentItem?.singlePass
    ? 1
    : Math.max(1, settings.stageReps[effectiveStage] ?? 2);
  const completedReps = currentItem?.singlePass
    ? 0
    : currentLineProgress && currentLineProgress.stage === effectiveStage
      ? currentLineProgress.stageRepsCompleted
      : 0;

  const maskedTokens = useMemo(() => {
    if (!currentLine) return [];
    return generateMaskedTokens(currentLine.text, effectiveStage, currentLineProgress, hintLevel);
  }, [currentLine, effectiveStage, currentLineProgress, hintLevel]);

  const allCampaignNodes = useMemo(() => buildCampaignNodes(project), [project]);
  const nextCampaignNode = useMemo(() => {
    if (!campaignNode) return null;
    const idx = allCampaignNodes.findIndex((n) => n.id === campaignNode.id);
    if (idx >= 0 && idx + 1 < allCampaignNodes.length) {
      return allCampaignNodes[idx + 1];
    }
    return null;
  }, [allCampaignNodes, campaignNode]);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (autoAdvanceTimerRef.current !== null) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  // Subscribe to Local Whisper model progress & preload automatically when selected
  useEffect(() => {
    const unsub = localWhisperRecognition.subscribeModelProgress((p) => {
      if (mountedRef.current) setWhisperProgress(p);
    });
    if (useLocalWhisper && localWhisperRecognition.isSupported()) {
      localWhisperRecognition.preload();
    }
    return unsub;
  }, [useLocalWhisper]);

  // Cleanup everything on unmount or engine change
  useEffect(() => {
    mountedRef.current = true;
    activeSpeechProvider.checkPermission().then((state) => {
      if (mountedRef.current) setMicPermission(state);
    });

    return () => {
      mountedRef.current = false;
      cuePlaybackIdRef.current += 1;
      clearTimers();
      defaultSpeechRecognition.abort();
      localWhisperRecognition.abort();
      defaultSpeechSynthesis.cancel();
    };
  }, [clearTimers, activeSpeechProvider]);

  const startListening = useCallback(async () => {
    if (paused || sessionDone || partnerSpeaking || inputMode !== 'mic') return;
    if (!activeSpeechProvider.isSupported()) {
      setMicPermission('unsupported');
      setInputMode('typed');
      return;
    }

    clearTimers();
    defaultSpeechSynthesis.cancel(); // Never allow reader audio while mic is live
    setRecError(null);
    setRecErrorCode(null);
    setInterimText('');
    setFinalText('');
    setLastAttempt(null);
    setShowReportPanel(false);
    soundEffects.playMicStart(settings.soundEnabled);

    await activeSpeechProvider.start(
      {
        onStatusChange: (status) => {
          if (!mountedRef.current) return;
          setRecStatus(status);
          if (status === 'listening') {
            setMicPermission('granted');
          }
        },
        onTranscriptUpdate: (finalChunk, interimChunk) => {
          if (!mountedRef.current) return;
          setFinalText(finalChunk);
          setInterimText(interimChunk);

          // For Web Speech API in hands-free mode, submit naturally after a comfortable pause
          if (
            !useLocalWhisper &&
            settings.handsFreeMode &&
            (finalChunk.trim() || interimChunk.trim())
          ) {
            if (silenceTimerRef.current !== null) clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = window.setTimeout(() => {
              activeSpeechProvider.stop();
            }, settings.silenceSubmitMs);
          }
        },
        onFinalResult: (transcript) => {
          if (!mountedRef.current) return;
          if (silenceTimerRef.current !== null) {
            clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = null;
          }
          evaluateTranscriptRef.current(transcript, false);
        },
        onError: (code, message) => {
          if (!mountedRef.current) return;
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setMicPermission('denied');
          }
          setRecErrorCode(code);
          setRecError(message);
        },
        onAudioLevel: (lvl) => {
          if (mountedRef.current) setAudioLevel(lvl);
        },
      },
      {
        lang: 'en-US',
        handsFreeSilenceMs: settings.handsFreeMode ? settings.silenceSubmitMs : 0,
      }
    );
  }, [
    paused,
    sessionDone,
    partnerSpeaking,
    inputMode,
    activeSpeechProvider,
    useLocalWhisper,
    clearTimers,
    settings.soundEnabled,
    settings.handsFreeMode,
    settings.silenceSubmitMs,
  ]);

  const stopListening = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    activeSpeechProvider.stop();
  }, [activeSpeechProvider]);

  /**
   * Speaks preceding non-player cue lines verbatim via speechSynthesis,
   * guaranteeing microphone recognition is strictly stopped during playback
   * and waiting an acoustic buffer (`readerPauseMs`) before re-arming mic.
   */
  const playCuesThenListen = useCallback(
    async (cues: ScriptLine[], autoListenAfter: boolean) => {
      const playbackId = ++cuePlaybackIdRef.current;
      clearTimers();
      defaultSpeechRecognition.abort();
      localWhisperRecognition.abort();
      defaultSpeechSynthesis.cancel();
      setRecStatus(speechSupported ? 'idle' : 'unsupported');

      if (cues.length > 0 && defaultSpeechSynthesis.isSupported()) {
        setPartnerSpeaking(true);
        for (const cue of cues) {
          if (cuePlaybackIdRef.current !== playbackId || !mountedRef.current) {
            setPartnerSpeaking(false);
            setActivePartnerLine(null);
            return;
          }
          setActivePartnerLine(cue);
          const charCfg = project.characters.find(
            (c) => c.name.toUpperCase() === cue.character.toUpperCase()
          );
          await defaultSpeechSynthesis.speak(cue.text, {
            voiceURI: charCfg?.voiceURI,
            rate: charCfg?.rate ?? 1,
            pitch: charCfg?.pitch ?? 1,
          });
          // Short beat between multiple partner lines
          if (cues.length > 1) {
            await new Promise((r) => window.setTimeout(r, 220));
          }
        }

        if (cuePlaybackIdRef.current !== playbackId || !mountedRef.current) return;

        // Acoustic buffer pause so speaker tail never leaks into SpeechRecognition
        await new Promise((r) => window.setTimeout(r, settings.readerPauseMs));
        if (cuePlaybackIdRef.current !== playbackId || !mountedRef.current) return;
        setPartnerSpeaking(false);
        setActivePartnerLine(null);
      }

      if (autoListenAfter && settings.handsFreeMode && inputMode === 'mic' && !paused) {
        void startListening();
      }
    },
    [
      clearTimers,
      speechSupported,
      project.characters,
      settings.readerPauseMs,
      settings.handsFreeMode,
      inputMode,
      paused,
      startListening,
    ]
  );

  // Finalize session summary cleanly
  const finishSession = useCallback(
    (finalStats: typeof sessionStats, finalPerfLog?: PerformanceRecord[]) => {
      cuePlaybackIdRef.current += 1;
      clearTimers();
      defaultSpeechRecognition.abort();
      localWhisperRecognition.abort();
      defaultSpeechSynthesis.cancel();
      setPartnerSpeaking(false);
      setSessionDone(true);
      soundEffects.playCheckpoint(settings.soundEnabled);

      const avgAcc =
        finalStats.attempts > 0
          ? Math.round(finalStats.accuracySum / finalStats.attempts)
          : 0;

      const summary: SessionSummary = {
        id: `sess_${Date.now().toString(36)}`,
        projectId: project.id,
        projectTitle: project.title,
        mode,
        timestamp: Date.now(),
        attemptsCount: finalStats.attempts,
        passedCount: finalStats.passed,
        averageAccuracy: avgAcc,
        xpEarned: finalStats.xpEarned,
        linesMasteredNow: finalStats.linesMasteredNow,
        retentionVerifiedCount: finalStats.retentionVerifiedCount,
        newlyUnlockedAchievements: finalStats.newAchievements,
        weakWords: Array.from(finalStats.weakWords).slice(0, 8),
      };

      onSaveSessionSummary(summary);
      if (finalPerfLog) {
        setPerformanceLog(finalPerfLog);
      }
    },
    [clearTimers, settings.soundEnabled, project.id, project.title, mode, onSaveSessionSummary]
  );

  const advanceToNextPrompt = useCallback(
    (updatedStats?: typeof sessionStats, updatedPerfLog?: PerformanceRecord[]) => {
      clearTimers();
      setLastAttempt(null);
      setInterimText('');
      setFinalText('');
      setTypedRecall('');
      setHintLevel(0);
      setShowReportPanel(false);
      setRecError(null);

      if (queueIdx + 1 < queue.length) {
        setQueueIdx((prev) => prev + 1);
      } else {
        finishSession(updatedStats ?? sessionStats, updatedPerfLog);
      }
    },
    [clearTimers, queueIdx, queue.length, finishSession, sessionStats]
  );

  // Trigger cue playback whenever queue item changes (and not paused)
  useEffect(() => {
    if (!currentItem || sessionDone || paused) return;
    setLastAttempt(null);
    setHintLevel(0);
    setTypedRecall('');
    setInterimText('');
    setFinalText('');
    setRecError(null);

    if (currentItem.cueLines.length > 0) {
      void playCuesThenListen(currentItem.cueLines, true);
    } else if (settings.handsFreeMode && inputMode === 'mic' && queueIdx > 0) {
      // Auto-arm mic on subsequent lines in hands-free mode
      void startListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueIdx, sessionDone]);

  // Core Attempt Evaluation Handler
  const evaluateTranscript = useCallback(
    (transcript: string, manualAcceptOverride = false) => {
      if (!currentItem || !currentLine || sessionDone) return;

      const rawAlignment = alignTranscript(
        currentLine.text,
        transcript,
        settings.accuracyMode
      );

      const alignment: AlignmentResult = manualAcceptOverride
        ? {
            ...rawAlignment,
            passed: true,
            accuracy: Math.max(92, rawAlignment.accuracy),
            feedbackSummary: 'Accepted via actor transcription review.',
          }
        : rawAlignment;

      const prevProgress = progress?.lines[currentLine.id];
      const result = recordLineAttempt(prevProgress, currentLine.id, alignment, settings, {
        overrideStage: currentItem.forcedStage,
        isRetentionTest: currentItem.isRetentionTest,
        hintUsed: hintLevel >= 2,
      });

      const nextStreak = alignment.passed ? profile.currentStreak + 1 : 0;
      const attemptXp = calculateAttemptXp({
        passed: alignment.passed,
        accuracy: alignment.accuracy,
        stage: effectiveStage,
        stageAdvanced: result.stageAdvanced,
        retentionVerifiedNow: result.retentionVerifiedNow,
        improvedWeakWord: result.improvedWeakWord,
        streak: nextStreak,
      });

      const isFinalStepOfQueue =
        queueIdx + 1 >= queue.length &&
        (currentItem.singlePass || result.lineImmediateMasteredNow || (result.stageAdvanced && result.updated.stage >= 5));

      const isCheckpointCleared =
        isFinalStepOfQueue &&
        (campaignNode?.type === 'checkpoint' || campaignNode?.type === 'combine');
      const isFullSceneCompleted =
        isFinalStepOfQueue &&
        (mode === 'performance' || campaignNode?.type === 'full_scene');
      const isDialogueCompleted =
        isFinalStepOfQueue && (mode === 'dialogue' || project.mode === 'dialogue');

      // Evaluate achievements
      const simulatedAllProgress: Record<string, ProjectProgress> = {
        ...allProgress,
        [project.id]: {
          projectId: project.id,
          lines: {
            ...(progress?.lines ?? {}),
            [currentLine.id]: result.updated,
          },
          nodes: progress?.nodes ?? {},
          fullScenePerformances: progress?.fullScenePerformances ?? 0,
          bestPerformanceAccuracy: progress?.bestPerformanceAccuracy ?? 0,
        },
      };

      const unlockedNow = evaluateAchievements({
        profile: {
          ...profile,
          currentStreak: nextStreak,
          bestStreak: Math.max(profile.bestStreak, nextStreak),
        },
        allProgress: simulatedAllProgress,
        latestAccuracy: alignment.passed ? alignment.accuracy : 0,
        improvedWeakWord: result.improvedWeakWord,
        retentionVerifiedNow: result.retentionVerifiedNow,
        checkpointCleared: isCheckpointCleared,
        dialogueCompleted: isDialogueCompleted,
        fullSceneCompleted: isFullSceneCompleted,
      });

      const achBonusXp = unlockedNow.reduce((acc, a) => acc + a.xpBonus, 0);
      const totalXp = attemptXp + achBonusXp;

      const updatedStats = {
        attempts: sessionStats.attempts + 1,
        passed: sessionStats.passed + (alignment.passed ? 1 : 0),
        accuracySum: sessionStats.accuracySum + alignment.accuracy,
        xpEarned: sessionStats.xpEarned + totalXp,
        linesMasteredNow:
          sessionStats.linesMasteredNow + (result.lineImmediateMasteredNow ? 1 : 0),
        retentionVerifiedCount:
          sessionStats.retentionVerifiedCount + (result.retentionVerifiedNow ? 1 : 0),
        newAchievements: [
          ...sessionStats.newAchievements,
          ...unlockedNow.map((a) => a.id),
        ],
        weakWords: new Set([
          ...sessionStats.weakWords,
          ...alignment.missedWords,
          ...alignment.incorrectWords,
        ]),
      };
      setSessionStats(updatedStats);

      const nodeCompletion =
        campaignNode && isFinalStepOfQueue
          ? {
              nodeId: campaignNode.id,
              accuracy: Math.round(updatedStats.accuracySum / Math.max(1, updatedStats.attempts)),
            }
          : undefined;

      const perfAvg =
        mode === 'performance' && queueIdx + 1 >= queue.length
          ? Math.round(updatedStats.accuracySum / Math.max(1, updatedStats.attempts))
          : undefined;

      onUpdateLineProgress(
        project.id,
        currentLine.id,
        result.updated,
        totalXp,
        alignment.passed,
        unlockedNow.map((a) => a.id),
        nodeCompletion,
        perfAvg
      );

      // Performance Mode: Do NOT interrupt the actor mid-scene! Log silently and keep moving.
      if (mode === 'performance') {
        const nextPerfLog = [
          ...performanceLog,
          { line: currentLine, transcript, alignment },
        ];
        setPerformanceLog(nextPerfLog);
        if (queueIdx + 1 < queue.length) {
          advanceToNextPrompt(updatedStats, nextPerfLog);
        } else {
          finishSession(updatedStats, nextPerfLog);
        }
        return;
      }

      // Audio & visual feedback
      if (alignment.passed) {
        if (result.stageAdvanced || result.lineImmediateMasteredNow) {
          soundEffects.playStageAdvance(settings.soundEnabled);
          setShowStageBanner(
            result.lineImmediateMasteredNow
              ? 'Off-Book Achieved · Line Memorised'
              : `Advanced to ${STAGE_META[result.updated.stage].shortName}`
          );
          window.setTimeout(() => {
            if (mountedRef.current) setShowStageBanner(null);
          }, 1800);
        } else {
          soundEffects.playSuccess(settings.soundEnabled);
        }
      } else {
        soundEffects.playRetry(settings.soundEnabled);
      }

      setLastAttempt({
        transcript,
        alignment,
        stageAdvanced: result.stageAdvanced,
        xpEarned: totalXp,
        retentionVerifiedNow: result.retentionVerifiedNow,
        assistActivated: !alignment.passed && result.updated.assistBoost > (prevProgress?.assistBoost ?? 0),
      });
      setTypedRecall('');

      // Automatic progression logic
      if (alignment.passed) {
        const lineFinishedInLearnMode =
          !currentItem.singlePass &&
          (result.lineImmediateMasteredNow || result.updated.stage >= 5);
        const shouldAdvanceStep = currentItem.singlePass || lineFinishedInLearnMode;

        if (shouldAdvanceStep) {
          if (settings.handsFreeMode) {
            autoAdvanceTimerRef.current = window.setTimeout(() => {
              if (!mountedRef.current) return;
              advanceToNextPrompt(updatedStats);
            }, settings.autoAdvanceDelayMs);
          }
        } else if (settings.handsFreeMode && inputMode === 'mic') {
          // Stay on same line for next repetition / next stage, auto re-arm mic cleanly
          setHintLevel(0);
          autoAdvanceTimerRef.current = window.setTimeout(() => {
            if (!mountedRef.current || paused) return;
            if (currentItem.cueLines.length > 0 && result.stageAdvanced) {
              void playCuesThenListen(currentItem.cueLines, true);
            } else {
              void startListening();
            }
          }, settings.autoAdvanceDelayMs);
        }
      }
    },
    [
      currentItem,
      currentLine,
      sessionDone,
      settings,
      progress,
      hintLevel,
      profile,
      effectiveStage,
      queueIdx,
      queue.length,
      campaignNode,
      mode,
      project.id,
      project.mode,
      allProgress,
      sessionStats,
      onUpdateLineProgress,
      performanceLog,
      advanceToNextPrompt,
      finishSession,
      inputMode,
      paused,
      playCuesThenListen,
      startListening,
    ]
  );

  useEffect(() => {
    evaluateTranscriptRef.current = evaluateTranscript;
  }, [evaluateTranscript]);

  // Keyboard shortcuts for effortless flow (Space = Mic Toggle, H = Hint, R = Repeat Cue)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (sessionDone) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (inputMode !== 'mic' || partnerSpeaking || paused) return;
        if (recStatus === 'listening') {
          stopListening();
        } else {
          void startListening();
        }
      } else if (e.key.toLowerCase() === 'h' && mode !== 'performance') {
        e.preventDefault();
        setHintLevel((h) => Math.min(3, h + 1));
      } else if (e.key.toLowerCase() === 'r' && currentItem && currentItem.cueLines.length > 0) {
        e.preventDefault();
        void playCuesThenListen(currentItem.cueLines, inputMode === 'mic');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sessionDone,
    inputMode,
    partnerSpeaking,
    paused,
    recStatus,
    stopListening,
    startListening,
    mode,
    currentItem,
    playCuesThenListen,
  ]);

  const handleTogglePause = () => {
    if (!paused) {
      cuePlaybackIdRef.current += 1;
      clearTimers();
      defaultSpeechRecognition.abort();
      localWhisperRecognition.abort();
      defaultSpeechSynthesis.cancel();
      setPartnerSpeaking(false);
      setPaused(true);
    } else {
      setPaused(false);
    }
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedRecall.trim()) return;
    evaluateTranscript(typedRecall.trim(), false);
  };

  const handleContinueManually = () => {
    if (!currentItem) return;
    const lineFinished =
      currentItem.singlePass || (currentLineProgress?.stage ?? 1) >= 5;
    if (lineFinished) {
      advanceToNextPrompt();
    } else {
      setLastAttempt(null);
      setHintLevel(0);
      if (inputMode === 'mic') void startListening();
    }
  };

  const modeTitle: Record<GameMode, string> = {
    campaign: campaignNode?.title ?? 'Campaign',
    monologue: 'Monologue Flow',
    dialogue: 'Dialogue Partner',
    random_cue: 'Random Cue',
    weakness: 'Weakness Training',
    performance: 'Full Scene Performance',
    daily_review: 'Daily Review',
  };

  // Empty queue safeguard
  if (queue.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center space-y-5">
        <h1 className="font-display text-2xl font-semibold text-[#F3EFE6]">
          No playable lines found for your selected character.
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Assign your role in the Script Editor so OFFBOOK knows which lines belong to you.
        </p>
        <button
          type="button"
          onClick={onExitToCampaign}
          className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 cursor-pointer"
        >
          Back to Campaign
        </button>
      </main>
    );
  }

  // Session Complete / Performance Report View
  if (sessionDone) {
    const avgAccuracy =
      sessionStats.attempts > 0
        ? Math.round(sessionStats.accuracySum / sessionStats.attempts)
        : 0;
    const uniqueAch = Array.from(new Set(sessionStats.newAchievements));

    return (
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 space-y-8">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-emerald-500/30 bg-[#14161B] p-7 sm:p-10 space-y-8"
        >
          <div className="space-y-2">
            <div className="text-xs font-medium text-emerald-400">
              {mode === 'performance' ? 'Performance Complete' : 'Session Complete'} · {project.title}
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F3EFE6]">
              {avgAccuracy >= 94
                ? 'Commanding recall.'
                : avgAccuracy >= 82
                  ? 'Strong rehearsal momentum.'
                  : 'Solid groundwork laid.'}
            </h1>
            <p className="text-sm text-[#9CA3AF]">
              {modeTitle[mode]} finished — progress and mastery metrics are saved locally.
            </p>
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-y border-white/[0.08] py-5">
            <div>
              <div className="text-xs text-[#9CA3AF]">Average Accuracy</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
                {avgAccuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9CA3AF]">XP Earned</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F3EFE6]">
                +{sessionStats.xpEarned}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9CA3AF]">Passed Deliveries</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F3EFE6]">
                {sessionStats.passed} / {sessionStats.attempts}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9CA3AF]">Off-Book / Retained</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F3EFE6]">
                {sessionStats.linesMasteredNow} / {sessionStats.retentionVerifiedCount}
              </div>
            </div>
          </div>

          {/* Newly Unlocked Achievements */}
          {uniqueAch.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <Award className="h-4 w-4" aria-hidden="true" />
                <span>Achievements Unlocked</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {uniqueAch.map((id) => {
                  const def = ACHIEVEMENTS.find((a) => a.id === id);
                  if (!def) return null;
                  return (
                    <div
                      key={id}
                      className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3.5"
                    >
                      <div className="text-sm font-semibold text-[#F3EFE6]">{def.title}</div>
                      <div className="text-xs text-[#C8C3B8] mt-0.5">{def.description}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Watch Words */}
          {sessionStats.weakWords.size > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-amber-300">Words to reinforce next</div>
              <p className="text-sm text-[#E5E0D5]">
                {Array.from(sessionStats.weakWords).slice(0, 12).join(' · ')}
              </p>
            </div>
          )}

          {/* Post-Scene Performance Mode Line-by-Line Report */}
          {mode === 'performance' && performanceLog.length > 0 && (
            <div className="space-y-4 pt-2">
              <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
                Scene Performance Breakdown
              </h2>
              <div className="divide-y divide-white/[0.08] rounded-xl border border-white/[0.08] bg-[#0C0D10]">
                {performanceLog.map((rec, i) => (
                  <div key={`${rec.line.id}_${i}`} className="p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#9CA3AF]">
                        Line {i + 1} · {rec.line.character}
                      </span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          rec.alignment.passed ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {rec.alignment.accuracy}% · {rec.alignment.feedbackSummary}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-1.5 gap-y-1 text-sm leading-relaxed">
                      {rec.alignment.tokens.map((tok, tIdx) => (
                        <span
                          key={tIdx}
                          className={
                            tok.status === 'correct'
                              ? 'text-emerald-300'
                              : tok.status === 'near'
                                ? 'text-amber-200 underline decoration-amber-400/60'
                                : tok.status === 'missing'
                                  ? 'text-red-400 underline decoration-dotted'
                                  : tok.status === 'incorrect' || tok.status === 'out_of_order'
                                    ? 'text-red-300 line-through decoration-red-400/80'
                                    : 'text-[#9CA3AF] italic'
                          }
                        >
                          {tok.expected ?? tok.spoken}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Navigation Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onExitToCampaign}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] px-4 py-2.5 text-sm font-medium text-[#E5E0D5] hover:bg-white/[0.06] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Campaign Map</span>
            </button>

            {nextCampaignNode && mode === 'campaign' && (
              <button
                type="button"
                onClick={() => onLaunchNextNode(nextCampaignNode)}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 cursor-pointer"
              >
                <span>Next: {nextCampaignNode.title}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </motion.section>
      </main>
    );
  }

  // Calculate overall session progress percentage
  const overallProgressPct = Math.min(
    100,
    Math.round(
      ((queueIdx + (currentItem.singlePass ? 0 : (effectiveStage - 1) / 4)) /
        Math.max(1, queue.length)) *
        100
    )
  );

  const stageInfo = STAGE_META[effectiveStage];
  const latestPrecedingCue = currentItem.cueLines[currentItem.cueLines.length - 1] ?? null;
  const liveTranscriptPreview = `${finalText} ${interimText}`.trim();
  const isListening = recStatus === 'listening';

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-4xl flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
      {/* Top Distraction-Free Progress Header */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                defaultSpeechRecognition.abort();
                localWhisperRecognition.abort();
                defaultSpeechSynthesis.cancel();
                onExitToCampaign();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#C8C3B8] hover:bg-white/[0.06] hover:text-[#F3EFE6] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exit</span>
            </button>
            <div className="text-xs sm:text-sm text-[#9CA3AF]">
              <span className="font-semibold text-[#F3EFE6]">{project.title}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>{modeTitle[mode]}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-[#C8C3B8]">
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Streak {profile.currentStreak}</span>
            </span>
            <span>
              Line {queueIdx + 1}/{queue.length}
            </span>
            <button
              type="button"
              aria-label={settings.soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
              onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
              className="rounded p-1.5 text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3EFE6] cursor-pointer"
            >
              {settings.soundEnabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Overall Scene Progress Bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${Math.max(4, overallProgressPct)}%` }}
          />
        </div>

        {/* Stage & Repetition Indicators */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[#C8C3B8]">
            <span className="font-semibold text-emerald-400">
              {mode === 'performance' ? 'Uninterrupted Performance' : stageInfo.shortName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#9CA3AF]">{currentLine.beatTitle}</span>
            {currentLineProgress && currentLineProgress.assistBoost > 0 && mode !== 'performance' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Adaptive assistance active</span>
              </>
            )}
          </div>

          {/* Repetition Progress Indicators */}
          {mode !== 'performance' && (
            <div className="flex items-center gap-2">
              <span className="text-[#9CA3AF]">Repetitions</span>
              <div className="flex items-center gap-1.5">
                {Array.from({ length: requiredReps }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-2 w-6 rounded-full transition-colors ${
                      i < completedReps ? 'bg-emerald-400' : 'bg-white/[0.12]'
                    }`}
                  />
                ))}
              </div>
              <span className="font-mono tabular-nums text-[#E5E0D5]">
                {completedReps}/{requiredReps}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Center Stage: Cue + Large Script Prompt + Word-Level Feedback */}
      <section className="my-6 flex flex-1 flex-col justify-center space-y-6">
        {/* Stage Advancement Toast */}
        <AnimatePresence>
          {showStageBanner && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mx-auto rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200"
            >
              {showStageBanner}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Partner Cue Box (Dialogue / Random Cue / Campaign Dialogue) */}
        {(activePartnerLine || latestPrecedingCue) && (
          <div
            className={`rounded-xl border px-5 py-4 transition-colors ${
              partnerSpeaking
                ? 'border-emerald-500/50 bg-[#151D1B]'
                : 'border-white/[0.08] bg-[#13151A]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs text-[#9CA3AF]">
              <div className="flex items-center gap-2">
                <span className="font-semibold uppercase tracking-wide text-[#E5E0D5]">
                  {(activePartnerLine ?? latestPrecedingCue)!.character}
                </span>
                <span>·</span>
                <span className={partnerSpeaking ? 'text-emerald-400 font-medium' : ''}>
                  {partnerSpeaking ? 'Reader speaking cue...' : 'Cue Line'}
                </span>
              </div>
              <button
                type="button"
                disabled={partnerSpeaking}
                onClick={() =>
                  void playCuesThenListen(currentItem.cueLines, inputMode === 'mic')
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C8C3B8] hover:text-[#F3EFE6] disabled:opacity-40 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Repeat Cue (R)</span>
              </button>
            </div>
            <p className="mt-2 font-display text-lg sm:text-xl text-[#D8D3C8] leading-relaxed">
              “{(activePartnerLine ?? latestPrecedingCue)!.text}”
            </p>
          </div>
        )}

        {/* Main Actor Line Canvas */}
        <div className="rounded-2xl border border-white/[0.09] bg-[#14161B] p-6 sm:p-10 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-semibold tracking-wider text-emerald-400">
              {currentLine.character}
            </span>
            <span className="text-[#9CA3AF]">
              {mode === 'performance'
                ? 'Speak your line from memory — no interruptions until curtain.'
                : stageInfo.instruction}
            </span>
          </div>

          {/* Script Prompt OR Post-Attempt Word-Level Diff */}
          {lastAttempt && mode !== 'performance' ? (
            <motion.div
              key="diff-view"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-5"
            >
              {/* Word-by-word highlighted sequence alignment */}
              <div
                aria-label="Word accuracy comparison"
                className="flex flex-wrap items-baseline gap-x-2 gap-y-2.5 text-2xl sm:text-3xl font-medium leading-snug"
              >
                {lastAttempt.alignment.tokens.map((tok, i) => {
                  if (tok.status === 'correct') {
                    return (
                      <span key={i} className="text-emerald-300">
                        {tok.expected}
                      </span>
                    );
                  }
                  if (tok.status === 'near') {
                    return (
                      <span
                        key={i}
                        title={`Heard "${tok.spoken}" — accepted`}
                        className="text-emerald-200 underline decoration-amber-400/70 underline-offset-4"
                      >
                        {tok.expected}
                      </span>
                    );
                  }
                  if (tok.status === 'missing') {
                    return (
                      <span
                        key={i}
                        title="Missed word"
                        className="rounded bg-red-500/15 px-1.5 py-0.5 text-red-300 underline decoration-dotted underline-offset-4"
                      >
                        {tok.expected}
                      </span>
                    );
                  }
                  if (tok.status === 'out_of_order') {
                    return (
                      <span
                        key={i}
                        title="Spoken out of order"
                        className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200 underline decoration-wavy"
                      >
                        {tok.expected}
                      </span>
                    );
                  }
                  if (tok.status === 'incorrect') {
                    return (
                      <span
                        key={i}
                        title={`Expected "${tok.expected}", heard "${tok.spoken}"`}
                        className="inline-flex flex-col items-start"
                      >
                        <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-red-300">
                          {tok.expected}
                        </span>
                        <span className="text-xs font-mono text-[#9CA3AF] line-through pl-1">
                          {tok.spoken}
                        </span>
                      </span>
                    );
                  }
                  // Extra word
                  return (
                    <span
                      key={i}
                      title="Extra word spoken"
                      className="text-lg font-mono text-[#9CA3AF] line-through"
                    >
                      +{tok.spoken}
                    </span>
                  );
                })}
              </div>

              {/* Dual-coded feedback summary bar */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                  lastAttempt.alignment.passed
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {lastAttempt.alignment.passed ? (
                    <Check className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-amber-300 shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-semibold font-mono tabular-nums">
                    {lastAttempt.alignment.accuracy}%
                  </span>
                  <span>{lastAttempt.alignment.feedbackSummary}</span>
                  {lastAttempt.xpEarned > 0 && (
                    <span className="font-mono text-xs text-emerald-300">
                      +{lastAttempt.xpEarned} XP
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {!lastAttempt.alignment.passed && (
                    <button
                      type="button"
                      onClick={() => setShowReportPanel((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs text-[#C8C3B8] hover:text-[#F3EFE6] underline cursor-pointer"
                    >
                      <Flag className="h-3 w-3" aria-hidden="true" />
                      <span>Report transcription error</span>
                    </button>
                  )}
                  {lastAttempt.alignment.passed && (
                    <button
                      type="button"
                      onClick={handleContinueManually}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#08120E] hover:bg-emerald-400 cursor-pointer"
                    >
                      <span>Continue</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {lastAttempt.assistActivated && (
                <p className="text-xs text-amber-300">
                  Adaptive assistance enabled — struggling words will be partially revealed on your next attempt.
                </p>
              )}

              {/* Report Transcription Error Panel */}
              {showReportPanel && !lastAttempt.alignment.passed && (
                <div className="rounded-lg border border-white/[0.1] bg-[#0C0D10] p-4 space-y-3 text-xs">
                  <div className="text-[#C8C3B8]">
                    Browser speech recognition heard:{' '}
                    <span className="font-mono text-[#F3EFE6]">
                      “{lastAttempt.transcript || '(empty)'}”
                    </span>
                  </div>
                  <p className="text-[#9CA3AF]">
                    Browser speech engines occasionally mishear accents, quiet delivery, or proper nouns. If you delivered the line accurately, you can accept this attempt or switch to Actor/Relaxed strictness.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowReportPanel(false);
                        evaluateTranscript(lastAttempt.transcript, true);
                      }}
                      className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                    >
                      Accept My Delivery
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReportPanel(false);
                        setLastAttempt(null);
                        if (inputMode === 'mic') void startListening();
                      }}
                      className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-[#E5E0D5] hover:bg-white/[0.06] cursor-pointer"
                    >
                      Retry Speaking
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            /* Active Prompt Stage View */
            <motion.div
              key={`${currentLine.id}_${effectiveStage}_${hintLevel}`}
              initial={{ opacity: 0.4, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className="min-h-[110px] flex flex-col justify-center"
            >
              {effectiveStage >= 4 && hintLevel === 0 && (currentLineProgress?.assistBoost ?? 0) === 0 ? (
                <div className="space-y-2 py-4">
                  <div className="font-display text-2xl sm:text-3xl text-[#6B7280] italic">
                    Deliver from memory ({currentLine.text.trim().split(/\s+/).length} words)
                  </div>
                  <p className="text-xs text-[#9CA3AF]">
                    {mode === 'performance'
                      ? 'Stay in the moment and speak naturally when ready.'
                      : 'Speak the complete line aloud, or tap Hint if you need the opening words.'}
                  </p>
                </div>
              ) : (
                <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-2 text-2xl sm:text-3xl font-medium leading-snug tracking-normal text-[#F3EFE6]">
                  {maskedTokens.map((tok, idx) => (
                    <span
                      key={idx}
                      className={
                        tok.hidden
                          ? tok.isFirstLetter
                            ? 'font-mono text-xl sm:text-2xl tracking-wider text-emerald-300/90'
                            : 'font-mono text-xl sm:text-2xl tracking-widest text-[#4B5563]'
                          : tok.revealedByHint
                            ? 'text-amber-200'
                            : tok.isStruggling
                              ? 'text-[#F3EFE6] underline decoration-amber-400/50 underline-offset-4'
                              : 'text-[#F3EFE6]'
                      }
                    >
                      {tok.display}
                    </span>
                  ))}
                </p>
              )}
            </motion.div>
          )}

          {/* Optional Dramaturgical Objective / Memory Anchor */}
          {settings.showBeatNotes &&
            mode !== 'performance' &&
            (currentLine.objective || currentLine.memoryCue) && (
              <div className="border-t border-white/[0.07] pt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-[#9CA3AF]">
                {currentLine.objective && (
                  <div>
                    <span className="text-[#C8C3B8] font-medium">Objective: </span>
                    <span>{currentLine.objective}</span>
                  </div>
                )}
                {currentLine.memoryCue && (
                  <div>
                    <span className="text-[#C8C3B8] font-medium">Memory anchor: </span>
                    <span>{currentLine.memoryCue}</span>
                  </div>
                )}
              </div>
            )}
        </div>
      </section>

      {/* Bottom Microphone & Controls Dock */}
      <footer className="space-y-4 border-t border-white/[0.08] pt-5 pb-2">
        {/* One-time On-Device Whisper Download Bar */}
        {useLocalWhisper && inputMode === 'mic' && whisperProgress.state === 'loading' && (
          <div className="rounded-lg border border-emerald-500/25 bg-[#14161B] px-3.5 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#E5E0D5] truncate">{whisperProgress.detail}</span>
              <span className="font-mono tabular-nums text-emerald-400 shrink-0">
                {whisperProgress.progress}%
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${Math.max(4, whisperProgress.progress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Live Interim Transcript & Mic Status */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {partnerSpeaking ? (
                <span className="font-medium text-emerald-400">
                  Rehearsal Partner Speaking · Mic Paused
                </span>
              ) : isListening ? (
                <span className="inline-flex items-center gap-2 font-medium text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    {useLocalWhisper ? 'Listening locally (Whisper)...' : 'Listening live...'}
                  </span>
                </span>
              ) : recStatus === 'processing' ? (
                <span className="text-emerald-300 font-medium">
                  {useLocalWhisper
                    ? 'Transcribing locally on-device...'
                    : 'Aligning transcript...'}
                </span>
              ) : inputMode === 'typed' ? (
                <span className="text-[#C8C3B8]">
                  Typed Recall Fallback · Evaluated with word-level alignment
                </span>
              ) : (
                <span className="text-[#9CA3AF]">
                  {useLocalWhisper ? 'Local Whisper' : 'Web Speech'} · Mic{' '}
                  {micPermission === 'denied'
                    ? 'Blocked'
                    : micPermission === 'unsupported'
                      ? 'Unavailable'
                      : 'Ready'}{' '}
                  · {settings.handsFreeMode ? 'Hands-free on' : 'Tap or Space to speak'}
                </span>
              )}
            </div>

            {/* Live Transcript Display */}
            {inputMode === 'mic' && (
              <div className="min-h-[24px] text-sm text-[#E5E0D5] truncate">
                {liveTranscriptPreview ? (
                  <span>
                    {useLocalWhisper ? (
                      <span className="text-[#C8C3B8]">{liveTranscriptPreview}</span>
                    ) : (
                      <>
                        “{finalText}
                        {interimText && (
                          <span className="text-[#9CA3AF]">
                            {finalText ? ' ' : ''}
                            {interimText}
                          </span>
                        )}
                        ”
                      </>
                    )}
                  </span>
                ) : (
                  <span className="text-xs text-[#6B7280]">
                    {isListening
                      ? useLocalWhisper
                        ? 'Speak naturally — press Finish Line (or Space) when done, or pause in Hands-Free mode.'
                        : 'Speak naturally at your own pace. Dramatic pauses are preserved.'
                      : 'Press Start Speaking (or Space) to deliver your line.'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Live Acoustic Energy Meter */}
          {isListening && (
            <div aria-hidden="true" className="flex h-6 items-end gap-1 shrink-0">
              {[0.3, 0.65, 1, 0.8, 0.45].map((mult, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-emerald-400 transition-all duration-75"
                  style={{
                    height: `${Math.max(4, Math.min(24, Math.round(audioLevel * 24 * mult + 4)))}px`,
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Recognition Error / Unsupported Browser Disclosure */}
        {recError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <span>{recError}</span>
            <div className="flex items-center gap-3 shrink-0">
              {!useLocalWhisper && (recErrorCode === 'network' || recErrorCode === 'unsupported') && (
                <button
                  type="button"
                  onClick={() => {
                    setRecError(null);
                    setRecErrorCode(null);
                    onUpdateSettings({ speechEngine: 'whisper_local' });
                  }}
                  className="font-semibold text-emerald-300 underline hover:text-emerald-200 cursor-pointer"
                >
                  Switch to Local Whisper
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRecError(null);
                  setInputMode('typed');
                }}
                className="font-semibold underline hover:text-white cursor-pointer"
              >
                Use Typed Recall
              </button>
            </div>
          </div>
        )}

        {/* Typed Recall Fallback Form */}
        {inputMode === 'typed' && (
          <form onSubmit={handleTypedSubmit} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={typedRecall}
                onChange={(e) => setTypedRecall(e.target.value)}
                placeholder="Type your line from memory and press Enter..."
                className="flex-1 rounded-lg border border-white/[0.14] bg-[#14161B] px-3.5 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!typedRecall.trim() || partnerSpeaking}
                className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
              >
                Check Line
              </button>
            </div>
            {!speechSupported && (
              <p className="text-[11px] text-[#9CA3AF]">
                Browser SpeechRecognition is unavailable in this browser. Chrome, Edge, or Safari with an active connection enable live microphone recognition.
              </p>
            )}
          </form>
        )}

        {/* Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Primary Mic Action */}
          <div className="flex flex-wrap items-center gap-2.5">
            {inputMode === 'mic' && (
              <>
                {isListening ? (
                  <button
                    type="button"
                    onClick={stopListening}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 transition-colors cursor-pointer"
                  >
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>Finish Line</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={partnerSpeaking || paused}
                    onClick={() => void startListening()}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span>{lastAttempt ? 'Speak Again' : 'Start Speaking'}</span>
                  </button>
                )}

                {isListening && (
                  <button
                    type="button"
                    onClick={() => {
                      activeSpeechProvider.abort();
                      setInterimText('');
                      setFinalText('');
                      setRecStatus('idle');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 py-2.5 text-xs font-medium text-[#C8C3B8] hover:bg-white/[0.06] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Restart</span>
                  </button>
                )}
              </>
            )}

            {/* Hint Button (Disabled in uninterrupted Performance Mode) */}
            {mode !== 'performance' && (
              <button
                type="button"
                disabled={effectiveStage === 1 && hintLevel === 0}
                onClick={() => setHintLevel((h) => Math.min(3, h + 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161B] px-3.5 py-2.5 text-xs font-medium text-[#E5E0D5] hover:bg-[#1E222B] disabled:opacity-35 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {hintLevel === 0
                    ? 'Hint (H)'
                    : hintLevel < 3
                      ? `More Hint (${hintLevel}/3)`
                      : 'Full Line Shown'}
                </span>
              </button>
            )}

            {/* Repeat Cue */}
            {currentItem.cueLines.length > 0 && (
              <button
                type="button"
                disabled={partnerSpeaking}
                onClick={() =>
                  void playCuesThenListen(currentItem.cueLines, inputMode === 'mic')
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161B] px-3.5 py-2.5 text-xs font-medium text-[#E5E0D5] hover:bg-[#1E222B] disabled:opacity-40 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Repeat Cue</span>
              </button>
            )}
          </div>

          {/* Secondary Controls: Pause, Hands-Free Toggle, Input Mode Switch */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePause}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-[#C8C3B8] hover:bg-white/[0.06] cursor-pointer"
            >
              {paused ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ handsFreeMode: !settings.handsFreeMode })
              }
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                settings.handsFreeMode
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/[0.1] text-[#9CA3AF] hover:text-[#F3EFE6]'
              }`}
            >
              Hands-Free: {settings.handsFreeMode ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              onClick={() => {
                defaultSpeechRecognition.abort();
                localWhisperRecognition.abort();
                setRecError(null);
                setRecStatus('idle');
                onUpdateSettings({
                  speechEngine: useLocalWhisper ? 'web_speech' : 'whisper_local',
                });
              }}
              className="rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3EFE6] cursor-pointer"
              title="Switch between 100% local on-device Whisper and browser Web Speech API"
            >
              {useLocalWhisper ? 'Engine: Local Whisper' : 'Engine: Web Speech'}
            </button>

            {speechSupported && (
              <button
                type="button"
                onClick={() => {
                  activeSpeechProvider.abort();
                  setInputMode((m) => (m === 'mic' ? 'typed' : 'mic'));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3EFE6] cursor-pointer"
                title="Switch between microphone recognition and typed recall fallback"
              >
                {inputMode === 'mic' ? (
                  <>
                    <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Type</span>
                  </>
                ) : (
                  <>
                    <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Use Mic</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </footer>
    </main>
  );
};
