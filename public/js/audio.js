// Усі звуки синтезуються на місці, тому немає жодного аудіофайлу.
let ac, out, noiseBuf;

/** Викликати з дотику: Safari інакше не дозволить звук. */
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ac) {
    ac = new AC();
    out = ac.createGain();
    out.gain.value = 0.5;
    const comp = ac.createDynamicsCompressor();
    out.connect(comp).connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
}

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.01, vol, dur);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}
function hiss(type, f0, f1, dur, vol, q = 1, delay = 0) {
  const t = ac.currentTime + delay, n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  n.buffer = noiseBuf; n.loop = true;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.015, vol, dur);
  n.connect(f).connect(g).connect(out);
  n.start(t); n.stop(t + dur + 0.05);
}
const SOUNDS = {
  spark() { tone('triangle', 1500, 420, 0.18, 0.35); hiss('highpass', 4000, 1800, 0.12, 0.2); },
  lightning() { hiss('bandpass', 5200, 300, 0.5, 0.9, 0.7); tone('sawtooth', 900, 60, 0.35, 0.25); },
  fire() { hiss('lowpass', 300, 1800, 0.75, 0.9); tone('sine', 90, 180, 0.7, 0.4); },
  frost() { [2100, 2600, 3300].forEach((f, i) => tone('sine', f, f * 0.8, 0.4, 0.16, i * 0.05)); hiss('highpass', 6000, 3000, 0.4, 0.18); },
  shield() { tone('sine', 320, 640, 0.5, 0.35); tone('sine', 482, 960, 0.5, 0.2); },
  block() { tone('triangle', 740, 520, 0.35, 0.5); tone('sine', 1480, 1200, 0.5, 0.2); },
  hurt() { tone('sine', 150, 42, 0.4, 0.9); hiss('lowpass', 900, 120, 0.3, 0.7); },
  good() { tone('triangle', 660, 990, 0.14, 0.3); },
  tick() { tone('sine', 440, 430, 0.18, 0.4); },
  go() { tone('sine', 660, 880, 0.5, 0.45); },
  fizzle() { tone('sine', 220, 120, 0.2, 0.25); },
  win() { [392, 523, 659, 784].forEach((f, i) => { tone('triangle', f, f, 0.7, 0.3, i * 0.14); tone('sine', f * 2, f * 2, 0.7, 0.1, i * 0.14); }); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.97, 0.7, 0.3, i * 0.2)); },
};
export function play(name) {
  if (ac?.state === 'running') try { SOUNDS[name]?.(); } catch { /* звук не критичний */ }
}
