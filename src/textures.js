// ============================================================
//  手続き的テクスチャ生成（外部画像を一切使わない）
// ============================================================
import * as THREE from '../vendor/three.module.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function tex(c, repX = 1, repY = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amt);
  return '#' + c.getHexString();
}

// --- 木の板（甲板用） ---------------------------------------
const deckCache = new Map();
export function deckTexture(base = '#a67c4e') {
  if (deckCache.has(base)) return deckCache.get(base);
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d');
  const rnd = rand(1234);
  g.fillStyle = base; g.fillRect(0, 0, W, H);

  const planks = 10, ph = H / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    const l = (rnd() - 0.5) * 0.09;
    g.fillStyle = shade(base, l);
    g.fillRect(0, y, W, ph);
    // 木目
    for (let k = 0; k < 46; k++) {
      const yy = y + rnd() * ph;
      g.strokeStyle = `rgba(60,38,18,${0.03 + rnd() * 0.07})`;
      g.lineWidth = 0.6 + rnd() * 1.4;
      g.beginPath();
      g.moveTo(0, yy);
      for (let x = 0; x <= W; x += 32) {
        g.lineTo(x, yy + Math.sin((x / W) * 6 + k) * 1.6 + (rnd() - 0.5) * 1.2);
      }
      g.stroke();
    }
    // 板の継ぎ目（コーキング）
    g.fillStyle = 'rgba(24,14,6,0.55)';
    g.fillRect(0, y, W, 2.2);
    g.fillStyle = 'rgba(255,240,210,0.08)';
    g.fillRect(0, y + 2.2, W, 1.2);
    // 継ぎ目の釘
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      const x = (s + 0.5) * (W / segs) + (rnd() - 0.5) * 20;
      g.fillStyle = 'rgba(40,28,14,0.5)';
      g.beginPath(); g.arc(x, y + ph * 0.22, 2.1, 0, 7); g.fill();
      g.beginPath(); g.arc(x, y + ph * 0.78, 2.1, 0, 7); g.fill();
    }
    // 板の端の縦目地
    const jx = rnd() * W;
    g.fillStyle = 'rgba(24,14,6,0.4)';
    g.fillRect(jx, y, 2, ph);
  }
  // 汚れ
  for (let i = 0; i < 200; i++) {
    const x = rnd() * W, y = rnd() * H, r = 4 + rnd() * 34;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(50,34,16,${0.03 + rnd() * 0.05})`);
    grd.addColorStop(1, 'rgba(50,34,16,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  const t = tex(c, 1, 1);
  deckCache.set(base, t);
  return t;
}

// --- 船体外板（塗装された板）---------------------------------
const hullCache = new Map();
export function hullTexture(color = '#6b4a2f') {
  if (hullCache.has(color)) return hullCache.get(color);
  const W = 512, H = 256, c = canvas(W, H), g = c.getContext('2d');
  const rnd = rand(777);
  g.fillStyle = color; g.fillRect(0, 0, W, H);

  const rows = 16, rh = H / rows;
  for (let i = 0; i < rows; i++) {
    const y = i * rh;
    g.fillStyle = shade(color, (rnd() - 0.5) * 0.055);
    g.fillRect(0, y, W, rh);
    g.fillStyle = 'rgba(0,0,0,0.30)';
    g.fillRect(0, y + rh - 1.6, W, 1.6);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, y, W, 1.0);
    // 縦の板継ぎ
    for (let s = 0; s < 6; s++) {
      const x = rnd() * W;
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(x, y, 1.6, rh);
      g.fillStyle = 'rgba(30,20,10,0.5)';
      g.beginPath(); g.arc(x + 5, y + rh * 0.5, 1.6, 0, 7); g.fill();
      g.beginPath(); g.arc(x - 5, y + rh * 0.5, 1.6, 0, 7); g.fill();
    }
  }
  // 塗装の剥げ・雨だれ
  for (let i = 0; i < 130; i++) {
    const x = rnd() * W, y = rnd() * H;
    const w = 2 + rnd() * 8, h = 10 + rnd() * 70;
    const grd = g.createLinearGradient(x, y, x, y + h);
    grd.addColorStop(0, `rgba(20,14,8,${0.05 + rnd() * 0.12})`);
    grd.addColorStop(1, 'rgba(20,14,8,0)');
    g.fillStyle = grd;
    g.fillRect(x, y, w, h);
  }
  for (let i = 0; i < 60; i++) {
    const x = rnd() * W, y = rnd() * H, r = 2 + rnd() * 6;
    g.fillStyle = `rgba(90,70,44,${0.10 + rnd() * 0.2})`;
    g.beginPath(); g.ellipse(x, y, r * 1.6, r, rnd() * 3, 0, 7); g.fill();
  }
  const t = tex(c, 3, 1);
  hullCache.set(color, t);
  return t;
}

// --- 船体のラフネスマップ -------------------------------------
let hullRoughT = null;
export function hullRoughness() {
  if (hullRoughT) return hullRoughT;
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d');
  const rnd = rand(4242);
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W, y = rnd() * H, r = 1 + rnd() * 18;
    g.fillStyle = `rgba(255,255,255,${rnd() * 0.25})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  for (let i = 0; i < 500; i++) {
    const x = rnd() * W, y = rnd() * H, r = 1 + rnd() * 12;
    g.fillStyle = `rgba(0,0,0,${rnd() * 0.2})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  hullRoughT = tex(c, 3, 2, false);
  return hullRoughT;
}

// --- 帆（帆布 + 紋章）----------------------------------------
export function sailTexture(color, emblemId, emblemColor) {
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d');
  const rnd = rand(99);
  g.fillStyle = color; g.fillRect(0, 0, W, H);

  // 帆布の織り目
  for (let y = 0; y < H; y += 3) {
    g.fillStyle = `rgba(0,0,0,${0.018 + (y % 6 === 0 ? 0.012 : 0)})`;
    g.fillRect(0, y, W, 1.2);
  }
  for (let x = 0; x < W; x += 3) {
    g.fillStyle = 'rgba(255,255,255,0.02)';
    g.fillRect(x, 0, 1.2, H);
  }
  // 帆布を縫い合わせた縦パネル
  const panels = 7;
  for (let i = 1; i < panels; i++) {
    const x = (i * W) / panels;
    g.fillStyle = 'rgba(0,0,0,0.10)';
    g.fillRect(x - 1.5, 0, 3, H);
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.fillRect(x + 1.5, 0, 1.5, H);
  }
  // 補強帯（リーフバンド）
  for (const yy of [0.30, 0.58]) {
    g.fillStyle = 'rgba(0,0,0,0.07)';
    g.fillRect(0, H * yy, W, 8);
  }
  // 汚れ／使い込み
  for (let i = 0; i < 150; i++) {
    const x = rnd() * W, y = rnd() * H, r = 8 + rnd() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(90,74,48,${0.02 + rnd() * 0.05})`);
    grd.addColorStop(1, 'rgba(90,74,48,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }

  drawEmblem(g, W, H, emblemId, emblemColor);

  // 縁の補強ロープ
  g.strokeStyle = 'rgba(0,0,0,0.22)';
  g.lineWidth = 8;
  g.strokeRect(4, 4, W - 8, H - 8);

  return tex(c, 1, 1);
}

function drawEmblem(g, W, H, id, col) {
  if (!id || id === 'none') return;
  g.save();
  g.globalAlpha = 0.88;
  g.fillStyle = col;
  g.strokeStyle = col;
  const cx = W / 2, cy = H * 0.46;

  if (id === 'cross') {
    g.fillRect(cx - 34, H * 0.14, 68, H * 0.66);
    g.fillRect(W * 0.16, cy - 34, W * 0.68, 68);
  } else if (id === 'stripe') {
    for (let i = 0; i < 4; i++) {
      g.globalAlpha = 0.75;
      g.fillRect(0, H * (0.10 + i * 0.22), W, H * 0.10);
    }
  } else if (id === 'star') {
    star(g, cx, cy, 5, 150, 62);
    g.fill();
  } else if (id === 'skull') {
    g.beginPath(); g.ellipse(cx, cy - 16, 92, 100, 0, 0, 7); g.fill();
    g.beginPath(); g.roundRect(cx - 46, cy + 62, 92, 54, 14); g.fill();
    // 目と鼻
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = 1;
    g.beginPath(); g.ellipse(cx - 36, cy - 18, 26, 30, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(cx + 36, cy - 18, 26, 30, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(cx, cy + 16); g.lineTo(cx - 16, cy + 46); g.lineTo(cx + 16, cy + 46); g.closePath(); g.fill();
    for (let i = -1; i <= 1; i++) g.fillRect(cx + i * 24 - 5, cy + 62, 10, 54);
    g.globalCompositeOperation = 'source-over';
    // 骨
    g.globalAlpha = 0.88;
    g.lineWidth = 26; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - 130, cy + 150); g.lineTo(cx + 130, cy + 66); g.stroke();
    g.beginPath(); g.moveTo(cx - 130, cy + 66); g.lineTo(cx + 130, cy + 150); g.stroke();
  } else if (id === 'anchor') {
    g.lineWidth = 22; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx, cy - 110); g.lineTo(cx, cy + 110); g.stroke();
    g.beginPath(); g.moveTo(cx - 66, cy - 66); g.lineTo(cx + 66, cy - 66); g.stroke();
    g.beginPath(); g.arc(cx, cy + 42, 96, 0.22 * Math.PI, 0.78 * Math.PI); g.stroke();
    g.lineWidth = 16;
    g.beginPath(); g.arc(cx, cy - 122, 30, 0, 7); g.stroke();
  } else if (id === 'sun') {
    g.beginPath(); g.arc(cx, cy, 76, 0, 7); g.fill();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.save(); g.translate(cx, cy); g.rotate(a);
      g.beginPath(); g.moveTo(94, -14); g.lineTo(160, 0); g.lineTo(94, 14); g.closePath(); g.fill();
      g.restore();
    }
  } else if (id === 'wave') {
    g.lineWidth = 20; g.lineCap = 'round';
    for (let r = 0; r < 3; r++) {
      g.beginPath();
      const yy = cy - 70 + r * 76;
      g.moveTo(60, yy);
      for (let x = 60; x <= W - 60; x += 10) {
        g.lineTo(x, yy + Math.sin((x / 70) + r) * 26);
      }
      g.stroke();
    }
  }
  g.restore();
}

