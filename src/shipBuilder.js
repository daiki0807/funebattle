// ============================================================
//  帆船のパラメトリック3Dモデル生成
//  ローカル座標： +Z = 船首 / +X = 右舷 / +Y = 上 / y=0 が喫水線
// ============================================================
import * as THREE from '../vendor/three.module.js';
import { HULLS, CANNONS, RIGS, ARMORS, HULL_COLORS, SAIL_COLORS } from './config.js';
import * as TEX from './textures.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------
//  マテリアル別ジオメトリ結合バッチ
// ------------------------------------------------------------
class Batch {
  constructor() { this.map = new Map(); }

  add(geom, key, matrix) {
    let g = geom.index ? geom.toNonIndexed() : geom;
    if (g === geom) g = geom.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!this.map.has(key)) this.map.set(key, []);
    this.map.get(key).push(g);
    return this;
  }

  build(materials, parent, opts = {}) {
    const out = {};
    for (const [key, list] of this.map) {
      let total = 0;
      for (const g of list) total += g.attributes.position.count;
      const pos = new Float32Array(total * 3);
      const nor = new Float32Array(total * 3);
      const uv = new Float32Array(total * 2);
      let o = 0;
      for (const g of list) {
        const n = g.attributes.position.count;
        pos.set(g.attributes.position.array.subarray(0, n * 3), o * 3);
        nor.set(g.attributes.normal.array.subarray(0, n * 3), o * 3);
        uv.set(g.attributes.uv.array.subarray(0, n * 2), o * 2);
        o += n;
        g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, materials[key]);
      mesh.castShadow = opts.noShadow ? false : true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      out[key] = mesh;
    }
    return out;
  }
}

// ------------------------------------------------------------
//  船体の形状関数
// ------------------------------------------------------------
function hullShape(H) {
  const halfBeam = H.beam / 2;

  const halfWidth = (t) => {
    const bow = Math.pow(clamp(t / 0.40, 0, 1), 0.62);
    const stern = 1 - 0.30 * Math.pow(clamp((t - 0.60) / 0.40, 0, 1), 1.7);
    return halfBeam * bow * stern;
  };
  const keelY = (t) => {
    const fore = Math.pow(clamp(t / 0.17, 0, 1), 0.72);
    const aft = Math.pow(clamp((1 - t) / 0.12, 0, 1), 0.48);
    return -H.draft * Math.min(fore, aft);
  };
  const sheerY = (t) => {
    const u = t * 2 - 1;
    let y = H.freeboard * (1 + 0.52 * u * u);
    y += H.freeboard * 0.62 * smoothstep(0.74, 1.0, t);   // 船尾楼
    y += H.freeboard * 0.20 * smoothstep(0.16, 0.0, t);   // 船首の反り
    return y;
  };
  const section = (t, v) => {
    const hw = halfWidth(t);
    const bottom = keelY(t), top = sheerY(t);
    const shape = Math.pow(Math.sin(v * Math.PI * 0.5), 0.60);
    const tumble = 1 - 0.17 * smoothstep(0.58, 1.0, v);
    return {
      x: hw * shape * tumble + 0.045,
      y: bottom + (top - bottom) * Math.pow(v, 0.86),
    };
  };
  return { halfWidth, keelY, sheerY, section, halfBeam };
}

// 船体サーフェス（左舷トップ→キール→右舷トップの閉じた断面をロフト）
function buildHullSurface(H, S, NS = 46, NV = 12) {
  const L = H.length;
  const ring = NV * 2;
  const verts = [];
  const uvs = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const z = L * 0.5 - t * L;
    for (let j = 0; j < ring; j++) {
      let v, sign;
      if (j < NV) { v = 1 - j / (NV - 1); sign = -1; }
      else { v = (j - NV) / (NV - 1); sign = 1; }
      const p = S.section(t, v);
      verts.push(sign * p.x, p.y, z);
      uvs.push(t * 3.2, v);
    }
  }
  const pos = [], uv2 = [];
  const push = (a, b, c) => {
    for (const k of [a, b, c]) {
      pos.push(verts[k * 3], verts[k * 3 + 1], verts[k * 3 + 2]);
      uv2.push(uvs[k * 2], uvs[k * 2 + 1]);
    }
  };
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < ring - 1; j++) {
      const a = i * ring + j, b = a + 1, c = a + ring, d = c + 1;
      push(a, c, b); push(b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv2, 2));
  g.computeVertexNormals();
  return g;
}

