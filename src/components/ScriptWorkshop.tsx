import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Check,
  Cpu,
  FileUp,
  Loader2,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  analyzeScriptWithGemini,
  checkAiServerAvailable,
  parseUploadedScriptFile,
} from '../engine/aiAnalysis';
import {
  analyzeScriptWithLocalAI,
  LocalAiProgress,
} from '../engine/localAiAnalyzer';
import {
  parseScriptLocally,
  splitScriptLinesIntoShortThoughts,
  ThoughtChunkSize,
} from '../engine/scriptParser';
import {
  defaultSpeechSynthesis,
  VoiceOption,
} from '../engine/speechSynthesis';
import {
  CharacterConfig,
  ScriptLine,
  ScriptMode,
  ScriptProject,
} from '../types/offbook';

interface ScriptWorkshopProps {
  existingProject: ScriptProject | null;
  onSaveProject: (project: ScriptProject) => void;
  onCancel: () => void;
}

export const ScriptWorkshop: React.FC<ScriptWorkshopProps> = ({
  existingProject,
  onSaveProject,
  onCancel,
}) => {
  const [step, setStep] = useState<'source' | 'review'>(existingProject ? 'review' : 'source');

  // Source fields
  const [title, setTitle] = useState(existingProject?.title ?? '');
  const [mode, setMode] = useState<ScriptMode>(existingProject?.mode ?? 'dialogue');
  const [chunkSize, setChunkSize] = useState<ThoughtChunkSize>('short');
  const [rawText, setRawText] = useState(existingProject?.rawText ?? '');
  const [sceneContext, setSceneContext] = useState(existingProject?.sceneContext ?? '');
  const [characterBackground, setCharacterBackground] = useState(
    existingProject?.characterBackground ?? ''
  );
  const [deadline, setDeadline] = useState(existingProject?.deadline ?? '');

  // Parsed / Editable Script fields
  const [characters, setCharacters] = useState<CharacterConfig[]>(
    existingProject?.characters ?? []
  );
  const [playerCharacters, setPlayerCharacters] = useState<string[]>(
    existingProject?.playerCharacters ?? []
  );
  const [lines, setLines] = useState<ScriptLine[]>(existingProject?.lines ?? []);
  const [aiAnalyzed, setAiAnalyzed] = useState(existingProject?.aiAnalyzed ?? false);

  // Loading & errors
  const [importingFile, setImportingFile] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [localAiProgress, setLocalAiProgress] = useState<LocalAiProgress | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [testingVoiceFor, setTestingVoiceFor] = useState<string | null>(null);
  const [aiServerAvailable, setAiServerAvailable] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    checkAiServerAvailable().then((ok) => {
      if (active) setAiServerAvailable(ok);
    });
    const unsub = defaultSpeechSynthesis.onVoicesChanged((list) => {
      setVoices(list);
    });
    return () => {
      active = false;
      unsub();
      defaultSpeechSynthesis.cancel();
    };
  }, []);

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setStatusError(null);
    setStatusNotice(null);
    setImportingFile(true);
    try {
      const extracted = await parseUploadedScriptFile(file);
      setRawText(extracted);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
      setStatusNotice(`Imported ${file.name} (${extracted.split(/\s+/).length} words).`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to import file.');
    } finally {
      setImportingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const applyParsedDraft = (
    draftChars: CharacterConfig[],
    draftLines: ScriptLine[],
    suggestedTitle?: string,
    wasAi = false
  ) => {
    // Auto-assign distinct available voices to non-player characters if possible
    const enrichedChars = draftChars.map((ch, idx) => ({
      ...ch,
      voiceURI: ch.voiceURI ?? voices[idx % Math.max(1, voices.length)]?.voiceURI,
    }));

    setCharacters(enrichedChars);
    setLines(draftLines.map((l, idx) => ({ ...l, index: idx })));
    setAiAnalyzed(wasAi);
    if (!title.trim() && suggestedTitle) {
      setTitle(suggestedTitle);
    }
    if (enrichedChars.length > 0) {
      setPlayerCharacters((prev) => {
        const valid = prev.filter((name) => enrichedChars.some((c) => c.name === name));
        return valid.length > 0 ? valid : [enrichedChars[0].name];
      });
    }
    setStep('review');
  };

  const handleRunAiAnalysis = async () => {
    if (!rawText.trim()) {
      setStatusError('Paste your script or import a TXT, PDF, or DOCX file first.');
      return;
    }
    setStatusError(null);
    setStatusNotice(null);
    setAnalyzing(true);

    try {
      const result = await analyzeScriptWithGemini({
        rawText,
        mode,
        sceneContext,
        characterBackground,
      });
      if (result.lines.length === 0) {
        throw new Error('No dialogue lines were extracted. Switching to local parser or try editing.');
      }
      const chunkedLines =
        chunkSize === 'short'
          ? splitScriptLinesIntoShortThoughts(result.lines, 'short')
          : result.lines;
      applyParsedDraft(result.characters, chunkedLines, result.suggestedTitle, true);
      setStatusNotice(
        'Gemini analysed beats, objectives, and cue lines while preserving your original script. Review and edit anything below.'
      );
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Gemini analysis failed. You can continue immediately with On-Device AI or Instant Local Parse.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRunLocalAiAnalysis = async () => {
    if (!rawText.trim()) {
      setStatusError('Paste your script or import a TXT, PDF, or DOCX file first.');
      return;
    }
    setStatusError(null);
    setStatusNotice(null);
    setAnalyzing(true);
    setLocalAiProgress({
      stage: 'downloading',
      progress: 5,
      detail: 'Initialising on-device browser AI...',
    });

    try {
      const result = await analyzeScriptWithLocalAI({
        rawText,
        mode,
        chunkSize,
        sceneContext,
        characterBackground,
        onProgress: (p) => setLocalAiProgress(p),
      });
      applyParsedDraft(result.characters, result.lines, result.suggestedTitle, true);
      setStatusNotice(
        `Analysed 100% locally via ${result.engineLabel} into bite-sized verbatim thoughts with beats, objectives, and memory cues.`
      );
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? `${err.message} You can still use Instant Local Parse below.`
          : 'On-device AI could not run on this device. Use Instant Local Parse instead.'
      );
    } finally {
      setAnalyzing(false);
      setLocalAiProgress(null);
    }
  };

  const handleLocalParse = () => {
    if (!rawText.trim()) {
      setStatusError('Paste your script or import a file first.');
      return;
    }
    setStatusError(null);
    const draft = parseScriptLocally(rawText, mode, chunkSize);
    applyParsedDraft(draft.characters, draft.lines, undefined, false);
    setStatusNotice(
      `Script parsed locally into ${draft.lines.filter((l) => l.type === 'dialogue').length} verbatim thoughts. You can adjust characters, beats, or text below.`
    );
  };

  const handleSplitExistingToShortThoughts = () => {
    const beforeCount = lines.filter((l) => l.type === 'dialogue').length;
    const expanded = splitScriptLinesIntoShortThoughts(lines, 'short');
    const afterCount = expanded.filter((l) => l.type === 'dialogue').length;
    setLines(expanded);
    setStatusNotice(
      afterCount > beforeCount
        ? `Split into ${afterCount} shorter, bite-sized thoughts (was ${beforeCount}) without changing a single word.`
        : 'All lines are already short, bite-sized thoughts.'
    );
  };

  const togglePlayerCharacter = (name: string) => {
    setPlayerCharacters((prev) => {
      if (prev.includes(name)) {
        if (prev.length === 1) return prev; // Keep at least one character selected
        return prev.filter((c) => c !== name);
      }
      return mode === 'monologue' ? [name] : [...prev, name];
    });
  };

  const updateCharacter = (name: string, patch: Partial<CharacterConfig>) => {
    setCharacters((prev) => prev.map((c) => (c.name === name ? { ...c, ...patch } : c)));
  };

  const handleTestVoice = async (char: CharacterConfig) => {
    setTestingVoiceFor(char.name);
    const sampleLine =
      lines.find((l) => l.type === 'dialogue' && l.character === char.name)?.text ??
      `Hello, this is ${char.name} reading your cue line.`;
    await defaultSpeechSynthesis.speak(sampleLine, {
      voiceURI: char.voiceURI,
      rate: char.rate,
      pitch: char.pitch,
    });
    setTestingVoiceFor(null);
  };

  const updateLine = (id: string, patch: Partial<ScriptLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const next = { ...l, ...patch };
        if (patch.character && patch.character !== 'STAGE') {
          const upper = patch.character.toUpperCase();
          next.character = upper;
          if (!characters.some((c) => c.name === upper)) {
            setCharacters((chars) => [...chars, { name: upper, rate: 1, pitch: 1 }]);
          }
        }
        return next;
      })
    );
  };

  const moveLine = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= lines.length) return;
    setLines((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((l, idx) => ({ ...l, index: idx }));
    });
  };

  const deleteLine = (id: string) => {
    setLines((prev) => prev.filter((l) => l.id !== id).map((l, idx) => ({ ...l, index: idx })));
  };

  const addNewLine = () => {
    const defaultChar =
      playerCharacters[0] ?? characters[0]?.name ?? 'SPEAKER';
    const lastLine = lines[lines.length - 1];
    const newLine: ScriptLine = {
      id: `manual_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      index: lines.length,
      type: 'dialogue',
      character: defaultChar,
      text: '',
      sceneTitle: lastLine?.sceneTitle ?? 'Scene 1',
      beatTitle: lastLine?.beatTitle ?? 'Beat 1',
    };
    setLines((prev) => [...prev, newLine]);
  };

  const handleSave = () => {
    const cleanedLines = lines
      .filter((l) => l.text.trim().length > 0)
      .map((l, idx) => ({ ...l, index: idx, text: l.text.trim() }));

    if (cleanedLines.filter((l) => l.type === 'dialogue').length === 0) {
      setStatusError('Add at least one dialogue line before saving.');
      return;
    }

    const activeChars = characters.filter((c) =>
      cleanedLines.some((l) => l.type === 'dialogue' && l.character === c.name)
    );
    const finalPlayerChars = playerCharacters.filter((c) =>
      activeChars.some((ac) => ac.name === c)
    );

    if (finalPlayerChars.length === 0 && activeChars.length > 0) {
      finalPlayerChars.push(activeChars[0].name);
    }

    const now = Date.now();
    const project: ScriptProject = {
      id: existingProject?.id ?? `script_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim() || 'Untitled Script',
      mode,
      rawText: rawText.trim() || cleanedLines.map((l) => `${l.character}: ${l.text}`).join('\n'),
      sceneContext: sceneContext.trim(),
      characterBackground: characterBackground.trim(),
      deadline: deadline || undefined,
      playerCharacters: finalPlayerChars,
      characters: activeChars,
      lines: cleanedLines,
      aiAnalyzed,
      createdAt: existingProject?.createdAt ?? now,
      updatedAt: now,
    };

    onSaveProject(project);
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-white/[0.08] pb-6">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F3EFE6] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Library</span>
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#F3EFE6]">
            {existingProject ? `Edit Script: ${existingProject.title}` : 'Import & Prepare Script'}
          </h1>
        </div>

        {/* Step Toggle */}
        <div className="flex items-center gap-1 rounded-lg bg-[#14161B] p-1 border border-white/[0.08] self-start">
          <button
            type="button"
            onClick={() => setStep('source')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              step === 'source'
                ? 'bg-[#232732] text-[#F3EFE6]'
                : 'text-[#9CA3AF] hover:text-[#F3EFE6]'
            }`}
          >
            1. Source &amp; Context
          </button>
          <button
            type="button"
            disabled={lines.length === 0}
            onClick={() => setStep('review')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              step === 'review'
                ? 'bg-[#232732] text-[#F3EFE6]'
                : 'text-[#9CA3AF] hover:text-[#F3EFE6]'
            }`}
          >
            2. Casting &amp; Beat Editor ({lines.length})
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {statusError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
          <div className="space-y-1">
            <p>{statusError}</p>
          </div>
        </div>
      )}

      {statusNotice && !statusError && (
        <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
          <Check className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
          <p>{statusNotice}</p>
        </div>
      )}

      {step === 'source' ? (
        <div className="space-y-8">
          {/* Metadata Row */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <div className="sm:col-span-2 space-y-2">
              <label htmlFor="script-title" className="block text-xs font-medium text-[#C8C3B8]">
                Project Title
              </label>
              <input
                id="script-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Hamlet Act III Scene 1, or Audition Side"
                className="w-full rounded-lg border border-white/[0.1] bg-[#14161B] px-3.5 py-2.5 text-sm text-[#F3EFE6] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="script-deadline" className="block text-xs font-medium text-[#C8C3B8]">
                Performance Deadline (Optional)
              </label>
              <input
                id="script-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full rounded-lg border border-white/[0.1] bg-[#14161B] px-3.5 py-2.5 text-sm text-[#F3EFE6] focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Mode selector */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#C8C3B8]">Rehearsal Format</span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode('dialogue')}
                className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                  mode === 'dialogue'
                    ? 'border-emerald-500/60 bg-emerald-500/10'
                    : 'border-white/[0.08] bg-[#14161B] hover:border-white/[0.16]'
                }`}
              >
                <div className="text-sm font-semibold text-[#F3EFE6]">Dialogue Scene</div>
                <p className="mt-1 text-xs text-[#9CA3AF]">
                  Multiple speakers with synthetic reader voices for every character other than yours.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setMode('monologue')}
                className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                  mode === 'monologue'
                    ? 'border-emerald-500/60 bg-emerald-500/10'
                    : 'border-white/[0.08] bg-[#14161B] hover:border-white/[0.16]'
                }`}
              >
                <div className="text-sm font-semibold text-[#F3EFE6]">Monologue</div>
                <p className="mt-1 text-xs text-[#9CA3AF]">
                  Splits a continuous speech into meaningful dramatic thoughts and chains them cumulatively.
                </p>
              </button>
            </div>
          </div>

          {/* Thought Chunk Size selector */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#C8C3B8]">
              Learning Chunk Size
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  {
                    id: 'short',
                    title: 'Short Thoughts (Recommended)',
                    desc: '5–12 word bite-sized clauses for the easiest memorisation, then chained together.',
                  },
                  {
                    id: 'medium',
                    title: 'Standard Sentences',
                    desc: '10–22 words per learning step, split at sentence boundaries.',
                  },
                  {
                    id: 'full',
                    title: 'Full Speeches',
                    desc: 'Keep each speaker turn intact without subdividing thoughts.',
                  },
                ] as { id: ThoughtChunkSize; title: string; desc: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChunkSize(opt.id)}
                  className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                    chunkSize === opt.id
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-white/[0.08] bg-[#14161B] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#F3EFE6]">{opt.title}</div>
                  <p className="mt-1 text-[11px] text-[#9CA3AF] leading-relaxed">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Script File Upload + Paste Box */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="raw-script" className="text-xs font-medium text-[#C8C3B8]">
                Script Text (Original dialogue is preserved verbatim)
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.pdf,.docx,.fountain,.md"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  disabled={importingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#14161B] px-3 py-1.5 text-xs font-medium text-[#E5E0D5] hover:bg-[#1C2029] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {importingFile ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Import TXT, PDF, or DOCX</span>
                </button>
              </div>
            </div>

            <textarea
              id="raw-script"
              rows={11}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                mode === 'dialogue'
                  ? 'MARCUS: You missed the seven o’clock by three years, Clara.\nCLARA: I drove straight from Glasgow the second your sister called.\n(Stage directions in parentheses or brackets)'
                  : 'Paste your monologue here. Paragraphs or sentences will be organised into playable dramatic thoughts without altering a single word.'
              }
              className="w-full rounded-xl border border-white/[0.1] bg-[#14161B] p-4 font-mono text-sm text-[#F3EFE6] placeholder:text-[#6B7280] leading-relaxed focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Optional Dramaturgical Context */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="scene-context" className="block text-xs font-medium text-[#C8C3B8]">
                Scene Context (Optional)
              </label>
              <textarea
                id="scene-context"
                rows={3}
                value={sceneContext}
                onChange={(e) => setSceneContext(e.target.value)}
                placeholder="Where are we? What just happened before the scene starts?"
                className="w-full rounded-lg border border-white/[0.1] bg-[#14161B] p-3 text-sm text-[#F3EFE6] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="char-bg" className="block text-xs font-medium text-[#C8C3B8]">
                Character Background (Optional)
              </label>
              <textarea
                id="char-bg"
                rows={3}
                value={characterBackground}
                onChange={(e) => setCharacterBackground(e.target.value)}
                placeholder="Relationships, secrets, or emotional stakes your character carries."
                className="w-full rounded-lg border border-white/[0.1] bg-[#14161B] p-3 text-sm text-[#F3EFE6] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* On-Device AI Progress Bar */}
          {localAiProgress && (
            <div className="rounded-xl border border-emerald-500/30 bg-[#14161B] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[#E5E0D5] truncate">{localAiProgress.detail}</span>
                <span className="font-mono tabular-nums text-emerald-400 shrink-0">
                  {localAiProgress.progress}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-200"
                  style={{ width: `${Math.max(5, localAiProgress.progress)}%` }}
                />
              </div>
            </div>
          )}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-6">
            <p className="text-xs text-[#9CA3AF] max-w-md">
              On-Device AI runs 100% locally in your browser (works on GitHub Pages with no server or API key, cached after first download). Instant Local Parse works immediately with zero download.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={analyzing || !rawText.trim()}
                onClick={handleLocalParse}
                className="rounded-lg border border-white/[0.12] bg-[#14161B] px-4 py-2.5 text-sm font-medium text-[#F3EFE6] hover:bg-[#1E222B] transition-colors cursor-pointer disabled:opacity-40"
              >
                Instant Local Parse
              </button>
              <button
                type="button"
                disabled={analyzing || !rawText.trim()}
                onClick={handleRunLocalAiAnalysis}
                className={
                  aiServerAvailable
                    ? 'inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer disabled:opacity-40'
                    : 'inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-40'
                }
              >
                {analyzing && localAiProgress ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Running On-Device AI...</span>
                  </>
                ) : (
                  <>
                    <Cpu className="h-4 w-4" aria-hidden="true" />
                    <span>Analyse with On-Device AI</span>
                  </>
                )}
              </button>
              {aiServerAvailable && (
                <button
                  type="button"
                  disabled={analyzing || !rawText.trim()}
                  onClick={handleRunAiAnalysis}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-40"
                >
                  {analyzing && !localAiProgress ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Analysing Script...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Analyse with Gemini</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Casting & Reader Voice Configuration */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
                  Casting &amp; Rehearsal Partner Voices
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Select the character(s) you are memorising. Other characters will be voiced verbatim by the synthetic reader.
                </p>
              </div>
              <span className="text-xs text-[#9CA3AF]">
                {aiAnalyzed ? 'AI-analysed structure · fully editable' : 'Local structure · fully editable'}
              </span>
            </div>

            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#14161B]">
              {characters.map((ch) => {
                const isPlayer = playerCharacters.includes(ch.name);
                const lineCount = lines.filter(
                  (l) => l.type === 'dialogue' && l.character === ch.name
                ).length;

                return (
                  <div
                    key={ch.name}
                    className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => togglePlayerCharacter(ch.name)}
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
                          isPlayer
                            ? 'border-emerald-500 bg-emerald-500 text-[#08120E]'
                            : 'border-white/25 bg-transparent hover:border-white/50'
                        }`}
                        aria-label={`Play as ${ch.name}`}
                      >
                        {isPlayer && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </button>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-[#F3EFE6]">{ch.name}</span>
                          <span className="text-xs text-[#9CA3AF] tabular-nums">
                            · {lineCount} {lineCount === 1 ? 'line' : 'lines'}
                          </span>
                          <span className={`text-xs font-medium ${isPlayer ? 'text-emerald-400' : 'text-[#9CA3AF]'}`}>
                            · {isPlayer ? 'Your Role' : 'Reader Voice'}
                          </span>
                        </div>
                        <input
                          type="text"
                          value={ch.objective ?? ''}
                          onChange={(e) => updateCharacter(ch.name, { objective: e.target.value })}
                          placeholder="Character objective in this scene (optional)"
                          className="w-full sm:w-80 rounded border border-white/[0.08] bg-[#0C0D10] px-2.5 py-1 text-xs text-[#E5E0D5] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {!isPlayer && mode === 'dialogue' && (
                      <div className="flex flex-wrap items-center gap-2.5 pl-8 sm:pl-0">
                        <select
                          aria-label={`Voice for ${ch.name}`}
                          value={ch.voiceURI ?? ''}
                          onChange={(e) => updateCharacter(ch.name, { voiceURI: e.target.value })}
                          className="max-w-[200px] rounded-lg border border-white/[0.1] bg-[#0C0D10] px-2.5 py-1.5 text-xs text-[#E5E0D5] focus:border-emerald-500 focus:outline-none"
                        >
                          <option value="">Default System Voice</option>
                          {voices.map((v) => (
                            <option key={v.voiceURI} value={v.voiceURI}>
                              {v.name} ({v.lang})
                            </option>
                          ))}
                        </select>

                        <label className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
                          <span>Rate</span>
                          <input
                            type="range"
                            min={0.75}
                            max={1.35}
                            step={0.05}
                            value={ch.rate}
                            onChange={(e) =>
                              updateCharacter(ch.name, { rate: Number(e.target.value) })
                            }
                            className="w-16 accent-emerald-500"
                          />
                          <span className="font-mono tabular-nums w-8 text-[#E5E0D5]">
                            {ch.rate.toFixed(2)}x
                          </span>
                        </label>

                        <button
                          type="button"
                          onClick={() => handleTestVoice(ch)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0C0D10] px-2.5 py-1.5 text-xs font-medium text-[#E5E0D5] hover:bg-white/[0.06] cursor-pointer"
                        >
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{testingVoiceFor === ch.name ? 'Speaking...' : 'Preview'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Line & Beat Editor */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#F3EFE6]">
                  Parsed Script &amp; Dramatic Beats
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Verify verbatim dialogue and adjust beat titles, objectives, or memory associations before beginning.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSplitExistingToShortThoughts}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Split into Short Thoughts</span>
                </button>
                <button
                  type="button"
                  onClick={addNewLine}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#14161B] px-3 py-1.5 text-xs font-medium text-[#E5E0D5] hover:bg-[#1E222B] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Line</span>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {lines.map((line, idx) => {
                const isPlayer =
                  line.type === 'dialogue' && playerCharacters.includes(line.character);
                return (
                  <div
                    key={line.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      line.type === 'stage_direction'
                        ? 'border-white/[0.06] bg-[#111318]'
                        : isPlayer
                          ? 'border-emerald-500/30 bg-[#151A19]'
                          : 'border-white/[0.08] bg-[#14161B]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#6B7280] tabular-nums w-6">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <select
                          aria-label="Line type"
                          value={line.type}
                          onChange={(e) =>
                            updateLine(line.id, {
                              type: e.target.value as 'dialogue' | 'stage_direction',
                              character:
                                e.target.value === 'stage_direction'
                                  ? 'STAGE'
                                  : playerCharacters[0] ?? characters[0]?.name ?? 'SPEAKER',
                            })
                          }
                          className="rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-xs text-[#E5E0D5]"
                        >
                          <option value="dialogue">Dialogue</option>
                          <option value="stage_direction">Stage Direction</option>
                        </select>

                        {line.type === 'dialogue' && (
                          <input
                            type="text"
                            aria-label="Speaker name"
                            value={line.character}
                            onChange={(e) => updateLine(line.id, { character: e.target.value })}
                            className="w-32 rounded border border-white/[0.1] bg-[#0C0D10] px-2 py-1 text-xs font-semibold uppercase text-[#F3EFE6]"
                          />
                        )}

                        <input
                          type="text"
                          aria-label="Beat title"
                          value={line.beatTitle}
                          onChange={(e) => updateLine(line.id, { beatTitle: e.target.value })}
                          placeholder="Beat title"
                          className="w-40 sm:w-48 rounded border border-white/[0.08] bg-[#0C0D10] px-2 py-1 text-xs text-[#C8C3B8]"
                        />

                        {isPlayer && (
                          <span className="text-xs font-medium text-emerald-400">Your Line</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="Move line up"
                          disabled={idx === 0}
                          onClick={() => moveLine(idx, -1)}
                          className="rounded p-1 text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3EFE6] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move line down"
                          disabled={idx === lines.length - 1}
                          onClick={() => moveLine(idx, 1)}
                          className="rounded p-1 text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F3EFE6] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete line"
                          onClick={() => deleteLine(line.id)}
                          className="rounded p-1 text-[#9CA3AF] hover:bg-white/[0.06] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={line.text}
                      onChange={(e) => updateLine(line.id, { text: e.target.value })}
                      placeholder="Exact script line..."
                      className={`w-full rounded-lg border border-white/[0.08] bg-[#0C0D10] px-3 py-2 text-sm leading-relaxed focus:border-emerald-500 focus:outline-none ${
                        line.type === 'stage_direction'
                          ? 'italic text-[#9CA3AF]'
                          : 'text-[#F3EFE6]'
                      }`}
                    />

                    {line.type === 'dialogue' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={line.objective ?? ''}
                          onChange={(e) => updateLine(line.id, { objective: e.target.value })}
                          placeholder="Playable objective / acting intent (optional)"
                          className="rounded border border-white/[0.07] bg-[#0C0D10]/70 px-2.5 py-1.5 text-xs text-[#C8C3B8] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={line.memoryCue ?? ''}
                          onChange={(e) => updateLine(line.id, { memoryCue: e.target.value })}
                          placeholder="Contextual memory association (optional)"
                          className="rounded border border-white/[0.07] bg-[#0C0D10]/70 px-2.5 py-1.5 text-xs text-[#C8C3B8] placeholder:text-[#6B7280] focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Footer Save Bar */}
          <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] bg-[#0C0D10]/95 py-4 backdrop-blur-md">
            <div className="text-xs text-[#9CA3AF]">
              Playing as{' '}
              <span className="font-semibold text-[#F3EFE6]">
                {playerCharacters.join(', ') || 'Select a role'}
              </span>{' '}
              · {lines.filter((l) => l.type === 'dialogue' && playerCharacters.includes(l.character)).length}{' '}
              player lines
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-white/[0.12] px-4 py-2 text-sm font-medium text-[#C8C3B8] hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-[#08120E] hover:bg-emerald-400 transition-colors cursor-pointer"
              >
                Save Script &amp; Open Campaign
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
