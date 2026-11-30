// Notes, their pitch, and the colour each one is drawn in.

export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export type Note = (typeof NOTES)[number];

// The frequency in Hz of a note in an octave. A in octave 4 is 440 Hz.
export function frequency(note: Note, octave: number) {
  const semitonesFromA4 = NOTES.indexOf(note) - 9 + (octave - 4) * 12;
  return 440 * 2 ** (semitonesFromA4 / 12);
}

// Longer strings play lower. The length, as a share of the screen width, picks the octave.
export function octaveFor(length: number, screenWidth: number) {
  const share = length / screenWidth;
  if (share > 0.7) return 2;
  if (share > 0.45) return 3;
  if (share > 0.25) return 4;
  return 5;
}

// A soft colour for each note, so strings of different notes can be told apart.
export function noteColour(note: Note) {
  return `hsl(${NOTES.indexOf(note) * 30}, 30%, 78%)`;
}
