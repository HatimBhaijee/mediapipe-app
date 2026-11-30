// Plays plucked-string notes, made in the browser with no sound files.

export class StringSound {
  readonly context = new AudioContext();
  // The same sound also goes here, so it can be recorded with the video.
  readonly forRecording: MediaStreamAudioDestinationNode;
  private output: GainNode;
  private sounds = new Map<number, { buffer: AudioBuffer; rate: number }>();

  constructor() {
    this.output = this.context.createGain();
    this.output.gain.value = 0.7;
    // Keeps many strings played at once from getting too loud and crackling.
    const limiter = this.context.createDynamicsCompressor();
    this.output.connect(limiter);
    limiter.connect(this.context.destination);
    this.forRecording = this.context.createMediaStreamDestination();
    limiter.connect(this.forRecording);
  }

  // strength is 0 to 1: how hard the string was plucked.
  pluck(frequency: number, strength: number) {
    const { buffer, rate } = this.sound(frequency);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const volume = this.context.createGain();
    volume.gain.value = 0.25 + 0.75 * strength;
    source.connect(volume).connect(this.output);
    source.start();
  }

  close() {
    this.context.close().catch(() => {});
  }

  // Karplus-Strong: a short burst of noise, sent round and round a delay line and
  // softened each time, sounds like a plucked string. Each note is made once and kept.
  private sound(frequency: number) {
    const key = Math.round(frequency * 100);
    const saved = this.sounds.get(key);
    if (saved) return saved;

    const sampleRate = this.context.sampleRate;
    const length = sampleRate * 3;
    const buffer = this.context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // The delay line can only be a whole number of samples long, so the note comes out
    // slightly off. Playing it a little faster or slower puts it exactly in tune.
    const period = Math.max(2, Math.round(sampleRate / frequency + 0.5));
    const rate = frequency / (sampleRate / (period - 0.5));

    // The noise burst, smoothed once for a warmer tone, with its average taken out.
    const line = new Float32Array(period).map(() => Math.random() * 2 - 1);
    for (let i = 1; i < period; i++) line[i] = (line[i] + line[i - 1]) / 2;
    const average = line.reduce((sum, v) => sum + v, 0) / period;
    for (let i = 0; i < period; i++) line[i] -= average;

    for (let i = 0; i < length; i++) {
      const j = i % period;
      data[i] = line[j];
      line[j] = (line[j] + line[(j + 1) % period]) * 0.5 * 0.996;
    }

    // Fade out the last quarter second so the end does not click.
    const fade = Math.floor(sampleRate / 4);
    for (let i = 0; i < fade; i++) data[length - fade + i] *= 1 - i / fade;

    const made = { buffer, rate };
    this.sounds.set(key, made);
    return made;
  }
}
