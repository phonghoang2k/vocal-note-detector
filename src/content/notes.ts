const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export interface NoteResult {
  name: string;
  cents: number;
}

export function hzToNote(hz: number): NoteResult {
  const midi = 12 * Math.log2(hz / 440) + 69;
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const octave = Math.floor(rounded / 12) - 1;
  const name = NAMES[((rounded % 12) + 12) % 12] + octave;
  return { name, cents };
}
