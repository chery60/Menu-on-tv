/** The new-order chime: two rising notes, twice, made in the browser so there is no file to load or lose. */

const NOTES = [
  { at: 0, hz: 784 },
  { at: 0.16, hz: 1175 },
  { at: 0.55, hz: 784 },
  { at: 0.71, hz: 1175 },
] as const;
const NOTE_SECONDS = 0.45;

let context: AudioContext | null = null;

/** Browsers allow sound only after a tap. Call it from one; it answers whether sound is on. */
export async function unlockChime(): Promise<boolean> {
  if (typeof AudioContext === 'undefined') return false;
  context ??= new AudioContext();
  // Without a tap, resume() can wait forever, so it isn't awaited past a moment.
  await Promise.race([context.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 300))]);
  return context.state === 'running';
}

export const chimeReady = (): boolean => context?.state === 'running';

export function playChime(): void {
  if (!context || context.state !== 'running') return;
  for (const { at, hz } of NOTES) {
    const start = context.currentTime + at;
    const tone = context.createOscillator();
    const level = context.createGain();
    tone.type = 'triangle';
    tone.frequency.value = hz;
    level.gain.setValueAtTime(0.0001, start);
    level.gain.exponentialRampToValueAtTime(0.9, start + 0.015);
    level.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_SECONDS);
    tone.connect(level).connect(context.destination);
    tone.start(start);
    tone.stop(start + NOTE_SECONDS);
  }
}
