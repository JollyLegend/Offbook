/**
 * Subtle, warm acoustic sound effects generated via Web Audio API.
 * Designed for a calm, cinema-grade rehearsal room — never loud or childish.
 */

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  freq: number,
  duration: number,
  delay = 0,
  volume = 0.06,
  type: OscillatorType = 'sine'
) {
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const soundEffects = {
  playSuccess(enabled: boolean) {
    if (!enabled) return;
    playTone(523.25, 0.16, 0, 0.055, 'sine'); // C5
    playTone(659.25, 0.22, 0.07, 0.055, 'sine'); // E5
  },

  playStageAdvance(enabled: boolean) {
    if (!enabled) return;
    playTone(523.25, 0.18, 0, 0.05, 'triangle'); // C5
    playTone(659.25, 0.18, 0.08, 0.05, 'triangle'); // E5
    playTone(783.99, 0.34, 0.16, 0.06, 'sine'); // G5
  },

  playCheckpoint(enabled: boolean) {
    if (!enabled) return;
    playTone(440, 0.18, 0, 0.05, 'sine'); // A4
    playTone(554.37, 0.18, 0.09, 0.05, 'sine'); // C#5
    playTone(659.25, 0.22, 0.18, 0.055, 'sine'); // E5
    playTone(880, 0.45, 0.28, 0.06, 'sine'); // A5
  },

  playRetry(enabled: boolean) {
    if (!enabled) return;
    playTone(260, 0.14, 0, 0.04, 'sine');
    playTone(220, 0.18, 0.08, 0.035, 'sine');
  },

  playMicStart(enabled: boolean) {
    if (!enabled) return;
    playTone(620, 0.06, 0, 0.025, 'sine');
  },
};