function star(g, cx, cy, spikes, outer, inner) {
  let rot = -Math.PI / 2;
  const step = Math.PI / spikes;
  g.beginPath();
  g.moveTo(cx, cy - outer);
  for (let i = 0; i < spikes; i++) {
    g.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer);
    rot += step;
    g.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner);
    rot += step;
  }
  g.closePath();
}

// --- 旗 -------------------------------------------------------
export function flagTexture(color, emblemId, emblemColor) {
  const W = 256, H = 160, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 3) {
    g.fillStyle = 'rgba(0,0,0,0.03)';
    g.fillRect(0, y, W, 1);
  }
  g.save();
  g.translate(W * 0.5, H * 0.5);
  g.scale(W / 512 * 1.05, H / 512 * 1.6);
  g.translate(-256, -236);
  drawEmblem(g, 512, 512, emblemId === 'none' ? 'star' : emblemId, emblemColor);
  g.restore();
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, 'rgba(0,0,0,0.25)');
  grd.addColorStop(0.25, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  return tex(c, 1, 1);
}

// --- 金属（砲身・金具）---------------------------------------
let metalT = null;
export function metalTexture() {
  if (metalT) return metalT;
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d');
  const rnd = rand(31337);
  g.fillStyle = '#3a3a3e'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * W, y = rnd() * H;
    g.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 240 : 0},${rnd() > 0.5 ? 220 : 0},${rnd() * 0.10})`;
    g.fillRect(x, y, 1 + rnd() * 3, 1 + rnd() * 2);
  }
  for (let i = 0; i < 40; i++) {
    const x = rnd() * W, y = rnd() * H, r = 3 + rnd() * 14;
    g.fillStyle = `rgba(110,66,30,${0.06 + rnd() * 0.14})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  metalT = tex(c, 2, 2);
  return metalT;
}

