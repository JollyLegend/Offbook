import {
  ISpeechRecognitionProvider,
  MicPermissionState,
  RecognitionCallbacks,
} from './speechRecognition';

export type WhisperModelState = 'idle' | 'loading' | 'ready' | 'error';

export interface WhisperModelProgress {
  state: WhisperModelState;
  progress: number; // 0..100
  detail: string;
}

const TARGET_SAMPLE_RATE = 16000;

/**
 * Downsamples arbitrary AudioContext PCM (usually 44.1kHz or 48kHz) cleanly to 16kHz mono Float32Array for Whisper.
 */
function downsampleTo16k(chunks: Float32Array[], sourceRate: number): Float32Array {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;
  if (totalLength === 0) return new Float32Array(0);

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  if (sourceRate === TARGET_SAMPLE_RATE) {
    return merged;
  }

  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.round(merged.length / ratio));
  const result = new Float32Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += merged[j];
      count++;
    }
    result[i] = count > 0 ? sum / count : merged[Math.min(start, merged.length - 1)];
  }
  return result;
}

/**
 * 100% Local On-Device Whisper Speech Recognition Provider.
 * Works completely in the browser (Brave, Firefox, Chrome, Edge, Safari, GitHub Pages)
 * without relying on Google's cloud Web Speech servers.
 */
export class LocalWhisperRecognitionProvider implements ISpeechRecognitionProvider {
  readonly providerName = 'Local Whisper (On-Device)';

  private worker: Worker | null = null;
  private modelProgress: WhisperModelProgress = {
    state: 'idle',
    progress: 0,
    detail: 'On-device Whisper model not yet loaded (~40 MB cached once).',
  };
  private progressListeners = new Set<(p: WhisperModelProgress) => void>();

  private active = false;
  private aborted = false;
  private callbacks: RecognitionCallbacks | null = null;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private pcmChunks: Float32Array[] = [];
  private sampleRate = 48000;
  private jobCounter = 0;
  private activeJobId: number | null = null;

