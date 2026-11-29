export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
}

export interface SpeakOptions {
  voiceURI?: string;
  rate?: number;
  pitch?: number;
  volume?: number;
}

/**
 * Replaceable speech synthesis provider interface.
 * Designed so a local neural TTS engine (such as Kokoro ONNX/WebGPU) can be dropped in later
 * without changing the rehearsal loop or character casting UI.
 */
export interface ISpeechSynthesisProvider {
  readonly providerName: string;
  isSupported(): boolean;
  getVoices(): VoiceOption[];
  onVoicesChanged(listener: (voices: VoiceOption[]) => void): () => void;
  isSpeaking(): boolean;
  speak(text: string, options?: SpeakOptions): Promise<void>;
  cancel(): void;
}

export class WebSpeechSynthesisProvider implements ISpeechSynthesisProvider {
  readonly providerName = 'Browser Speech Synthesis';
  private speaking = false;
  private currentResolve: (() => void) | null = null;

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  getVoices(): VoiceOption[] {
    if (!this.isSupported()) return [];
    const voices = window.speechSynthesis.getVoices();
    return voices
      .filter((v) => v.lang.toLowerCase().startsWith('en') || voices.length <= 12)
      .sort((a, b) => {
        // Prefer English natural/local voices first
        const aEn = a.lang.toLowerCase().startsWith('en') ? 0 : 1;
        const bEn = b.lang.toLowerCase().startsWith('en') ? 0 : 1;
        if (aEn !== bEn) return aEn - bEn;
        return a.name.localeCompare(b.name);
      })
      .map((v) => ({
        voiceURI: v.voiceURI,
        name: v.name,
        lang: v.lang,
        localService: v.localService,
      }));
  }

  onVoicesChanged(listener: (voices: VoiceOption[]) => void): () => void {
    if (!this.isSupported()) return () => {};
    const handler = () => listener(this.getVoices());
    window.speechSynthesis.addEventListener('voiceschanged', handler);
    // Fire immediately in case voices are already loaded
    handler();
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', handler);
    };
  }

  isSpeaking(): boolean {
    if (!this.isSupported()) return false;
    return this.speaking || window.speechSynthesis.speaking;
  }

  speak(text: string, options?: SpeakOptions): Promise<void> {
    if (!this.isSupported() || !text.trim()) {
      return Promise.resolve();
    }

    this.cancel();

    return new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      if (options?.voiceURI) {
        const found = voices.find((v) => v.voiceURI === options.voiceURI);
        if (found) utterance.voice = found;
      } else {
        const defaultEn = voices.find((v) => v.lang.toLowerCase().startsWith('en'));
        if (defaultEn) utterance.voice = defaultEn;
      }

      utterance.rate = Math.min(1.6, Math.max(0.65, options?.rate ?? 1));
      utterance.pitch = Math.min(1.4, Math.max(0.65, options?.pitch ?? 1));
      utterance.volume = options?.volume ?? 1;

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        this.speaking = false;
        this.currentResolve = null;
        clearTimeout(safetyTimer);
        resolve();
      };

      // Chrome occasionally stalls onend for long utterances; add generous safety timeout
      const estimatedMs = Math.max(4500, (text.split(/\s+/).length / Math.max(0.7, utterance.rate)) * 750 + 3000);
      const safetyTimer = window.setTimeout(finish, estimatedMs);

      this.currentResolve = finish;
      this.speaking = true;

      utterance.onend = finish;
      utterance.onerror = finish;

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finish();
      }
    });
  }

  cancel(): void {
    if (!this.isSupported()) return;
    this.speaking = false;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    if (this.currentResolve) {
      const r = this.currentResolve;
      this.currentResolve = null;
      r();
    }
  }
}

export const defaultSpeechSynthesis: ISpeechSynthesisProvider =
  new WebSpeechSynthesisProvider();
