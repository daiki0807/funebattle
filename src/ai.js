// ============================================================
//  CPU艦長のAI
//  「舷を向けて撃つ」帆船戦の定石を難易度に応じた精度で実行する
// ============================================================
import * as THREE from '../vendor/three.module.js';
import { AMMO } from './config.js';

const TWO_PI = Math.PI * 2;
function wrapPi(a) {
  a = (a + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

// 風の読みの上手さ（難易度別）
const WIND_SKILL = { easy: 0, normal: 0.5, hard: 1.0 };

export class Captain {
  constructor(ship, target, diff, arenaR, wind = null) {
    this.ship = ship;
    this.target = target;
    this.diff = diff;
    this.arenaR = arenaR;
    this.wind = wind;
    this.windSkill = WIND_SKILL[diff.id] ?? 0.5;

    this.thinkT = 0;
    this.desiredYaw = ship.yaw;
    this.desiredThrottle = 1;
    this.preferSide = 1;
    this.wobble = 0;
    this.wobbleT = 0;

    // 得意な交戦距離（射程の何割で戦うか）
    const r = ship.stats.range;
    this.preferred = r * (ship.cfg.cannon === 'carronade' ? 0.42 : 0.62);
    this.minRange = r * 0.20;
    this.ammoT = 0;   // 弾種を替えてからの時間（替えすぎ防止）
  }

  // 弾種の選び方
  //  よわい：実弾だけ
  //  ふつう：至近距離は散弾。相手のほうが速ければ鎖弾で足を止める
  //  つよい：散弾に加え、相手が元気なうちは鎖弾で帆を裂いてから仕留めにかかる
  _chooseAmmo(dist) {
    const me = this.ship, foe = this.target;
    if (this.diff.id === 'easy') return 'round';
    const R = me.stats.range;
    // 至近距離が得意な船（カロネード）は、散弾の届く距離ぎりぎりから使う
    const grapeK = me.cfg.cannon === 'carronade' ? 1.05 : 0.85;
    if (dist < R * AMMO.grape.range * grapeK) return 'grape';
    if (dist < R * AMMO.chain.range * 0.92) {
      const faster = foe.maxSpeed * foe.sailFactor > me.maxSpeed * me.sailFactor * 1.05;
      if (this.diff.id === 'hard') {
        if (foe.sys.sail > 0.5 && foe.hpRatio > 0.45) return 'chain';
      } else if (faster && foe.sys.sail > 0.65) return 'chain';
    }
    return 'round';
  }

  update(dt) {
    const me = this.ship, foe = this.target;
    if (!me.alive) return;

    this.ammoT += dt;
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = this.diff.reactTime * (0.7 + Math.random() * 0.6);
      this._think();
    }

    // ふらつき（弱いほど大きい）
    this.wobbleT -= dt;
    if (this.wobbleT <= 0) {
      this.wobbleT = 0.6 + Math.random() * 1.4;
      this.wobble = (Math.random() - 0.5) * (this.diff.aimError * 0.055);
    }

    // 舵を desiredYaw に向ける
    const diffYaw = wrapPi(this.desiredYaw + this.wobble - me.yaw);
    const gain = 2.0;
    me.setRudder(Math.max(-1, Math.min(1, diffYaw * gain)));
    me.setThrottle(this.desiredThrottle);

    // 発砲判断
    if (foe.alive) {
      for (const side of [1, -1]) {
        if (!me.canFire(side)) continue;
        const sol = me.aimSolution(foe);
        if (!sol || sol.side !== side) continue;
        if (!sol.valid) continue;
        // 正対しているほど撃つ（角度が浅いと当たらない）
        const quality = 1 - sol.angleOff / 52;
        const chance = this.diff.fireDiscipline * (0.35 + quality * 0.85);
        if (Math.random() < chance) {
          me.leadFactor = this.diff.lead;
          me.fire(side, foe, this.diff.aimError, this.diff.rangeError);
        }
      }
    }
  }

  _think() {
    const me = this.ship, foe = this.target;
    const dx = foe.pos.x - me.pos.x;
    const dz = foe.pos.z - me.pos.z;
    const dist = Math.hypot(dx, dz);
    const angToFoe = Math.atan2(dx, dz);

    // 弾種の切りかえ（装填しなおしになるので、数秒に1回まで）
    if (foe.alive && this.ammoT > 6) {
      const want = this._chooseAmmo(dist);
      if (want !== me.ammo && me.setAmmo(want)) this.ammoT = 0;
    }

    // 撃てる舷を選ぶ
    const rl = me.reload['-1'], rr = me.reload['1'];
    let side;
    if (rr <= 0 && rl <= 0) {
      if (this.windSkill >= 1) {
        // 上手い艦長は、相手の船尾側へ回り込む方向に旋回する（縦射を狙う）
        // 自分が相手から見てどちらの舷にいるかで、回る向きが決まる
        const bearing = wrapPi(Math.atan2(-dx, -dz) - foe.yaw);
        side = bearing >= 0 ? 1 : -1;
      } else {
        // どちらも装填済み → 今の向きに近い方
        const dotR = (dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw));
        side = dotR >= 0 ? 1 : -1;
      }
    } else if (rr <= 0) side = 1;
    else if (rl <= 0) side = -1;
    else side = rr <= rl ? 1 : -1;
    this.preferSide = side;

    // 距離の補正：遠ければ内側へ切り込み、近ければ離す
    let corr = (this.preferred - dist) / this.preferred;
    corr = Math.max(-0.62, Math.min(0.62, corr));
    if (dist < this.minRange) corr = 0.8;   // 近すぎ：全力で離れる

    let yaw = angToFoe - side * (Math.PI / 2) * (1 + corr);

    // 相手が沈んでいたら流す
    if (!foe.alive) {
      yaw = angToFoe + Math.PI * 0.5;
      this.desiredThrottle = 0.5;
      this.desiredYaw = yaw;
      return;
    }

    // 風を読む：理想の針路の周りを何通りか試し、帆の効きが良い方へ寄せる。
    // 上手い艦長ほど、多少まわり道でも走れる針路を選ぶ。
    if (this.windSkill > 0 && this.wind) {
      const rig = me.stats.rig;
      const gain = 0.6 + 0.9 * this.windSkill;        // 速さをどれだけ重く見るか
      const cost = 0.55 + (1 - this.windSkill) * 1.1; // 理想針路から外れる痛み
      let best = yaw, bestScore = -Infinity;
      for (const d of [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9]) {
        const cand = yaw + d;
        const score = this.wind.efficiency(cand, rig) * gain - Math.abs(d) * cost;
        if (score > bestScore) { bestScore = score; best = cand; }
      }
      yaw = best;
    }

    // 場外に出ないように中心へ寄せる
    const rFromCenter = Math.hypot(me.pos.x, me.pos.z);
    if (rFromCenter > this.arenaR * 0.72) {
      const toCenter = Math.atan2(-me.pos.x, -me.pos.z);
      const over = Math.min(1, (rFromCenter - this.arenaR * 0.72) / (this.arenaR * 0.28));
      const d = wrapPi(toCenter - yaw);
      yaw += d * over * 0.9;
    }

    this.desiredYaw = yaw;

    // 速度：狙いを安定させたい局面では少し落とす
    const turnNeed = Math.abs(wrapPi(yaw - me.yaw));
    let th = 1.0;
    if (dist < this.preferred * 1.25 && turnNeed < 0.4) {
      th = this.diff.id === 'hard' ? 0.72 : 0.85;
    }
    if (dist > this.preferred * 2.0) th = 1.0;
    if (this.diff.id === 'easy') th *= 0.78 + Math.random() * 0.2;
    this.desiredThrottle = th;
  }
}
