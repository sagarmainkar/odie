// Talk's voice: each sentence goes to Odie's /api/tts as soon as it is known (two requests at a time), with the tone
// and pace in force at it, and the answers play back to back on one AudioContext, so one sentence runs into the next.
// `stop` cuts it all at once (the Interrupt button): nothing asked for before it is heard after it.
import type { TalkLine } from "./sentences";

type Fetcher = (line: TalkLine, signal: AbortSignal) => Promise<ArrayBuffer>;

/** Odie's own read-aloud route: the sentence with its tone and pace (the server adds the Settings speed on top). */
export async function fetchSpeech(line: TalkLine, signal: AbortSignal): Promise<ArrayBuffer> {
  const body: { text: string; tone?: string; pace?: string } = { text: line.text };
  if (line.tone) body.tone = line.tone;
  if (line.pace) body.pace = line.pace;
  const reply = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!reply.ok) throw new Error(`speech ${reply.status}`);
  return reply.arrayBuffer();
}

const IN_FLIGHT = 2;

/** How loud a slice of sound is, 0 to 1, from an analyser's time-domain bytes (128 is silence): the root mean square
 *  of the wave, scaled so ordinary speech reaches about 1.
 *    all 128 (silence) -> 0;  a wave swinging ±32 around 128 -> 1 (about 0.25 of full scale, loud speech)
 *    a wave swinging ±8 -> 0.25 */
export function loudness(samples: Uint8Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) {
    const wave = (sample - 128) / 128;
    sum += wave * wave;
  }
  const rms = Math.sqrt(sum / samples.length);
  return Math.min(1, rms * 4);
}

export class TalkSpeaker {
  private readonly context: AudioContext;
  private readonly fetcher: Fetcher;
  private waiting: TalkLine[] = [];
  private fetching: { text: string; sound: Promise<ArrayBuffer | null>; abort: AbortController }[] = [];
  private playing: AudioBufferSourceNode[] = [];
  private nextStart = 0;
  private generation = 0;
  private draining = false;
  private quietHandlers: (() => void)[] = [];
  /** Told each sentence as it starts to be heard: the screen shows the words being said. */
  onSentence: (text: string) => void = () => {};
  /** Told true when the first sentence starts playing, false when the last has been heard (or the voice was cut). */
  onSpeaking: (speaking: boolean) => void = () => {};
  speaking = false;
  // The meter listens beside the voice, never in its way: each sentence goes straight to the speakers, as it always
  // has, and a second wire feeds the meter so the face and the glow can follow how loud the voice is. (The voice first
  // went THROUGH the meter, and Talk came out very quiet on the iPhone.) The meter ends in a silent gain so the
  // browser keeps it running; that branch adds no sound.
  private readonly meter: AnalyserNode;
  private readonly meterBytes: Uint8Array<ArrayBuffer>;

  constructor(context: AudioContext, fetcher: Fetcher = fetchSpeech) {
    this.context = context;
    this.fetcher = fetcher;
    this.meter = context.createAnalyser();
    this.meter.fftSize = 512;
    const silent = context.createGain();
    silent.gain.value = 0;
    this.meter.connect(silent);
    silent.connect(context.destination);
    this.meterBytes = new Uint8Array(this.meter.fftSize);
  }

  /** How loud the voice is right now, 0 to 1 (0 while nothing plays). */
  level(): number {
    if (this.playing.length === 0) return 0;
    this.meter.getByteTimeDomainData(this.meterBytes);
    return loudness(this.meterBytes);
  }

  /** Adds a sentence: its request starts when a slot is free, and it plays in its turn. */
  say(line: TalkLine): void {
    this.waiting.push(line);
    this.startFetches();
    void this.drain();
  }

  /** Whether everything asked for has been heard: nothing waiting, fetching or playing. */
  get quiet(): boolean {
    return this.waiting.length === 0 && this.fetching.length === 0 && this.playing.length === 0;
  }

  /** Resolves once the voice falls quiet (at once when it already is). */
  whenQuiet(): Promise<void> {
    if (this.quiet) return Promise.resolve();
    return new Promise((resolve) => this.quietHandlers.push(resolve));
  }

  /** Cuts the voice now: the queue dropped, requests cancelled, sounds stopped. */
  stop(): void {
    this.generation += 1;
    this.waiting = [];
    for (const item of this.fetching) item.abort.abort();
    this.fetching = [];
    for (const source of this.playing) {
      try { source.stop(); } catch { /* already ended */ }
    }
    this.playing = [];
    this.nextStart = 0;
    this.draining = false;
    this.settle();
  }

  private startFetches(): void {
    while (this.fetching.length < IN_FLIGHT && this.waiting.length > 0) {
      const next = this.waiting.shift();
      if (!next) return;
      const abort = new AbortController();
      const sound = this.fetcher(next, abort.signal).catch(() => null);  // a failed sentence is skipped
      this.fetching.push({ text: next.text, sound, abort });
    }
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    const mine = this.generation;
    while (this.fetching.length > 0 && mine === this.generation) {
      const head = this.fetching[0];
      const bytes = await head.sound;
      if (mine !== this.generation) return;
      this.fetching.shift();
      this.startFetches();
      if (bytes) await this.play(bytes, head.text, mine);
    }
    if (mine === this.generation) this.draining = false;
    this.settle();
  }

  private async play(bytes: ArrayBuffer, text: string, mine: number): Promise<void> {
    let buffer: AudioBuffer;
    try { buffer = await this.context.decodeAudioData(bytes); } catch { return; }
    if (mine !== this.generation) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.connect(this.meter);
    const start = Math.max(this.context.currentTime + 0.02, this.nextStart);
    this.nextStart = start + buffer.duration;
    this.playing.push(source);
    source.onended = () => {
      this.playing = this.playing.filter((s) => s !== source);
      this.settle();
    };
    source.start(start);
    const wait = Math.max(0, (start - this.context.currentTime) * 1000);
    setTimeout(() => { if (mine === this.generation) this.onSentence(text); }, wait);
    if (!this.speaking) { this.speaking = true; this.onSpeaking(true); }
  }

  private settle(): void {
    if (!this.quiet) return;
    if (this.speaking) { this.speaking = false; this.onSpeaking(false); }
    const handlers = this.quietHandlers;
    this.quietHandlers = [];
    for (const resolve of handlers) resolve();
  }
}
