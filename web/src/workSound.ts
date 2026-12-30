// The two small sounds around a request: a breath of air as it is sent, a small glass bell when Odie is done. Both are
// made here, so there is no sound file to ship. On until they are switched off in Settings, on each device by itself.
//
// A phone lets a sound start only in a tap, so the player is made as the message is sent and kept open until the bell.
// It is taken away again when the app leaves the screen; a browser that will not play simply stays quiet.

const KEY = "odie.workSounds";
const LATE_MS = 600;     // a sound this long after its moment is worse than none
const AIR_LASTS = 0.32;  // seconds
const BELL_LASTS = 0.9;
const BELL_NOTE = 1318.5;  // Hz, a high E
const SAMPLE_GAP_MS = 700;

let player: AudioContext | null = null;
let lastUse = 0;  // when a sound was last asked for (performance.now())

/** Whether the sounds are on for this device: yes until they are switched off. */
export function soundsOn(): boolean {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}

/** Switched in Settings. Switching them on plays both, one after the other. */
export function switchSounds(on: boolean): void {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "off");
  } catch { /* private mode: not remembered */ }
  if (!on) { closePlayer(); return; }
  startSound();
  window.setTimeout(endSound, SAMPLE_GAP_MS);
}

/** A message was sent. Call it inside the tap or key press that sent it. */
export function startSound(): void {
  play(air);
}

/** Odie is done with it. */
export function endSound(): void {
  play(bell, BELL_LASTS);
}

/** Plays one sound now, or never: a player that needs waking gets LATE_MS for it. `closeAfter`: seconds after which
 *  the player is no longer needed. Never throws: sound is a nicety. */
function play(draw: (c: AudioContext) => void, closeAfter?: number): void {
  if (!soundsOn()) return;
  try {
    const context = playerNow();
    if (!context) return;
    const asked = performance.now();
    const sound = () => {
      if (context.state !== "running" || performance.now() - asked > LATE_MS) return;
      draw(context);
      if (closeAfter !== undefined) window.setTimeout(() => closeIfUnused(context, asked), closeAfter * 1000 + 200);
    };
    lastUse = asked;
    if (context.state === "running") sound();
    else context.resume().then(sound).catch(() => {});
  } catch { /* no sound */ }
}

/** Closes the player after the bell, unless a new message has used it since `asked`. */
function closeIfUnused(context: AudioContext, asked: number): void {
  if (context === player && lastUse === asked) closePlayer();
}

function closePlayer(): void {
  const old = player;
  player = null;
  document.removeEventListener("visibilitychange", closeWhenAway);
  old?.close().catch(() => {});
}

function closeWhenAway(): void {
  if (document.visibilityState === "hidden") closePlayer();
}

/** The open player, or a new one; null where the browser has none. */
function playerNow(): AudioContext | null {
  if (player) return player;
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  player = new Context();
  document.addEventListener("visibilitychange", closeWhenAway);
  return player;
}

/** A breath of air: soft noise that swells and fades while its tone slides up. */
function air(c: AudioContext): void {
  const length = Math.floor(c.sampleRate * AIR_LASTS);
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / length) ** 2;
  const source = c.createBufferSource();
  source.buffer = buffer;
  const tone = c.createBiquadFilter();
  tone.type = "bandpass";
  tone.Q.value = 1.1;
  tone.frequency.setValueAtTime(500, c.currentTime);
  tone.frequency.linearRampToValueAtTime(1700, c.currentTime + 0.3);
  const volume = c.createGain();
  volume.gain.value = 0.3;
  source.connect(tone).connect(volume).connect(c.destination);
  source.start();
}

/** A small glass bell: one high note and its quieter, shorter overtone. */
function bell(c: AudioContext): void {
  ring(c, BELL_NOTE, BELL_LASTS, 0.08);
  ring(c, BELL_NOTE * 2.76, BELL_LASTS * 0.35, 0.08 * 0.28);
}

function ring(c: AudioContext, pitch: number, lasts: number, loudness: number): void {
  const now = c.currentTime;
  const wave = c.createOscillator();
  wave.type = "sine";
  wave.frequency.value = pitch;
  const volume = c.createGain();
  volume.gain.setValueAtTime(0, now);
  volume.gain.linearRampToValueAtTime(loudness, now + 0.006);
  volume.gain.exponentialRampToValueAtTime(0.0001, now + lasts);
  wave.connect(volume).connect(c.destination);
  wave.start(now);
  wave.stop(now + lasts + 0.05);
}
