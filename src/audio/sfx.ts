// Small synthesized sounds (Web Audio, no files). Off when the player turns sound off.
import { store } from '../store.ts';

let ctx: AudioContext | null = null;
function ac(): AudioContext | null {
  if (!store.sound) return null;
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return ctx; } catch { return null; }
}
function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.08, delay = 0, slide = 0) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  select: () => tone(660, 0.06, 'triangle', 0.05),
  place: () => { tone(330, 0.09, 'triangle', 0.08); tone(495, 0.12, 'triangle', 0.06, 0.05); },
  refuse: () => tone(180, 0.25, 'sawtooth', 0.05, 0, -60),
  schedule: () => [392, 494, 587].forEach((f, i) => tone(f, 0.12, 'triangle', 0.06, i * 0.06)),
  event: () => { tone(220, 0.3, 'square', 0.035); tone(165, 0.4, 'square', 0.03, 0.15); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.07, i * 0.09)),
  evict: () => tone(520, 0.3, 'sine', 0.06, 0, -380),
};