// 船尾の平面（トランサム）
function buildTransom(H, S, NV = 12) {
  const L = H.length, z = -L * 0.5;
  const pts = [];
  for (let j = 0; j < NV; j++) {
    const v = j / (NV - 1);
    const p = S.section(1, v);
    pts.push(p);
  }
  const pos = [], uv = [];
  for (let j = 0; j < NV - 1; j++) {
    const p0 = pts[j], p1 = pts[j + 1];
    // 左右対称の帯を三角形化
    const quad = [
      [p0.x, p0.y], [-p0.x, p0.y], [p1.x, p1.y],
      [p1.x, p1.y], [-p0.x, p0.y], [-p1.x, p1.y],
    ];
    for (const [x, y] of quad) {
      pos.push(x, y, z);
      uv.push(x / H.beam + 0.5, y / H.freeboard * 0.4 + 0.5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// 甲板（キャンバー付き）
function buildDeck(H, S, deckDrop, NS = 40, NX = 5) {
  const L = H.length;
  const pos = [], uv = [];
  const P = (t, s) => {
    const hw = S.halfWidth(t);
    const top = S.sheerY(t);
    const shape = Math.pow(Math.sin(1 * Math.PI * 0.5), 0.60);
    const w = hw * shape * 0.90;
    const camber = 0.10 * H.beam * (1 - s * s) * 0.35;
    return new THREE.Vector3(s * w, top - deckDrop(t) + camber, L * 0.5 - t * L);
  };
  for (let i = 0; i < NS; i++) {
    const t0 = 0.045 + (i / NS) * 0.93, t1 = 0.045 + ((i + 1) / NS) * 0.93;
    for (let j = 0; j < NX; j++) {
      const s0 = -1 + (j / NX) * 2, s1 = -1 + ((j + 1) / NX) * 2;
      const a = P(t0, s0), b = P(t0, s1), c = P(t1, s0), d = P(t1, s1);
      const tri = [a, b, c, b, d, c];
      for (const p of tri) {
        pos.push(p.x, p.y, p.z);
        uv.push(p.z * 0.14, p.x * 0.14);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// 舷側に走る帯（ウェール／レール）
function buildBand(H, S, vLevel, thickness, outset, NS = 46) {
  const L = H.length;
  const pos = [], uv = [];
  const P = (t, v, side, dy) => {
    const p = S.section(t, v);
    return new THREE.Vector3(side * (p.x + outset), p.y + dy, L * 0.5 - t * L);
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS;
      const a = P(t0, vLevel, side, thickness / 2);
      const b = P(t0, vLevel, side, -thickness / 2);
      const c = P(t1, vLevel, side, thickness / 2);
      const d = P(t1, vLevel, side, -thickness / 2);
      const tri = side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d];
      for (const p of tri) { pos.push(p.x, p.y, p.z); uv.push(p.z * 0.3, p.y); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// 舷牆の天端（キャップレール）
function buildCapRail(H, S, width, NS = 46) {
  const L = H.length;
  const pos = [], uv = [];
  const P = (t, off) => {
    const p = S.section(t, 1);
    return { x: p.x + off, y: p.y, z: L * 0.5 - t * L };
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS;
      const a0 = P(t0, width * 0.55), b0 = P(t0, -width * 0.45);
      const a1 = P(t1, width * 0.55), b1 = P(t1, -width * 0.45);
      const A = new THREE.Vector3(side * a0.x, a0.y + 0.03, a0.z);
      const B = new THREE.Vector3(side * b0.x, b0.y + 0.03, b0.z);
      const C = new THREE.Vector3(side * a1.x, a1.y + 0.03, a1.z);
      const D = new THREE.Vector3(side * b1.x, b1.y + 0.03, b1.z);
      const tri = side > 0 ? [A, C, B, B, C, D] : [A, B, C, B, D, C];
      for (const p of tri) { pos.push(p.x, p.y, p.z); uv.push(p.z * 0.4, p.x * 0.4); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------
//  砲
// ------------------------------------------------------------
function cannonBarrel(caliber, len) {
  const r = caliber * 1.6;
  const pts = [];
  const P = (rad, y) => pts.push(new THREE.Vector2(Math.max(0.001, rad), y));
  P(0.0, -0.06 * len);
  P(r * 1.28, -0.06 * len);
  P(r * 1.40, 0.00);
  P(r * 1.42, 0.06 * len);
  P(r * 1.12, 0.10 * len);
  P(r * 1.20, 0.16 * len);
  P(r * 1.02, 0.20 * len);
  P(r * 0.94, 0.55 * len);
  P(r * 0.86, 0.86 * len);
  P(r * 1.06, 0.90 * len);
  P(r * 1.02, 1.00 * len);
  P(r * 0.62, 1.00 * len);
  P(r * 0.60, 0.92 * len);
  const g = new THREE.LatheGeometry(pts, 16);
  g.rotateX(Math.PI / 2);   // +Z 方向を砲口に
  return g;
}

function cannonCarriage(scale) {
  const parts = [];
  const s = scale;
  const cheek = new THREE.BoxGeometry(0.16 * s, 0.42 * s, 1.15 * s);
  const m = new THREE.Matrix4();
  parts.push([cheek, m.clone().makeTranslation(0.30 * s, -0.30 * s, -0.06 * s)]);
  parts.push([cheek.clone(), m.clone().makeTranslation(-0.30 * s, -0.30 * s, -0.06 * s)]);
  const bed = new THREE.BoxGeometry(0.70 * s, 0.13 * s, 1.0 * s);
  parts.push([bed, m.clone().makeTranslation(0, -0.14 * s, -0.06 * s)]);
  const wheel = new THREE.CylinderGeometry(0.16 * s, 0.16 * s, 0.10 * s, 10);
  wheel.rotateZ(Math.PI / 2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push([wheel.clone(), m.clone().makeTranslation(sx * 0.36 * s, -0.46 * s, sz * 0.40 * s - 0.06 * s)]);
  }
  return parts;
}

// ------------------------------------------------------------
//  帆
// ------------------------------------------------------------
function sailGeometry(w, h, bulge, foot = 0.12) {
  const g = new THREE.PlaneGeometry(w, h, 14, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const u = x / w + 0.5, v = y / h + 0.5;
    const b = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * bulge;
    const ripple = Math.sin(u * Math.PI * 5) * 0.03 * h * Math.sin(v * Math.PI);
    p.setZ(i, b + ripple);
    // 下端をふくらませて弧に
    if (v < 0.02) p.setY(i, y + Math.sin(u * Math.PI) * h * foot);
  }
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------
//  船首像
// ------------------------------------------------------------
function figureheadGeometry(kind, s) {
  const parts = [];
  const M = () => new THREE.Matrix4();
  const add = (g, m) => parts.push([g, m]);
  if (kind === 'dragon') {
    const neck = new THREE.CylinderGeometry(0.10 * s, 0.17 * s, 0.9 * s, 8);
    neck.rotateX(Math.PI * 0.42);
    add(neck, M().makeTranslation(0, 0.1 * s, 0.25 * s));
    const head = new THREE.ConeGeometry(0.17 * s, 0.62 * s, 8);
    head.rotateX(Math.PI * 0.52);
    add(head, M().makeTranslation(0, 0.42 * s, 0.72 * s));
    for (const sx of [-1, 1]) {
      const horn = new THREE.ConeGeometry(0.05 * s, 0.36 * s, 6);
      horn.rotateX(-Math.PI * 0.25);
      add(horn, M().makeTranslation(sx * 0.10 * s, 0.62 * s, 0.55 * s));
    }
  } else if (kind === 'eagle') {
    const body = new THREE.SphereGeometry(0.24 * s, 10, 8);
    body.scale(1, 1.15, 1.5);
    add(body, M().makeTranslation(0, 0.25 * s, 0.42 * s));
    const beak = new THREE.ConeGeometry(0.09 * s, 0.34 * s, 6);
    beak.rotateX(Math.PI * 0.52);
    add(beak, M().makeTranslation(0, 0.30 * s, 0.80 * s));
    for (const sx of [-1, 1]) {
      const wing = new THREE.BoxGeometry(0.55 * s, 0.07 * s, 0.34 * s);
      const m = new THREE.Matrix4().makeRotationZ(sx * 0.55);
      m.setPosition(sx * 0.34 * s, 0.42 * s, 0.30 * s);
      add(wing, m);
    }
  } else if (kind === 'mermaid') {
    const tail = new THREE.ConeGeometry(0.16 * s, 0.85 * s, 8);
    tail.rotateX(-Math.PI * 0.45);
    add(tail, M().makeTranslation(0, 0.12 * s, 0.18 * s));
    const torso = new THREE.CapsuleGeometry(0.13 * s, 0.30 * s, 4, 8);
    torso.rotateX(Math.PI * 0.30);
    add(torso, M().makeTranslation(0, 0.42 * s, 0.62 * s));
    const head = new THREE.SphereGeometry(0.13 * s, 10, 8);
    add(head, M().makeTranslation(0, 0.66 * s, 0.82 * s));
  } else if (kind === 'skull') {
    const skull = new THREE.SphereGeometry(0.26 * s, 12, 10);
    skull.scale(1, 1.05, 1.2);
    add(skull, M().makeTranslation(0, 0.36 * s, 0.55 * s));
    const jaw = new THREE.BoxGeometry(0.30 * s, 0.16 * s, 0.28 * s);
    add(jaw, M().makeTranslation(0, 0.16 * s, 0.66 * s));
    for (const sx of [-1, 1]) {
      const eye = new THREE.SphereGeometry(0.08 * s, 8, 6);
      add(eye, M().makeTranslation(sx * 0.11 * s, 0.40 * s, 0.74 * s));
    }
  }
  return parts;
}

// ============================================================
//  メイン：船を組み立てる
// ============================================================
export function buildShip(cfg) {
  const H = HULLS[cfg.hull];
  const gunDef = CANNONS[cfg.cannon];
  const rig = RIGS[cfg.rig];
  const armor = ARMORS[cfg.armor];
  const pal = HULL_COLORS[cfg.colorIdx % HULL_COLORS.length];
  const sailCol = SAIL_COLORS[cfg.sailIdx % SAIL_COLORS.length];
  const flagCol = SAIL_COLORS[cfg.flagIdx % SAIL_COLORS.length];
  const guns = Math.min(cfg.gunsPerSide, H.maxGunsPerSide);

  const S = hullShape(H);
  const L = H.length;
  const group = new THREE.Group();

  // --- マテリアル ------------------------------------------
  const materials = {
    hull: new THREE.MeshStandardMaterial({
      map: TEX.hullTexture(pal.hull),
      roughnessMap: TEX.hullRoughness(),
      roughness: 0.82, metalness: 0.02, envMapIntensity: 0.55,
    }),
    deck: new THREE.MeshStandardMaterial({
      map: TEX.deckTexture('#a97f4f'),
      roughness: 0.86, metalness: 0.0, envMapIntensity: 0.4,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: new THREE.Color(pal.hull).multiplyScalar(0.55),
      roughness: 0.85, metalness: 0.0, envMapIntensity: 0.35,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: pal.trim, roughness: 0.34, metalness: 0.82, envMapIntensity: 1.1,
    }),
    metal: new THREE.MeshStandardMaterial({
      map: TEX.metalTexture(), color: 0x5a5a60,
      roughness: 0.42, metalness: 0.92, envMapIntensity: 1.0,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: 0x0d0b09, roughness: 0.95, metalness: 0.0,
    }),
    rope: new THREE.MeshStandardMaterial({
      color: 0x5c4a31, roughness: 1.0, metalness: 0.0,
    }),
    sail: new THREE.MeshStandardMaterial({
      map: TEX.sailTexture(sailCol.c, 'none', cfg.emblemColor),
      color: 0xffffff, roughness: 0.92, metalness: 0.0,
      side: THREE.DoubleSide, envMapIntensity: 0.5,
    }),
    // 紋章入りの帆はメインマストの主帆だけに使う
    sailE: new THREE.MeshStandardMaterial({
      map: TEX.sailTexture(sailCol.c, cfg.emblem, cfg.emblemColor),
      color: 0xffffff, roughness: 0.92, metalness: 0.0,
      side: THREE.DoubleSide, envMapIntensity: 0.5,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x243a4d, roughness: 0.12, metalness: 0.35,
      emissive: 0x2a1a06, emissiveIntensity: 0.6,
    }),
    mastwood: new THREE.MeshStandardMaterial({
      color: 0x6b512f, roughness: 0.78, metalness: 0.0,
    }),
  };

  // この船専用に生成したテクスチャは破棄してよい印をつける
  materials.sail.map.userData.own = true;
  materials.sailE.map.userData.own = true;

  const B = new Batch();
  const M = () => new THREE.Matrix4();

  // 甲板の高さ（舷牆の高さぶん下げる）
  const bulwark = H.freeboard * 0.52;
  const deckDrop = (t) => bulwark * (1 - 0.35 * smoothstep(0.76, 1.0, t));
  const deckY = (t) => S.sheerY(t) - deckDrop(t);

  // --- 船体 -------------------------------------------------
  B.add(buildHullSurface(H, S), 'hull');
  B.add(buildTransom(H, S), 'hull');
  B.add(buildDeck(H, S, deckDrop), 'deck');
  B.add(buildBand(H, S, 0.78, H.freeboard * 0.16, 0.045), 'wood');
  B.add(buildBand(H, S, 0.92, H.freeboard * 0.10, 0.035), 'trim');
  B.add(buildCapRail(H, S, 0.22), 'wood');

  // 喫水線下の防汚塗装（銅板）
  B.add(buildBand(H, S, 0.28, H.draft * 0.9, 0.01), 'wood');

  // 竜骨・ステム
  {
    const stem = new THREE.BoxGeometry(0.16, H.freeboard * 2.4, 0.30);
    const m = M().makeRotationX(-0.35);
    m.setPosition(0, S.sheerY(0) * 0.35, L * 0.5 - 0.10);
    B.add(stem, 'wood', m);
    const keel = new THREE.BoxGeometry(0.18, 0.32, L * 0.86);
    B.add(keel, 'wood', M().makeTranslation(0, -H.draft + 0.05, -L * 0.03));
  }

  // --- 船尾楼と船室 -----------------------------------------
  {
    const t = 0.90;
    const w = S.halfWidth(t) * 1.72;
    const y = deckY(0.86);
    const cabinH = H.freeboard * 1.05;
    const cab = new THREE.BoxGeometry(w, cabinH, L * 0.17);
    B.add(cab, 'hull', M().makeTranslation(0, y + cabinH / 2, -L * 0.5 + L * 0.135));
    // 屋根
    const roof = new THREE.BoxGeometry(w * 1.06, 0.10, L * 0.185);
    B.add(roof, 'wood', M().makeTranslation(0, y + cabinH + 0.05, -L * 0.5 + L * 0.135));
    // 窓
    const winN = 3;
    for (let i = 0; i < winN; i++) {
      const wx = (i - (winN - 1) / 2) * (w * 0.30);
      const win = new THREE.BoxGeometry(w * 0.20, cabinH * 0.44, 0.06);
      B.add(win, 'glass', M().makeTranslation(wx, y + cabinH * 0.55, -L * 0.5 + L * 0.135 - L * 0.085 - 0.02));
      const fr = new THREE.BoxGeometry(w * 0.235, cabinH * 0.50, 0.04);
      B.add(fr, 'trim', M().makeTranslation(wx, y + cabinH * 0.55, -L * 0.5 + L * 0.135 - L * 0.085 - 0.05));
    }
    // 船尾ランタン
    const lant = new THREE.CylinderGeometry(0.16, 0.20, 0.42, 8);
    B.add(lant, 'glass', M().makeTranslation(0, y + cabinH + 0.34, -L * 0.5 + L * 0.06));
    const cap = new THREE.ConeGeometry(0.24, 0.20, 8);
    B.add(cap, 'trim', M().makeTranslation(0, y + cabinH + 0.62, -L * 0.5 + L * 0.06));
  }

  // --- 舵 ---------------------------------------------------
  {
    const rud = new THREE.BoxGeometry(0.14, H.draft * 1.5, H.length * 0.075);
    const m = M().makeRotationX(0.14);
    m.setPosition(0, -H.draft * 0.42, -L * 0.5 - 0.06);
    B.add(rud, 'wood', m);
  }

  // --- 甲板の造作 -------------------------------------------
  {
    // 昇降口（格子）
    for (const t of [0.42, 0.62]) {
      const y = deckY(t), z = L * 0.5 - t * L;
      const w = S.halfWidth(t) * 0.66;
      B.add(new THREE.BoxGeometry(w, 0.10, w * 0.85), 'dark', M().makeTranslation(0, y + 0.05, z));
      const bars = 5;
      for (let i = 0; i < bars; i++) {
        const x = (i / (bars - 1) - 0.5) * w;
        B.add(new THREE.BoxGeometry(0.05, 0.12, w * 0.85), 'wood', M().makeTranslation(x, y + 0.10, z));
        B.add(new THREE.BoxGeometry(w, 0.12, 0.05), 'wood', M().makeTranslation(0, y + 0.10, z + (i / (bars - 1) - 0.5) * w * 0.85));
      }
      // 縁
      B.add(new THREE.BoxGeometry(w * 1.12, 0.16, 0.09), 'wood', M().makeTranslation(0, y + 0.08, z + w * 0.44));
      B.add(new THREE.BoxGeometry(w * 1.12, 0.16, 0.09), 'wood', M().makeTranslation(0, y + 0.08, z - w * 0.44));
    }
    // キャプスタン
    {
      const t = 0.34, y = deckY(t), z = L * 0.5 - t * L;
      const pts = [];
      for (const [r, h] of [[0.0, 0], [0.24, 0], [0.22, 0.16], [0.15, 0.44], [0.20, 0.52], [0.22, 0.60], [0.0, 0.62]]) {
        pts.push(new THREE.Vector2(Math.max(0.001, r), h));
      }
      B.add(new THREE.LatheGeometry(pts, 12), 'wood', M().makeTranslation(0, y, z));
    }
    // 操舵輪
    {
      const t = 0.80, y = deckY(t), z = L * 0.5 - t * L;
      const post = new THREE.BoxGeometry(0.5, 0.55, 0.16);
      B.add(post, 'wood', M().makeTranslation(0, y + 0.28, z));
      const wheel = new THREE.TorusGeometry(0.36, 0.05, 6, 16);
      B.add(wheel, 'wood', M().makeTranslation(0, y + 0.62, z));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const sp = new THREE.CylinderGeometry(0.026, 0.026, 0.86, 5);
        const m = M().makeRotationZ(a);
        m.setPosition(0, y + 0.62, z);
        B.add(sp, 'wood', m);
      }
    }
    // 樽と積荷
    {
      const seedT = [0.30, 0.52, 0.70];
      for (let i = 0; i < seedT.length; i++) {
        const t = seedT[i], y = deckY(t), z = L * 0.5 - t * L;
        const x = (i % 2 ? 1 : -1) * S.halfWidth(t) * 0.55;
        const bar = new THREE.CylinderGeometry(0.20, 0.20, 0.52, 10);
        B.add(bar, 'wood', M().makeTranslation(x, y + 0.26, z));
        const hoop = new THREE.TorusGeometry(0.205, 0.022, 4, 12);
        hoop.rotateX(Math.PI / 2);
        B.add(hoop.clone(), 'metal', M().makeTranslation(x, y + 0.42, z));
        B.add(hoop, 'metal', M().makeTranslation(x, y + 0.10, z));
      }
    }
    // 錨
    for (const sx of [-1, 1]) {
      const t = 0.13;
      const y = deckY(t) + 0.1, z = L * 0.5 - t * L;
      const x = sx * (S.halfWidth(t) + 0.12);
      const shank = new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6);
      const m = M().makeRotationZ(sx * 0.18);
      m.setPosition(x, y - 0.3, z);
      B.add(shank, 'metal', m);
      const arm = new THREE.TorusGeometry(0.26, 0.05, 5, 12, Math.PI);
      const m2 = M().makeRotationY(sx > 0 ? Math.PI / 2 : -Math.PI / 2);
      m2.multiply(M().makeRotationZ(Math.PI));
      m2.setPosition(x, y - 0.78, z);
      B.add(arm, 'metal', m2);
    }
  }

  // --- 砲門と砲 ---------------------------------------------
  const gunPorts = [];
  {
    const t0 = 0.24, t1 = 0.84;
    const scale = 0.7 + gunDef.caliber * 2.6;
    for (let i = 0; i < guns; i++) {
      const t = guns === 1 ? 0.5 : t0 + (i / (guns - 1)) * (t1 - t0);
      const z = L * 0.5 - t * L;
      const dY = deckY(t);
      const sec = S.section(t, 0.86);
      for (const side of [-1, 1]) {
        const x = side * sec.x;
        // 砲門（暗い開口）
        const portH = 0.42 + gunDef.caliber * 1.3;
        const port = new THREE.BoxGeometry(0.10, portH, portH * 1.12);
        B.add(port, 'dark', M().makeTranslation(side * (sec.x + 0.03), dY + portH * 0.52, z));
        // 砲門の枠
        const fr = new THREE.BoxGeometry(0.05, portH * 1.22, portH * 1.32);
        B.add(fr, 'wood', M().makeTranslation(side * (sec.x + 0.005), dY + portH * 0.52, z));

        // 砲身
        const barrel = cannonBarrel(gunDef.caliber, gunDef.barrelLen);
        const mm = M().makeRotationY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
        const by = dY + portH * 0.52;
        const bx = side * (sec.x - gunDef.barrelLen * 0.42);
        mm.setPosition(bx, by, z);
        B.add(barrel, 'metal', mm);

        // 砲架
        const rotY = M().makeRotationY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
        for (const [g, local] of cannonCarriage(scale)) {
          const final = M().makeTranslation(bx - side * 0.12, by, z);
          final.multiply(rotY);
          final.multiply(local);
          B.add(g, 'wood', final);
        }

        gunPorts.push({
          side,                          // -1 = 左舷, +1 = 右舷
          pos: new THREE.Vector3(side * (sec.x + gunDef.barrelLen * 0.55), by, z),
        });
      }
    }
  }

  // --- マスト・帆・索具 -------------------------------------
  const sailMeshes = [];
  const mastCount = H.masts;
  const mastT = mastCount === 2 ? [0.30, 0.66] : [0.24, 0.48, 0.76];
  const mastRel = mastCount === 2 ? [1.0, 0.82] : [0.86, 1.0, 0.74];
  const baseMastH = L * 0.88 * rig.sailScale;
  const mainMast = mastCount === 2 ? 0 : 1;
  const mastTops = [];

  const shroudPts = [];

  for (let mi = 0; mi < mastCount; mi++) {
    const t = mastT[mi];
    const z = L * 0.5 - t * L;
    const y0 = deckY(t) - 0.2;
    const mh = baseMastH * mastRel[mi];
    const r0 = L * 0.016, r1 = r0 * 0.45;

    // 下檣
    const mast = new THREE.CylinderGeometry(r0 * 0.72, r0, mh * 0.62, 10);
    B.add(mast, 'mastwood', M().makeTranslation(0, y0 + mh * 0.31, z));
    // 上檣
    const top = new THREE.CylinderGeometry(r1, r0 * 0.74, mh * 0.44, 8);
    B.add(top, 'mastwood', M().makeTranslation(0, y0 + mh * 0.62 + mh * 0.21, z));
    // トップ（見張り台）
    const plat = new THREE.CylinderGeometry(r0 * 4.2, r0 * 3.4, 0.10, 12);
    B.add(plat, 'wood', M().makeTranslation(0, y0 + mh * 0.60, z));
    // 檣頭
    const truck = new THREE.SphereGeometry(r1 * 1.5, 8, 6);
    B.add(truck, 'trim', M().makeTranslation(0, y0 + mh * 1.045, z));

    mastTops.push(new THREE.Vector3(0, y0 + mh * 1.02, z));

    // 帆桁と帆（2段）
    // 帆桁ごとに Group（回転軸）を作り、風に合わせて振れる・畳めるようにする。
    // このぶんだけ描画は分かれるが、帆は数枚なので実測でも誤差の範囲。
    const sailW = S.halfBeam * 2.6 * rig.sailScale * (mi === 1 && mastCount === 3 ? 1.08 : 1.0);
    const levels = [
      { y: y0 + mh * 0.56, h: mh * 0.40, w: sailW },
      { y: y0 + mh * 0.94, h: mh * 0.28, w: sailW * 0.74 },
    ];
    levels.forEach((lv, li) => {
      const pivot = new THREE.Group();
      pivot.position.set(0, lv.y, z);
      group.add(pivot);

      const yard = new THREE.CylinderGeometry(r1 * 0.55, r1 * 0.55, lv.w * 1.12, 6);
      yard.rotateZ(Math.PI / 2);
      const yardMesh = new THREE.Mesh(yard, materials.mastwood);
      yardMesh.castShadow = true;
      pivot.add(yardMesh);

      // 上端を帆桁（pivotの原点）に合わせる → scale.y で畳める
      const sg = sailGeometry(lv.w, lv.h, lv.h * 0.16);
      sg.translate(0, -lv.h * 0.5, lv.h * 0.06);
      const sailMesh = new THREE.Mesh(sg, (mi === mainMast && li === 0) ? materials.sailE : materials.sail);
      sailMesh.castShadow = true;
      sailMesh.receiveShadow = true;
      pivot.add(sailMesh);

      // 帆の縁のロープ（畳むと帆桁へ近づく）
      const bolt = new THREE.CylinderGeometry(0.022, 0.022, lv.w, 4);
      bolt.rotateZ(Math.PI / 2);
      const boltMesh = new THREE.Mesh(bolt, materials.rope);
      boltMesh.position.set(0, -lv.h, lv.h * 0.10);
      pivot.add(boltMesh);

      sailMeshes.push({ pivot, sail: sailMesh, foot: boltMesh, h: lv.h, w: lv.w });
    });

    // 静索（シュラウド）
    const anchorY = deckY(t) + bulwark * 0.4;
    const topY = y0 + mh * 0.58;
    const spread = S.halfWidth(t) * 0.92;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const f = (k + 1) / 5;
        const a = new THREE.Vector3(side * spread, anchorY, z + (k - 1.5) * 0.28);
        const b = new THREE.Vector3(side * r0 * 3.0, topY, z);
        shroudPts.push(a, b);
      }
    }
    // 縦静索（ステイ）
    if (mi > 0) {
      const pz = L * 0.5 - mastT[mi - 1] * L;
      shroudPts.push(new THREE.Vector3(0, topY, z), new THREE.Vector3(0, deckY(mastT[mi - 1]) + 1.2, pz));
    }
  }

  // 船首斜檣
  {
    const bl = L * 0.34;
    const bs = new THREE.CylinderGeometry(L * 0.008, L * 0.016, bl, 8);
    const m = M().makeRotationX(Math.PI / 2 - 0.32);
    m.setPosition(0, S.sheerY(0.02) + bl * 0.16, L * 0.5 + bl * 0.42);
    B.add(bs, 'mastwood', m);
    // 船首から最前マストへのステイ
    shroudPts.push(
      new THREE.Vector3(0, S.sheerY(0.02) + bl * 0.32, L * 0.5 + bl * 0.82),
      mastTops[0].clone().setY(mastTops[0].y * 0.72),
    );
  }

  // 索具をまとめて1本のラインに
  const shroudGeo = new THREE.BufferGeometry().setFromPoints(shroudPts);
  const shrouds = new THREE.LineSegments(
    shroudGeo,
    new THREE.LineBasicMaterial({ color: 0x2b2419, transparent: true, opacity: 0.85 })
  );
  group.add(shrouds);

  // --- 船首像 -----------------------------------------------
  if (cfg.figurehead && cfg.figurehead !== 'none') {
    const s = H.beam * 0.42;
    for (const [g, local] of figureheadGeometry(cfg.figurehead, s)) {
      const m = M().makeTranslation(0, S.sheerY(0.03) * 0.62, L * 0.5 - 0.15);
      m.multiply(local);
      B.add(g, 'trim', m);
    }
  }

  // --- 装甲による外観の違い ---------------------------------
  if (cfg.armor === 'heavy') {
    for (let i = 0; i < 6; i++) {
      const t = 0.18 + (i / 5) * 0.66;
      const sec = S.section(t, 0.62);
      const z = L * 0.5 - t * L;
      for (const side of [-1, 1]) {
        const band = new THREE.BoxGeometry(0.07, H.freeboard * 1.5, 0.22);
        B.add(band, 'metal', M().makeTranslation(side * (sec.x + 0.03), sec.y + H.freeboard * 0.3, z));
      }
    }
  }

  // --- 結合してシーンへ -------------------------------------
  const meshes = B.build(materials, group);

  // --- 旗（毎フレーム揺らす）--------------------------------
  const flagMat = new THREE.MeshStandardMaterial({
    map: TEX.flagTexture(flagCol.c, cfg.emblem, cfg.emblemColor),
    side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0,
  });
  flagMat.map.userData.own = true;
  const flagW = L * 0.10, flagH = L * 0.062;
  const flagGeo = new THREE.PlaneGeometry(flagW, flagH, 12, 4);
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.castShadow = true;
  const mt = mastTops[mastCount === 2 ? 0 : 1];
  // 檣頭を軸にした Group に載せて、風下へなびかせる
  const flagPivot = new THREE.Group();
  flagPivot.position.set(0, mt.y - flagH * 0.7, mt.z);
  flag.position.set(flagW * 0.5, 0, 0);
  flagPivot.add(flag);
  group.add(flagPivot);
  flag.userData.base = flagGeo.attributes.position.array.slice();

  // --- 水線の泡（船体まわりの白い縁）------------------------
  const foamRing = makeFoamRing(H, S);
  group.add(foamRing);

  return {
    group, materials, meshes, flag, flagPivot, foamRing,
    gunPorts,
    sailRigs: sailMeshes,
    mastTops,
    deckY, bulwark,
    dims: { length: L, beam: H.beam, draft: H.draft, freeboard: H.freeboard },
    // 船体の当たり判定に使う半径
    hitRadius: Math.max(L * 0.5, H.beam),
  };
}

// 喫水線まわりの泡（薄い板を船体形状に沿って貼る）
function makeFoamRing(H, S) {
  const L = H.length;
  const NS = 40;
  const pos = [], uv = [];
  const P = (t, out, dy) => {
    const p = S.section(t, 0.34);
    return { x: p.x + out, y: dy, z: L * 0.5 - t * L };
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS;
      const a = P(t0, 0.02, 0.06), b = P(t0, 0.55, -0.10);
      const c = P(t1, 0.02, 0.06), d = P(t1, 0.55, -0.10);
      const V = (p) => new THREE.Vector3(side * p.x, p.y, p.z);
      const tri = side > 0 ? [V(a), V(b), V(c), V(b), V(d), V(c)] : [V(a), V(c), V(b), V(b), V(c), V(d)];
      const uvs = side > 0 ? [[0, 0], [0, 1], [1, 0], [0, 1], [1, 1], [1, 0]] : [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]];
      tri.forEach((p, k) => { pos.push(p.x, p.y, p.z); uv.push(uvs[k][0], uvs[k][1]); });
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const m = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.0,
    depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 3;
  return mesh;
}
