export type MicPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';

export type RecognitionStatus =
  | 'idle'
  | 'requesting'
  | 'listening'
  | 'processing'
  | 'error'
  | 'unsupported';

export interface RecognitionCallbacks {
  onStatusChange: (status: RecognitionStatus) => void;
  onTranscriptUpdate: (finalText: string, interimText: string) => void;
  onFinalResult: (transcript: string) => void;
  onError: (code: string, message: string) => void;
  onAudioLevel?: (level: number) => void; // 0..1 live mic energy
}

/**
 * Replaceable speech recognition provider interface.
 * Allows swapping WebSpeechRecognitionProvider for a local Whisper WASM/server provider later
 * without touching the learning engine or rehearsal UI.
 */
export interface ISpeechRecognitionProvider {
  readonly providerName: string;
  isSupported(): boolean;
  checkPermission(): Promise<MicPermissionState>;
  requestPermission(): Promise<MicPermissionState>;
  start(
    callbacks: RecognitionCallbacks,
    options?: { lang?: string; handsFreeSilenceMs?: number }
  ): Promise<void>;
  stop(): void;
  abort(): void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

function getBrowserSpeechRecognition(): SpeechRecognitionConstructorLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructorLike;
    webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class WebSpeechRecognitionProvider implements ISpeechRecognitionProvider {
  readonly providerName = 'Web Speech API';
  private recognition: SpeechRecognitionInstanceLike | null = null;
  private active = false;
  private aborted = false;
  private finalTranscript = '';
  private latestInterim = '';
  private callbacks: RecognitionCallbacks | null = null;

  // Optional live volume meter using Web Audio AnalyserNode
  private audioStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private rafId: number | null = null;

  isSupported(): boolean {
    return getBrowserSpeechRecognition() !== null;
  }

  async checkPermission(): Promise<MicPermissionState> {
    if (!this.isSupported()) return 'unsupported';
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
          return res.state;
        }
      }
    } catch {
      // Some browsers (Safari/Firefox) throw on permissions.query('microphone')
    }
    return 'prompt';
  }

  async requestPermission(): Promise<MicPermissionState> {
    if (!this.isSupported()) return 'unsupported';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return 'prompt';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      return 'granted';
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return 'denied';
      }
      return 'prompt';
    }
  }

  private async startAudioMeter(onLevel?: (level: number) => void) {
    if (!onLevel || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!this.active) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.audioStream = stream;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      this.audioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!this.active) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        onLevel(Math.min(1, rms * 4.5));
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch {
      // Audio meter is strictly visual enhancement; SpeechRecognition can still operate
    }
  }

  private stopAudioMeter() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioStream) {
      this.audioStream.getTracks().forEach((t) => t.stop());
      this.audioStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  async start(callbacks: RecognitionCallbacks, options?: { lang?: string }): Promise<void> {
    const Ctor = getBrowserSpeechRecognition();
    if (!Ctor) {
      callbacks.onStatusChange('unsupported');
      callbacks.onError(
        'unsupported',
        'Browser speech recognition (SpeechRecognition / webkitSpeechRecognition) is not supported in this browser. Use Chrome, Edge, or Safari, or switch to Typed Recall mode below.'
      );
      return;
    }

    this.abort();
    this.callbacks = callbacks;
    this.finalTranscript = '';
    this.latestInterim = '';
    this.aborted = false;
    this.active = true;

    callbacks.onStatusChange('requesting');

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = options?.lang ?? 'en-US';
    recognition.maxAlternatives = 1;
    this.recognition = recognition;

    recognition.onstart = () => {
      if (!this.active) return;
      callbacks.onStatusChange('listening');
      void this.startAudioMeter(callbacks.onAudioLevel);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (!this.active) return;
      let interim = '';
      let finalChunk = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += `${text} `;
        } else {
          interim += text;
        }
      }

      if (finalChunk) {
        this.finalTranscript = `${this.finalTranscript} ${finalChunk}`.replace(/\s+/g, ' ').trim();
      }
      this.latestInterim = interim.trim();
      callbacks.onTranscriptUpdate(this.finalTranscript, this.latestInterim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (this.aborted) return;
      this.stopAudioMeter();
      this.active = false;

      const code = event.error || 'unknown';
      const messages: Record<string, string> = {
        'not-allowed':
          'Microphone permission was denied. Enable microphone access in your browser site settings or use Typed Recall mode.',
        'service-not-allowed':
          'Speech recognition service was blocked by the browser. Check microphone permissions or use Typed Recall mode.',
        'audio-capture':
          'No active microphone was detected. Connect a microphone and try again.',
        'no-speech':
          'No speech was detected. Take a breath and try again when ready.',
        network:
          'Browser speech recognition requires an internet connection in this browser. Check your network or use Typed Recall mode.',
        aborted: 'Listening paused.',
      };

      if (code === 'aborted') {
        callbacks.onStatusChange('idle');
        return;
      }

      callbacks.onStatusChange('error');
      callbacks.onError(code, messages[code] ?? `Speech recognition error (${code}).`);
    };

    recognition.onend = () => {
      this.stopAudioMeter();
      callbacks.onAudioLevel?.(0);
      const wasActive = this.active;
      this.active = false;

      if (this.aborted) {
        callbacks.onStatusChange('idle');
        return;
      }

      const combined = `${this.finalTranscript} ${this.latestInterim}`.replace(/\s+/g, ' ').trim();
      if (wasActive) {
        callbacks.onStatusChange('idle');
        callbacks.onFinalResult(combined);
      }
    };

    try {
      recognition.start();
    } catch {
      this.active = false;
      this.stopAudioMeter();
      callbacks.onStatusChange('error');
      callbacks.onError(
        'start-failed',
        'Could not start microphone recognition. Make sure no other tab is blocking microphone capture.'
      );
    }
  }

  stop(): void {
    if (!this.recognition || !this.active) return;
    this.callbacks?.onStatusChange('processing');
    this.stopAudioMeter();
    try {
      this.recognition.stop();
    } catch {
      this.active = false;
      this.callbacks?.onStatusChange('idle');
    }
  }

  abort(): void {
    this.aborted = true;
    this.active = false;
    this.stopAudioMeter();
    if (this.recognition) {
      try {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore abort errors
      }
      this.recognition = null;
    }
  }
}

export const defaultSpeechRecognition: ISpeechRecognitionProvider =
  new WebSpeechRecognitionProvider();
