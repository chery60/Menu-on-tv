/** The ready chime, made in the browser so there is no sound file to load. Phones allow sound only after a tap. */

let context: AudioContext | null = null;

const NOTES = [784, 1046.5, 1318.5] as const;
const NOTE_GAP_S = 0.14;
const RING_GAP_S = 1.5;
const FADE_S = 1.1;

function strike(audio: AudioContext, frequency: number, at: number): void {
  // A bell: the note, and a quieter one above it that fades sooner.
  for (const [ratio, volume, fade] of [[1, 0.5, FADE_S], [2.76, 0.12, FADE_S / 3]] as const) {
    const tone = audio.createOscillator();
    const level = audio.createGain();
    tone.frequency.value = frequency * ratio;
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + fade);
    tone.connect(level).connect(audio.destination);
    tone.start(at);
    tone.stop(at + fade);
  }
}

/** Rings `times` times. Does nothing until `allowSound` has run in a tap. */
export function ring(times: number): void {
  if (!context) return;
  const audio = context;
  void audio
    .resume()
    .then(() => {
      for (let time = 0; time < times; time += 1) {
        NOTES.forEach((note, index) => strike(audio, note, audio.currentTime + 0.05 + time * RING_GAP_S + index * NOTE_GAP_S));
      }
    })
    .catch(() => undefined);
}

/** Call from a tap: plays the chime once, so the guest knows what to listen for. False when the browser has no sound. */
export function allowSound(): boolean {
  try {
    context ??= new AudioContext();
  } catch {
    return false;
  }
  ring(1);
  return true;
}
