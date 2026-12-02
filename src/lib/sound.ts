"use client";
/**
 * Dhwani sound engine — tiny synthesised UI sounds via Web Audio (no audio files).
 *
 * Taps walk up and down a pentatonic scale, so navigating the app plays a little
 * melody. Everything is short, quiet and can be muted in Settings.
 */
const STORAGE_KEY = "dhwani:sound";
const HAPTIC_KEY = "dhwani:haptics";

// A minor pentatonic across two octaves (Hz).
const SCALE = [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let step = 0;
let direction = 1;
let lastTap = 0;

export type SoundName = "tap" | "nav" | "toggle" | "open" | "close" | "success" | "error" | "strum" | "book" | "cell";

export function soundEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(STORAGE_KEY) !== "off";
}
export function setSoundEnabled(on: boolean) {
  window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  window.dispatchEvent(new Event("dhwani:sound-change"));
}
export function hapticsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(HAPTIC_KEY) !== "off";
}
export function setHapticsEnabled(on: boolean) {
  window.localStorage.setItem(HAPTIC_KEY, on ? "on" : "off");
}

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, out: master! };
}

type Voice = { freq: number; at?: number; dur?: number; gain?: number; type?: OscillatorType; slideTo?: number };

function pluck(a: { ctx: AudioContext; out: GainNode }, v: Voice) {
  const t = a.ctx.currentTime + (v.at ?? 0);
  const dur = v.dur ?? 0.16;
  const osc = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  const lp = a.ctx.createBiquadFilter();
  osc.type = v.type ?? "triangle";
  osc.frequency.setValueAtTime(v.freq, t);
  if (v.slideTo) osc.frequency.exponentialRampToValueAtTime(v.slideTo, t + dur);
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(Math.min(v.freq * 6, 9000), t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(v.freq * 1.5, 300), t + dur);
  const peak = v.gain ?? 0.16;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(lp).connect(g).connect(a.out);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

function thump(a: { ctx: AudioContext; out: GainNode }, at = 0, gain = 0.2) {
  pluck(a, { freq: 150, slideTo: 48, dur: 0.14, gain, type: "sine", at });
}

function nextNote(): number {
  const now = performance.now();
  // Restart the phrase after a pause so each burst of taps is its own little run.
  if (now - lastTap > 2500) {
    step = 2 + Math.floor(Math.random() * 3);
    direction = 1;
  } else {
    if (step >= SCALE.length - 1) direction = -1;
    else if (step <= 0) direction = 1;
    else if (Math.random() < 0.22) direction *= -1;
    step += direction;
  }
  lastTap = now;
  return SCALE[Math.max(0, Math.min(SCALE.length - 1, step))]!;
}

export function haptic(pattern: number | number[] = 8) {
  if (!hapticsEnabled() || typeof navigator === "undefined" || !("vibrate" in navigator)) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* unsupported */
  }
}

export function play(name: SoundName) {
  if (!soundEnabled()) return;
  const a = audio();
  if (!a) return;
  switch (name) {
    case "tap":
      pluck(a, { freq: nextNote(), dur: 0.14, gain: 0.13 });
      break;
    case "cell":
      pluck(a, { freq: nextNote() * 2, dur: 0.08, gain: 0.07, type: "sine" });
      break;
    case "nav": {
      const f = nextNote();
      pluck(a, { freq: f, dur: 0.12, gain: 0.11 });
      pluck(a, { freq: f * 1.5, dur: 0.16, gain: 0.07, at: 0.05, type: "sine" });
      break;
    }
    case "toggle":
      pluck(a, { freq: 659.25, dur: 0.07, gain: 0.1, type: "sine" });
      pluck(a, { freq: 880, dur: 0.09, gain: 0.08, at: 0.05, type: "sine" });
      break;
    case "open":
      pluck(a, { freq: 329.63, slideTo: 493.88, dur: 0.16, gain: 0.1, type: "sine" });
      break;
    case "close":
      pluck(a, { freq: 493.88, slideTo: 293.66, dur: 0.14, gain: 0.09, type: "sine" });
      break;
    case "success":
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => pluck(a, { freq: f, at: i * 0.07, dur: 0.32, gain: 0.13 }));
      break;
    case "book":
      thump(a, 0, 0.22);
      [261.63, 329.63, 392.0, 523.25, 659.25].forEach((f, i) =>
        pluck(a, { freq: f, at: 0.05 + i * 0.045, dur: 0.6, gain: 0.11, type: "sawtooth" }),
      );
      pluck(a, { freq: 1046.5, at: 0.34, dur: 0.5, gain: 0.08, type: "sine" });
      break;
    case "strum":
      [196.0, 246.94, 293.66, 392.0, 493.88].forEach((f, i) =>
        pluck(a, { freq: f, at: i * 0.028, dur: 0.5, gain: 0.09, type: "sawtooth" }),
      );
      break;
    case "error":
      pluck(a, { freq: 196, slideTo: 155.56, dur: 0.2, gain: 0.14, type: "square" });
      pluck(a, { freq: 185, slideTo: 146.83, dur: 0.22, gain: 0.1, type: "square", at: 0.09 });
      break;
  }
}
