import { pipeline, env } from '@huggingface/transformers';

// Always cache downloaded ONNX model files permanently in browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{ text?: string } | Array<{ text?: string }>>;

const MODEL_ID = 'onnx-community/whisper-tiny.en';

let transcriberPromise: Promise<AsrPipeline> | null = null;

function cleanWhisperTranscript(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ') // strip [BLANK_AUDIO], [MUSIC], etc.
    .replace(/\([^)]*\)/g, ' ') // strip (sighs), (background noise), etc.
    .replace(/\s+/g, ' ')
    .trim();
}

async function getTranscriber(): Promise<AsrPipeline> {
  if (!transcriberPromise) {
    self.postMessage({ type: 'status', status: 'loading', progress: 0 });
    transcriberPromise = (pipeline(
      'automatic-speech-recognition',
      MODEL_ID,
      {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info: Record<string, unknown>) => {
          const status = typeof info.status === 'string' ? info.status : 'loading';
          const progress = typeof info.progress === 'number' ? Math.round(info.progress) : undefined;
          const file = typeof info.file === 'string' ? info.file : undefined;
          self.postMessage({
            type: 'progress',
            status,
            progress,
            file,
          });
        },
      }
    ) as unknown as Promise<AsrPipeline>)
      .then((pipe) => {
        self.postMessage({ type: 'status', status: 'ready', progress: 100 });
        return pipe;
      })
      .catch((err: unknown) => {
        transcriberPromise = null;
        const message = err instanceof Error ? err.message : String(err);
        self.postMessage({ type: 'status', status: 'error', message });
        throw err;
      });
  }
  return transcriberPromise;
}

self.addEventListener('message', async (event: MessageEvent) => {
  const data = event.data as
    | { type: 'load' }
    | { type: 'transcribe'; id: number; audio: Float32Array };

  if (data.type === 'load') {
    try {
      await getTranscriber();
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: -1,
        message:
          err instanceof Error
            ? err.message
            : 'Could not load the on-device Whisper model.',
      });
    }
    return;
  }

  if (data.type === 'transcribe') {
    try {
      const transcriber = await getTranscriber();
      const output = await transcriber(data.audio, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: false,
      });

      const rawText = Array.isArray(output)
        ? output.map((o) => o.text ?? '').join(' ')
        : output?.text ?? '';

      self.postMessage({
        type: 'result',
        id: data.id,
        text: cleanWhisperTranscript(rawText),
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: data.id,
        message:
          err instanceof Error
            ? err.message
            : 'On-device transcription failed.',
      });
    }
  }
});
