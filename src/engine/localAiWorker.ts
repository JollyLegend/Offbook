import { pipeline, env } from '@huggingface/transformers';

// Permanently cache the quantized on-device LLM in the browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

const LOCAL_LLM_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';

type TextGenPipeline = (
  messages: Array<{ role: string; content: string }>,
  options?: Record<string, unknown>
) => Promise<Array<{ generated_text: Array<{ role: string; content: string }> | string }>>;

let generatorPromise: Promise<TextGenPipeline> | null = null;

async function hasWebGPU(): Promise<boolean> {
  try {
    const nav = self.navigator as unknown as {
      gpu?: { requestAdapter: () => Promise<unknown> };
    };
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function getGenerator(): Promise<TextGenPipeline> {
  if (!generatorPromise) {
    generatorPromise = (async () => {
      const useGpu = await hasWebGPU();
      const emitProgress = (info: Record<string, unknown>) => {
        const progress =
          typeof info.progress === 'number' ? Math.round(info.progress) : undefined;
        const file = typeof info.file === 'string' ? info.file : undefined;
        const status = typeof info.status === 'string' ? info.status : 'loading';
        self.postMessage({ type: 'progress', status, progress, file });
      };

      try {
        self.postMessage({
          type: 'status',
          status: 'loading',
          detail: useGpu
            ? 'Loading on-device AI (WebGPU · cached once)...'
            : 'Loading on-device AI (WASM · cached once)...',
        });

        const pipe = (await pipeline('text-generation', LOCAL_LLM_ID, {
          device: useGpu ? 'webgpu' : 'wasm',
          dtype: useGpu ? 'q4f16' : 'q4',
          progress_callback: emitProgress,
        })) as unknown as TextGenPipeline;

        self.postMessage({ type: 'status', status: 'ready' });
        return pipe;
      } catch (firstErr) {
        if (!useGpu) throw firstErr;
        // Fallback smoothly to WASM if GPU driver lacks f16 or rejects WebGPU
        self.postMessage({
          type: 'status',
          status: 'loading',
          detail: 'Switching on-device AI to universal WASM runtime...',
        });
        const pipe = (await pipeline('text-generation', LOCAL_LLM_ID, {
          device: 'wasm',
          dtype: 'q4',
          progress_callback: emitProgress,
        })) as unknown as TextGenPipeline;

        self.postMessage({ type: 'status', status: 'ready' });
        return pipe;
      }
    })().catch((err: unknown) => {
      generatorPromise = null;
      throw err;
    });
  }
  return generatorPromise;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) return null;
  try {
    return JSON.parse(raw.slice(first, last + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

self.addEventListener('message', async (event: MessageEvent) => {
  const data = event.data as
    | { type: 'load' }
    | {
        type: 'annotate';
        id: number;
        payload: {
          sceneContext: string;
          characterBackground: string;
          characters: string[];
          lines: Array<{ idx: number; character: string; text: string }>;
        };
      };

  if (data.type === 'load') {
    try {
      await getGenerator();
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: -1,
        message: err instanceof Error ? err.message : 'Failed to load on-device AI.',
      });
    }
    return;
  }

  if (data.type === 'annotate') {
    try {
      const gen = await getGenerator();
      const { sceneContext, characterBackground, characters, lines } = data.payload;

      // Annotate in small focused batches so even a 0.5B on-device model stays fast & accurate
      const batchSize = 8;
      const lineAnnotations: Array<{
        idx: number;
        beatTitle?: string;
        objective?: string;
        memoryCue?: string;
        isImportantCue?: boolean;
      }> = [];
      const characterObjectives: Record<string, string> = {};

      // Step 1: Character objectives
      if (characters.length > 0) {
        self.postMessage({
          type: 'status',
          status: 'analyzing',
          progress: 15,
          detail: 'Analysing character objectives on-device...',
        });

        const preview = lines
          .slice(0, 14)
          .map((l) => `${l.character}: ${l.text}`)
          .join('\n');

        const charRes = await gen(
          [
            {
              role: 'system',
              content:
                'You are an acting coach. Return ONLY valid JSON mapping each character name to a short 5-10 word active objective (e.g. {"CLARA": "Convince Marcus to stay and hear the truth"}).',
            },
            {
              role: 'user',
              content: `Characters: ${characters.join(', ')}\n${sceneContext ? `Context: ${sceneContext}\n` : ''}${characterBackground ? `Background: ${characterBackground}\n` : ''}Script excerpt:\n${preview}\n\nReturn JSON object only.`,
            },
          ],
          { max_new_tokens: 160, do_sample: false }
        );

        const msgContent = Array.isArray(charRes[0]?.generated_text)
          ? charRes[0].generated_text[charRes[0].generated_text.length - 1]?.content ?? ''
          : String(charRes[0]?.generated_text ?? '');
        const parsedChars = extractJsonObject(msgContent);
        if (parsedChars) {
          for (const [k, v] of Object.entries(parsedChars)) {
            if (typeof v === 'string' && v.trim()) {
              characterObjectives[k.toUpperCase()] = v.trim();
            }
          }
        }
      }

      // Step 2: Annotate verbatim line chunks with beat title, objective, and memory cue
      const totalBatches = Math.max(1, Math.ceil(lines.length / batchSize));
      for (let b = 0; b < totalBatches; b++) {
        const batch = lines.slice(b * batchSize, (b + 1) * batchSize);
        const pct = 20 + Math.round(((b + 0.5) / totalBatches) * 75);
        self.postMessage({
          type: 'status',
          status: 'analyzing',
          progress: pct,
          detail: `Analysing dramatic beats & memory cues (${b + 1}/${totalBatches})...`,
        });

        const numbered = batch
          .map((l) => `[${l.idx}] ${l.character}: "${l.text}"`)
          .join('\n');

        const batchRes = await gen(
          [
            {
              role: 'system',
              content:
                'You are an acting coach. Return ONLY valid JSON: {"beatTitle":"Beat X: Short Name","items":[{"idx":0,"objective":"short acting intent","memoryCue":"short cue trigger","isImportantCue":false}]}. Keep each field under 10 words.',
            },
            {
              role: 'user',
              content: `Beat number ${b + 1}.\nLines:\n${numbered}\n\nReturn JSON only.`,
            },
          ],
          { max_new_tokens: 340, do_sample: false }
        );

        const content = Array.isArray(batchRes[0]?.generated_text)
          ? batchRes[0].generated_text[batchRes[0].generated_text.length - 1]?.content ?? ''
          : String(batchRes[0]?.generated_text ?? '');

        const parsed = extractJsonObject(content);
        const beatTitle =
          typeof parsed?.beatTitle === 'string' && parsed.beatTitle.trim()
            ? parsed.beatTitle.trim()
            : `Beat ${b + 1}`;
        const items = Array.isArray(parsed?.items) ? parsed.items : [];

        for (const line of batch) {
          const match = items.find(
            (it: Record<string, unknown>) => Number(it?.idx) === line.idx
          ) as Record<string, unknown> | undefined;
          lineAnnotations.push({
            idx: line.idx,
            beatTitle,
            objective:
              typeof match?.objective === 'string' && match.objective.trim()
                ? match.objective.trim()
                : undefined,
            memoryCue:
              typeof match?.memoryCue === 'string' && match.memoryCue.trim()
                ? match.memoryCue.trim()
                : undefined,
            isImportantCue: Boolean(match?.isImportantCue),
          });
        }
      }

      self.postMessage({
        type: 'result',
        id: data.id,
        characterObjectives,
        lineAnnotations,
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message:
          err instanceof Error
            ? err.message
            : 'On-device AI analysis encountered an error.',
      });
    }
  }
});
