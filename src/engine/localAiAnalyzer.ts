import {
  ParsedScriptDraft,
  parseScriptLocally,
  ThoughtChunkSize,
} from './scriptParser';
import { ScriptMode } from '../types/offbook';

export interface LocalAiProgress {
  stage: 'idle' | 'downloading' | 'analyzing' | 'ready' | 'error';
  progress: number; // 0..100
  detail: string;
}

interface ChromeLanguageModelSession {
  prompt(input: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelApi {
  availability?: () => Promise<string>;
  create: (opts?: { systemPrompt?: string }) => Promise<ChromeLanguageModelSession>;
}

function getChromeBuiltInAi(): ChromeLanguageModelApi | null {
  if (typeof window === 'undefined') return null;
  const g = window as unknown as {
    LanguageModel?: ChromeLanguageModelApi;
    ai?: { languageModel?: ChromeLanguageModelApi };
  };
  return g.LanguageModel ?? g.ai?.languageModel ?? null;
}

function extractJson(raw: string): Record<string, unknown> | null {
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) return null;
  try {
    return JSON.parse(raw.slice(first, last + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

let sharedWorker: Worker | null = null;
let jobSeq = 0;

function ensureLocalAiWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('./localAiWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return sharedWorker;
}

/**
 * Analyses a script 100% locally in the browser (works on GitHub Pages with ZERO server or API key).
 * 1. First splits the script deterministically into verbatim chunks so original wording can NEVER be altered.
 * 2. Tries instant Chrome Built-In AI (Gemini Nano) if available in the browser.
 * 3. Otherwise runs on-device Qwen2.5-0.5B-Instruct (WebGPU/WASM via Web Worker, cached permanently after first load)
 *    to generate dramatic beat titles, character & line objectives, and contextual memory cues.
 */
export async function analyzeScriptWithLocalAI(params: {
  rawText: string;
  mode: ScriptMode;
  chunkSize: ThoughtChunkSize;
  sceneContext?: string;
  characterBackground?: string;
  onProgress?: (p: LocalAiProgress) => void;
}): Promise<ParsedScriptDraft & { engineLabel: string }> {
  const { rawText, mode, chunkSize, sceneContext = '', characterBackground = '', onProgress } = params;

  // Step 1: Deterministic verbatim split so dialogue text is 100% authoritative & untouched
  const baseDraft = parseScriptLocally(rawText, mode, chunkSize);
  const dialogueLines = baseDraft.lines
    .map((l, idx) => ({ idx, line: l }))
    .filter((entry) => entry.line.type === 'dialogue');

  if (dialogueLines.length === 0) {
    return { ...baseDraft, engineLabel: 'Local Parser' };
  }

  // Step 2: Check instant Chrome Built-In AI (Gemini Nano)
  const chromeAi = getChromeBuiltInAi();
  if (chromeAi) {
    try {
      const avail = chromeAi.availability ? await chromeAi.availability() : 'available';
      if (avail === 'available' || avail === 'readily') {
        onProgress?.({
          stage: 'analyzing',
          progress: 30,
          detail: 'Analysing beats & objectives with browser built-in Gemini Nano...',
        });
        const session = await chromeAi.create({
          systemPrompt:
            'You are an acting coach. Return ONLY valid JSON with characterObjectives (map of name to short objective) and annotations (array of {idx, beatTitle, objective, memoryCue, isImportantCue}). Never rewrite lines.',
        });

        const numbered = dialogueLines
          .slice(0, 40)
          .map((d) => `[${d.idx}] ${d.line.character}: "${d.line.text}"`)
          .join('\n');

        const rawOut = await session.prompt(
          `Scene context: ${sceneContext || 'None'}\nCharacter background: ${characterBackground || 'None'}\nLines:\n${numbered}\n\nReturn JSON only.`
        );
        session.destroy?.();

        const parsed = extractJson(rawOut);
        if (parsed) {
          const charObj = (parsed.characterObjectives ?? {}) as Record<string, string>;
          const annots = Array.isArray(parsed.annotations)
            ? (parsed.annotations as Array<Record<string, unknown>>)
            : [];

          const updatedChars = baseDraft.characters.map((c) => ({
            ...c,
            objective:
              typeof charObj[c.name] === 'string' && charObj[c.name].trim()
                ? charObj[c.name].trim()
                : c.objective,
          }));

          const updatedLines = baseDraft.lines.map((l, idx) => {
            const match = annots.find((a) => Number(a.idx) === idx);
            if (!match) return l;
            return {
              ...l,
              beatTitle:
                typeof match.beatTitle === 'string' && match.beatTitle.trim()
                  ? match.beatTitle.trim()
                  : l.beatTitle,
              objective:
                typeof match.objective === 'string' && match.objective.trim()
                  ? match.objective.trim()
                  : l.objective,
              memoryCue:
                typeof match.memoryCue === 'string' && match.memoryCue.trim()
                  ? match.memoryCue.trim()
                  : l.memoryCue,
              isImportantCue:
                typeof match.isImportantCue === 'boolean'
                  ? match.isImportantCue
                  : l.isImportantCue,
            };
          });

          onProgress?.({ stage: 'ready', progress: 100, detail: 'Analysis complete.' });
          return {
            characters: updatedChars,
            lines: updatedLines,
            engineLabel: 'Browser Built-In AI (Gemini Nano)',
          };
        }
      }
    } catch {
      // Fall through cleanly to universal Transformers.js Web Worker
    }
  }

  // Step 3: Universal On-Device Local LLM Worker (works in Brave, Chrome, Firefox, Safari, GitHub Pages)
  const worker = ensureLocalAiWorker();
  const id = ++jobSeq;

  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data as {
        type: string;
        id?: number;
        status?: string;
        progress?: number;
        file?: string;
        detail?: string;
        message?: string;
        characterObjectives?: Record<string, string>;
        lineAnnotations?: Array<{
          idx: number;
          beatTitle?: string;
          objective?: string;
          memoryCue?: string;
          isImportantCue?: boolean;
        }>;
      };

      if (msg.type === 'progress') {
        const pct = typeof msg.progress === 'number' ? msg.progress : 10;
        const name = msg.file ? msg.file.split('/').pop() : 'on-device AI model';
        onProgress?.({
          stage: 'downloading',
          progress: Math.min(99, pct),
          detail: `Downloading ${name} (~350 MB, cached permanently)... ${pct}%`,
        });
      } else if (msg.type === 'status') {
        if (msg.status === 'analyzing') {
          onProgress?.({
            stage: 'analyzing',
            progress: msg.progress ?? 50,
            detail: msg.detail ?? 'Analysing dramatic beats & objectives on-device...',
          });
        } else if (msg.status === 'loading') {
          onProgress?.({
            stage: 'downloading',
            progress: 5,
            detail: msg.detail ?? 'Preparing on-device AI...',
          });
        }
      } else if (msg.type === 'result' && msg.id === id) {
        worker.removeEventListener('message', onMessage);
        const charObjs = msg.characterObjectives ?? {};
        const annots = msg.lineAnnotations ?? [];

        const updatedChars = baseDraft.characters.map((c) => ({
          ...c,
          objective: charObjs[c.name.toUpperCase()] ?? c.objective,
        }));

        const updatedLines = baseDraft.lines.map((l, idx) => {
          const match = annots.find((a) => a.idx === idx);
          if (!match) return l;
          return {
            ...l,
            beatTitle: match.beatTitle ?? l.beatTitle,
            objective: match.objective ?? l.objective,
            memoryCue: match.memoryCue ?? l.memoryCue,
            isImportantCue:
              match.isImportantCue !== undefined ? match.isImportantCue : l.isImportantCue,
          };
        });

        onProgress?.({ stage: 'ready', progress: 100, detail: 'On-device AI analysis complete.' });
        resolve({
          characters: updatedChars,
          lines: updatedLines,
          engineLabel: 'On-Device Local AI (Qwen2.5-0.5B)',
        });
      } else if (msg.type === 'error' && (msg.id === id || msg.id === -1)) {
        worker.removeEventListener('message', onMessage);
        reject(new Error(msg.message || 'On-device AI failed.'));
      }
    };

    worker.addEventListener('message', onMessage);
    worker.postMessage({
      type: 'annotate',
      id,
      payload: {
        sceneContext,
        characterBackground,
        characters: baseDraft.characters.map((c) => c.name),
        lines: dialogueLines.map((d) => ({
          idx: d.idx,
          character: d.line.character,
          text: d.line.text,
        })),
      },
    });
  });
}
