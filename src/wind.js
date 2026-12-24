// ============================================================
//  風
//  ・風向は「風が吹いてくる方位」を yaw と同じ流儀で持つ
//    （forward = (sin yaw, 0, cos yaw) / +X = 右舷 なので、
//     船首から見て正の相対角 = 右舷側から風を受けている）
//  ・船の速度倍率はポイント・オブ・セイル（風上からの角度）で決まる
// ============================================================
import { WIND, pointOfSail } from './config.js';

const TWO_PI = Math.PI * 2;

export function wrapPi(a) {
  a = (a + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

export class Wind {
  constructor() {
    this.base = 0;       // 基準の風向（風上方位）
    this.dir = 0;        // 実際の風向（ゆっくり振れる）
    this.strength = 1;   // 風の効きの鋭さ（天候由来）
    this.t = 0;
  }

  // 天候から風の鋭さを決める
  setWeather(w) {
    this.strength = WIND.strengthBase + ((w?.windSpeed ?? 1) - 1) * WIND.strengthGain;
  }

  // 戦闘開始時などに風向を据え直す
  setDirection(dir) {
    this.base = dir;
    this.dir = dir;
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    let s = 0;
    for (const k of WIND.shift) s += Math.sin(this.t * k.w + k.ph) * k.amp;
    this.dir = this.base + s;
  }

  // 風が吹いていく方位（旗や煙が流れる向き）
  get toDir() { return this.dir + Math.PI; }

  // 船首から見た風上の相対角。0 = 真っ向から風、± が左右舷
  relative(yaw) { return wrapPi(this.dir - yaw); }

  // その針路で走ったときの速度倍率
  efficiency(yaw, rig) {
    const base = pointOfSail(this.relative(yaw));
    const sens = (rig?.windSens ?? 1) * this.strength;
    const e = 1 + (base - 1) * sens;
    return Math.max(WIND.minEff, Math.min(WIND.maxEff, e));
  }

  // 帆桁を風に合わせて振る角度（真追い風で0＝真横、詰め開きで最大）
  braceAngle(yaw, max = 1.15) {
    const rel = this.relative(yaw);
    const mag = Math.min(max, (Math.PI - Math.abs(rel)) * 0.5);
    return Math.sign(rel) * mag;
  }

  // 風位の呼び名（HUD表示用）
  pointName(yaw) {
    const d = Math.abs(this.relative(yaw)) * (180 / Math.PI);
    if (d < 38) return '真 上 り';
    if (d < 68) return '詰 め 開 き';
    if (d < 112) return '横 風';
    if (d < 158) return '追 い 風';
    return '真 追 い 風';
  }
}