  // Voice Activity Detection (VAD) for hands-free auto-submit
  private speechDetected = false;
  private speechFrames = 0;
  private lastSpeechTimestamp = 0;
  private vadSilenceMs = 0; // 0 = manual stop only; >0 = hands-free silence submit

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof Worker !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    );
  }

  getModelProgress(): WhisperModelProgress {
    return this.modelProgress;
  }

  subscribeModelProgress(listener: (p: WhisperModelProgress) => void): () => void {
    this.progressListeners.add(listener);
    listener(this.modelProgress);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitProgress(next: WhisperModelProgress) {
    this.modelProgress = next;
    for (const l of this.progressListeners) {
      l(next);
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(new URL('./whisperWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.addEventListener('message', (event: MessageEvent) => {
      const msg = event.data as {
        type: string;
        id?: number;
        text?: string;
        status?: string;
        progress?: number;
        file?: string;
        message?: string;
      };

      if (msg.type === 'progress') {
        const pct = typeof msg.progress === 'number' ? msg.progress : this.modelProgress.progress;
        const label =
          msg.status === 'done'
            ? 'Finalising on-device model...'
            : msg.file
              ? `Downloading ${msg.file.split('/').pop()} (${pct}%)`
              : `Loading on-device Whisper (${pct}%)`;
        this.emitProgress({
          state: 'loading',
          progress: Math.max(this.modelProgress.progress, Math.min(99, pct)),
          detail: label,
        });
      } else if (msg.type === 'status') {
        if (msg.status === 'ready') {
          this.emitProgress({
            state: 'ready',
            progress: 100,
            detail: 'On-device Whisper ready (cached locally).',
          });
        } else if (msg.status === 'error') {
          this.emitProgress({
            state: 'error',
            progress: 0,
            detail: msg.message || 'Could not initialise local Whisper.',
          });
        } else if (msg.status === 'loading') {
          this.emitProgress({
            state: 'loading',
            progress: 5,
            detail: 'Downloading on-device Whisper (~40 MB, cached permanently)...',
          });
        }
      } else if (msg.type === 'result') {
        if (msg.id !== this.activeJobId) return;
        this.activeJobId = null;
        const cb = this.callbacks;
        if (!cb) return;
        cb.onStatusChange('idle');
        cb.onFinalResult(msg.text ?? '');
      } else if (msg.type === 'error') {
        if (msg.id !== undefined && msg.id !== -1 && msg.id !== this.activeJobId) return;
        this.activeJobId = null;
        const cb = this.callbacks;
        if (cb) {
          cb.onStatusChange('error');
          cb.onError(
            'whisper-error',
            msg.message ||
              'Local Whisper failed to transcribe. Try speaking again or switch to Typed Recall.'
          );
        }
      }
    });

    worker.addEventListener('error', (err) => {
      this.emitProgress({
        state: 'error',
        progress: 0,
        detail: err.message || 'Whisper worker failed to start.',
      });
    });

    this.worker = worker;
    return worker;
  }

  preload(): void {
    if (!this.isSupported()) return;
    if (this.modelProgress.state === 'ready' || this.modelProgress.state === 'loading') return;
    const worker = this.ensureWorker();
    this.emitProgress({
      state: 'loading',
      progress: 4,
      detail: 'Preparing on-device Whisper (~40 MB, cached after first load)...',
    });
    worker.postMessage({ type: 'load' });
  }

  async checkPermission(): Promise<MicPermissionState> {
    if (!this.isSupported()) return 'unsupported';
    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
          return res.state;
        }
      }
    } catch {
      // Ignore Safari/Firefox permissions query errors
    }
    return 'prompt';
  }

  async requestPermission(): Promise<MicPermissionState> {
    if (!this.isSupported()) return 'unsupported';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      return 'granted';
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      return name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'denied'
        : 'prompt';
    }
  }

  private teardownAudio() {
    if (this.processor) {
      try {
        this.processor.disconnect();
        this.processor.onaudioprocess = null;
      } catch {
        // ignore
      }
      this.processor = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  async start(
    callbacks: RecognitionCallbacks,
    options?: { lang?: string; handsFreeSilenceMs?: number }
  ): Promise<void> {
    if (!this.isSupported()) {
      callbacks.onStatusChange('unsupported');
      callbacks.onError(
        'unsupported',
        'Microphone recording is unavailable in this browser. Switch to Typed Recall mode below.'
      );
      return;
    }

    this.abort();
    this.callbacks = callbacks;
    this.aborted = false;
    this.active = true;
    this.pcmChunks = [];
    this.speechDetected = false;
    this.speechFrames = 0;
    this.lastSpeechTimestamp = Date.now();
    this.vadSilenceMs = options?.handsFreeSilenceMs ?? 0;

    // Kick off worker model loading immediately in parallel while recording starts
    this.preload();
    callbacks.onStatusChange('requesting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      if (!this.active || this.aborted) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.stream = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      this.audioCtx = ctx;
      this.sampleRate = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(stream);
      this.source = source;

      // Capture raw mono PCM frames reliably across all browsers
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      this.processor = processor;

      processor.onaudioprocess = (e) => {
        if (!this.active) return;
        const input = e.inputBuffer.getChannelData(0);
        this.pcmChunks.push(new Float32Array(input));

        // Compute RMS energy for live meter + Voice Activity Detection
        let sum = 0;
        for (let i = 0; i < input.length; i++) {
          sum += input[i] * input[i];
        }
        const rms = Math.sqrt(sum / input.length);
        const level = Math.min(1, rms * 5.2);
        callbacks.onAudioLevel?.(level);

        const now = Date.now();
        if (rms > 0.018) {
          this.speechFrames++;
          this.lastSpeechTimestamp = now;
          if (!this.speechDetected && this.speechFrames >= 2) {
            this.speechDetected = true;
            callbacks.onTranscriptUpdate('', 'Hearing voice locally...');
          }
        } else if (
          this.vadSilenceMs > 0 &&
          this.speechDetected &&
          now - this.lastSpeechTimestamp >= this.vadSilenceMs
        ) {
          // Natural end of line detected in Hands-Free mode
          this.stop();
        }
      };

      // Connect through a silent gain node so audio is never echoed back to speakers
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);

      callbacks.onStatusChange('listening');
    } catch (err) {
      this.active = false;
      this.teardownAudio();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        callbacks.onStatusChange('error');
        callbacks.onError(
          'not-allowed',
          'Microphone permission was denied. Allow microphone access in your browser settings or use Typed Recall mode.'
        );
      } else {
        callbacks.onStatusChange('error');
        callbacks.onError(
          'audio-capture',
          'Could not access microphone. Check that a mic is connected and no other app is locking it.'
        );
      }
    }
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.teardownAudio();
    this.callbacks?.onAudioLevel?.(0);

    const audio16k = downsampleTo16k(this.pcmChunks, this.sampleRate);
    this.pcmChunks = [];

    if (audio16k.length < TARGET_SAMPLE_RATE * 0.25) {
      // Too short (< 0.25s)
      this.callbacks?.onStatusChange('idle');
      this.callbacks?.onFinalResult('');
      return;
    }

    this.callbacks?.onStatusChange('processing');
    this.callbacks?.onTranscriptUpdate(
      '',
      this.modelProgress.state === 'ready'
        ? 'Transcribing locally on-device...'
        : 'Finishing Whisper model download, then transcribing...'
    );

    const worker = this.ensureWorker();
    const jobId = ++this.jobCounter;
    this.activeJobId = jobId;
    worker.postMessage({ type: 'transcribe', id: jobId, audio: audio16k }, [audio16k.buffer]);
  }

  abort(): void {
    this.aborted = true;
    this.active = false;
    this.activeJobId = null;
    this.pcmChunks = [];
    this.teardownAudio();
    this.callbacks?.onAudioLevel?.(0);
  }
}

export const localWhisperRecognition = new LocalWhisperRecognitionProvider();
