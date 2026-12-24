// ============================================================
//  手続き的サウンド（WebAudio・外部音源なし）
// ============================================================

let ctx = null;
let master = null;
let ambientGain = null;
let windGain = null;
let noiseBuf = null;
let enabled = true;
let started = false;

function noiseBuffer(seconds = 3) {
  const len = ctx.sampleRate * seconds;
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;      // ブラウンノイズ寄り
    d[i] = last * 3.2 + w * 0.25;
  }
  return b;
}

export function initAudio() {
  if (started) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = enabled ? 0.9 : 0;
  master.connect(ctx.destination);
  noiseBuf = noiseBuffer(3);

  // 環境音（波）
  ambientGain = ctx.createGain();
  ambientGain.gain.value = 0.0;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 480; lp.Q.value = 0.6;
  // ゆっくりうねらせる
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.09;
  const lfoG = ctx.createGain();
  lfoG.gain.value = 190;
  lfo.connect(lfoG); lfoG.connect(lp.frequency);
  lfo.start();
  src.connect(lp); lp.connect(ambientGain); ambientGain.connect(master);
  src.start();

  // 風
  windGain = ctx.createGain();
  windGain.gain.value = 0;
  const wsrc = ctx.createBufferSource();
  wsrc.buffer = noiseBuf; wsrc.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7;
  wsrc.connect(bp); bp.connect(windGain); windGain.connect(master);
  wsrc.start();

  started = true;
}

export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

export function setEnabled(v) {
  enabled = v;
  if (master) master.gain.setTargetAtTime(v ? 0.9 : 0, ctx.currentTime, 0.05);
}
export function isEnabled() { return enabled; }

export function setAmbient(level, wind) {
  if (!ctx) return;
  ambientGain.gain.setTargetAtTime(level * 0.30, ctx.currentTime, 0.4);
  windGain.gain.setTargetAtTime(wind * 0.045, ctx.currentTime, 0.4);
}

function env(g, t0, a, d, peak) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
}

function noiseSrc(t0, dur) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.playbackRate.value = 0.8 + Math.random() * 0.5;
  s.start(t0, Math.random() * 2, dur);
  return s;
}

// 距離による減衰
function volFor(dist) {
  return Math.max(0, 1 - dist / 420) ** 1.7;
}

export function boom(dist = 0, size = 1) {
  if (!ctx || !enabled) return;
  const v = volFor(dist);
  if (v <= 0.005) return;
  const t0 = ctx.currentTime + 0.001;

  // 低音の突き上げ
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(120 * (1 / size), t0);
  osc.frequency.exponentialRampToValueAtTime(32, t0 + 0.28 * size);
  const og = ctx.createGain();
  env(og, t0, 0.006, 0.42 * size, 0.85 * v * size);
  osc.connect(og); og.connect(master);
  osc.start(t0); osc.stop(t0 + 0.8 * size);

  // 破裂音
  const n = noiseSrc(t0, 0.55 * size);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(2600, t0);
  lp.frequency.exponentialRampToValueAtTime(280, t0 + 0.30 * size);
  const ng = ctx.createGain();
  env(ng, t0, 0.004, 0.34 * size, 0.75 * v);
  n.connect(lp); lp.connect(ng); ng.connect(master);

  // 遠くの反響
  if (dist > 60) {
    const r = noiseSrc(t0 + 0.14, 0.6);
    const rl = ctx.createBiquadFilter();
    rl.type = 'lowpass'; rl.frequency.value = 420;
    const rg = ctx.createGain();
    env(rg, t0 + 0.14, 0.06, 0.55, 0.18 * v);
    r.connect(rl); rl.connect(rg); rg.connect(master);
  }
}

export function splash(dist = 0, size = 1) {
  if (!ctx || !enabled) return;
  const v = volFor(dist) * 0.5;
  if (v <= 0.004) return;
  const t0 = ctx.currentTime;
  const n = noiseSrc(t0, 0.5);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1800 * size, t0);
  bp.frequency.exponentialRampToValueAtTime(420, t0 + 0.35);
  bp.Q.value = 0.8;
  const g = ctx.createGain();
  env(g, t0, 0.012, 0.42, 0.5 * v * size);
  n.connect(bp); bp.connect(g); g.connect(master);
}

export function hit(dist = 0) {
  if (!ctx || !enabled) return;
  const v = volFor(dist);
  if (v <= 0.005) return;
  const t0 = ctx.currentTime;
  const n = noiseSrc(t0, 0.4);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1400, t0);
  lp.frequency.exponentialRampToValueAtTime(160, t0 + 0.3);
  const g = ctx.createGain();
  env(g, t0, 0.003, 0.34, 0.9 * v);
  n.connect(lp); lp.connect(g); g.connect(master);

  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(180, t0);
  osc.frequency.exponentialRampToValueAtTime(52, t0 + 0.22);
  const og = ctx.createGain();
  env(og, t0, 0.004, 0.26, 0.5 * v);
  osc.connect(og); og.connect(master);
  osc.start(t0); osc.stop(t0 + 0.5);
}

export function bigBoom(dist = 0) {
  if (!ctx || !enabled) return;
  boom(dist, 2.1);
  const t0 = ctx.currentTime + 0.05;
  const n = noiseSrc(t0, 2.2);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1800, t0);
  lp.frequency.exponentialRampToValueAtTime(120, t0 + 1.8);
  const g = ctx.createGain();
  env(g, t0, 0.02, 2.0, 0.7 * volFor(dist));
  n.connect(lp); lp.connect(g); g.connect(master);
}

export function ui(kind = 'click') {
  if (!ctx || !enabled) return;
  const t0 = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = 'sine';
  const g = ctx.createGain();
  if (kind === 'click') {
    o.frequency.setValueAtTime(660, t0);
    o.frequency.exponentialRampToValueAtTime(880, t0 + 0.06);
    env(g, t0, 0.004, 0.09, 0.12);
  } else if (kind === 'confirm') {
    o.frequency.setValueAtTime(520, t0);
    o.frequency.exponentialRampToValueAtTime(1040, t0 + 0.14);
    env(g, t0, 0.006, 0.22, 0.16);
  } else {
    o.frequency.setValueAtTime(300, t0);
    o.frequency.exponentialRampToValueAtTime(160, t0 + 0.16);
    env(g, t0, 0.006, 0.2, 0.14);
  }
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + 0.5);
}

export function fanfare(win) {
  if (!ctx || !enabled) return;
  const t0 = ctx.currentTime + 0.05;
  const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 293.66, 246.94];
  notes.forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = i % 2 ? 'triangle' : 'sawtooth';
    o.frequency.value = f;
    const g = ctx.createGain();
    const st = t0 + i * (win ? 0.13 : 0.22);
    env(g, st, 0.02, win ? 0.5 : 0.75, 0.10);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2200;
    o.connect(lp); lp.connect(g); g.connect(master);
    o.start(st); o.stop(st + 1.1);
  });
}