// --- パーティクル用スプライト ---------------------------------
let smokeT = null;
export function smokeSprite() {
  if (smokeT) return smokeT;
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const rnd = rand(8181);
  // もやもやした煙の塊
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * S * 0.22;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const r = S * (0.13 + rnd() * 0.20);
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.30)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // 全体を円形にマスク
  const m = canvas(S, S), mg = m.getContext('2d');
  mg.drawImage(c, 0, 0);
  mg.globalCompositeOperation = 'destination-in';
  const grd = mg.createRadialGradient(S / 2, S / 2, S * 0.05, S / 2, S / 2, S * 0.5);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.65, 'rgba(255,255,255,0.75)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  mg.fillStyle = grd; mg.fillRect(0, 0, S, S);
  smokeT = new THREE.CanvasTexture(m);
  return smokeT;
}

let glowT = null;
export function glowSprite() {
  if (glowT) return glowT;
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,246,220,1)');
  grd.addColorStop(0.12, 'rgba(255,214,132,0.82)');
  grd.addColorStop(0.34, 'rgba(255,138,44,0.38)');
  grd.addColorStop(0.62, 'rgba(210,74,16,0.14)');
  grd.addColorStop(1, 'rgba(160,50,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  glowT = new THREE.CanvasTexture(c);
  return glowT;
}

let dropT = null;
export function dropletSprite() {
  if (dropT) return dropT;
  const S = 64, c = canvas(S, S), g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(0.5, 'rgba(226,244,255,0.55)');
  grd.addColorStop(1, 'rgba(200,235,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  dropT = new THREE.CanvasTexture(c);
  return dropT;
}

// --- 海面の細かな法線ゆらぎ用ノイズ ---------------------------
let waterNoiseT = null;
export function waterNoise() {
  if (waterNoiseT) return waterNoiseT;
  const S = 256, c = canvas(S, S), g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const rnd = rand(2024);
  const grid = 32;
  const pts = [];
  for (let i = 0; i < grid * grid; i++) {
    const a = rnd() * Math.PI * 2;
    pts.push(Math.cos(a), Math.sin(a));
  }
  const gv = (ix, iy, dx, dy) => {
    const i = ((iy & (grid - 1)) * grid + (ix & (grid - 1))) * 2;
    return pts[i] * dx + pts[i + 1] * dy;
  };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y);
    const fx = x - X, fy = y - Y;
    const u = fade(fx), v = fade(fy);
    const n00 = gv(X, Y, fx, fy), n10 = gv(X + 1, Y, fx - 1, fy);
    const n01 = gv(X, Y + 1, fx, fy - 1), n11 = gv(X + 1, Y + 1, fx - 1, fy - 1);
    return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 0, amp = 0.5, f = 8;
      for (let o = 0; o < 4; o++) {
        v += perlin((x / S) * f, (y / S) * f) * amp;
        amp *= 0.5; f *= 2;
      }
      const i = (y * S + x) * 4;
      const n = Math.max(0, Math.min(255, (v * 0.5 + 0.5) * 255));
      img.data[i] = n; img.data[i + 1] = n; img.data[i + 2] = n; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  waterNoiseT = new THREE.CanvasTexture(c);
  waterNoiseT.wrapS = waterNoiseT.wrapT = THREE.RepeatWrapping;
  return waterNoiseT;
}
