// ============================================================
//  船エンティティ（物理・浮力・戦闘）と砲弾
// ============================================================
import * as THREE from '../vendor/three.module.js';
import { buildShip } from './shipBuilder.js';
import { computeStats, RAKE, AMMO, AMMO_ORDER, DAMAGE } from './config.js';
import { wrapPi } from './wind.js';

export const GRAVITY = 22.0;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();

export class ShipEntity {
  constructor(cfg, scene, ocean, effects, opts = {}) {
    this.cfg = cfg;
    this.stats = computeStats(cfg);
    this.ocean = ocean;
    this.fx = effects;
    this.isPlayer = !!opts.isPlayer;
    this.scale = opts.scale ?? 1;

    const built = buildShip(cfg);
    this.model = built;
    this.group = built.group;
    scene.add(this.group);

    this.pos = new THREE.Vector3(opts.x || 0, 0, opts.z || 0);
    this.yaw = opts.yaw || 0;
    this.speed = 0;
    this.throttle = 0;
    this.rudder = 0;
    this.rudderTarget = 0;

    this.roll = 0; this.pitch = 0;
    this.rollV = 0; this.pitchV = 0;
    this.heel = 0;

    // 風（無ければ倍率1で従来どおり動く）
    this.wind = opts.wind || null;
    this.sailEff = 1;
    this.furl = -1;      // 帆の展開量 0..1（-1 は未初期化＝次の更新で即合わせる）
    this.brace = null;   // 帆桁の振り角

    this.maxHp = this.stats.maxHp * (opts.hpScale ?? 1);
    this.hp = this.maxHp;
    this.damageScale = opts.damageScale ?? 1;
    this.reloadScale = opts.reloadScale ?? 1;
    this.speedScale = opts.speedScale ?? 1;

    // 部位ごとの健全度（船体は hp）。0..1
    this.sys = { sail: 1, rudder: 1 };
    this.ammo = 'round';

    this.leadFactor = opts.leadFactor ?? 1;
    this.reload = { '-1': 0, '1': 0 };
    this.fireQueue = [];
    this.alive = true;
    this.sinking = false;
    this.sinkT = 0;
    this.submersion = 0;

    // 統計
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.damageDealt = 0;
    this.rakeHits = 0;
    this.sailDealt = 0;    // 相手の帆に与えた損害（健全度の合計）
    this.chainHits = 0;

    this._initRigBox();

    this._wakeAcc = 0;
    this._sprayAcc = 0;

    this.forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.updateTransform(0);
  }

  get maxSpeed() { return this.stats.speed * this.speedScale; }
  get ammoDef() { return AMMO[this.ammo]; }
  // 今の弾種での射程と装填時間
  get range() { return this.stats.range * this.ammoDef.range; }
  reloadTime(ammo = this.ammo) { return this.stats.reload * this.reloadScale * AMMO[ammo].reload; }

  // 弾種を替える。装填済みの舷も、半分ほど装填しなおしになる
  setAmmo(id) {
    if (!AMMO[id] || id === this.ammo || !this.alive) return false;
    this.ammo = id;
    const t = this.reloadTime() * DAMAGE.swapReload;
    for (const k of ['-1', '1']) this.reload[k] = Math.max(this.reload[k], t);
    return true;
  }
  cycleAmmo(d = 1) {
    const i = AMMO_ORDER.indexOf(this.ammo);
    return this.setAmmo(AMMO_ORDER[(i + d + AMMO_ORDER.length) % AMMO_ORDER.length]);
  }

  // 帆が裂けると遅く、舵が壊れると曲がらない
  get sailFactor() { return DAMAGE.sailSpeedMin + (1 - DAMAGE.sailSpeedMin) * this.sys.sail; }
  get rudderFactor() { return DAMAGE.rudderTurnMin + (1 - DAMAGE.rudderTurnMin) * this.sys.rudder; }

  // 帆の当たり判定の箱（ローカル座標）と、帆ごとの「裂ける順番」
  _initRigBox() {
    const rigs = this.model.sailRigs || [];
    const B = this.stats.hull.beam;
    if (!rigs.length) { this.rigBox = null; return; }
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity, hw = 0;
    for (const r of rigs) {
      y0 = Math.min(y0, r.pivot.position.y - r.h);
      y1 = Math.max(y1, r.pivot.position.y + 0.3);
      z0 = Math.min(z0, r.pivot.position.z);
      z1 = Math.max(z1, r.pivot.position.z);
      hw = Math.max(hw, (r.w || B) * 0.5);
    }
    this.rigBox = { y0, y1, z0: z0 - B * 0.45, z1: z1 + B * 0.45, hw: hw * 0.9 };
    // 健全度がしきい値を下回った帆から順に裂けて垂れ下がる
    const n = rigs.length;
    const order = rigs.map((_, i) => i).sort(() => Math.random() - 0.5);
    order.forEach((ri, k) => { rigs[ri].tear = 0.15 + 0.7 * (k + 0.5) / n; });
  }
  get hpRatio() { return Math.max(0, this.hp / this.maxHp); }

  setWind(wind) { this.wind = wind; }

  // 今の針路での帆の効き（風がなければ1）
  windEfficiency(yaw = this.yaw) {
    return this.wind ? this.wind.efficiency(yaw, this.stats.rig) : 1;
  }

  // 船体が傷むと浸水で鈍くなる（帆・舵の損傷は sailFactor / rudderFactor）
  get condition() { return 0.55 + 0.45 * this.hpRatio; }

  setThrottle(v) { this.throttle = Math.max(0, Math.min(1, v)); }
  setRudder(v) { this.rudderTarget = Math.max(-1, Math.min(1, v)); }

  aimSolution(target) {
    // 舷側の射界に敵がいるか
    const to = _v1.subVectors(target.pos, this.pos);
    to.y = 0;
    const dist = to.length();
    if (dist < 0.001) return null;
    to.normalize();
    const dotR = to.dot(this.right);
    const side = dotR >= 0 ? 1 : -1;
    const cosAng = Math.abs(dotR);
    const angleOff = Math.acos(Math.min(1, cosAng)) * (180 / Math.PI);
    const inArc = angleOff < 52;
    const inRange = dist <= this.range;
    return { side, dist, angleOff, inArc, inRange, valid: inArc && inRange };
  }

  // 指定距離に届く仰角
  elevationFor(dist) {
    const v = this.stats.gun.muzzle;
    const s = (GRAVITY * dist) / (v * v);
    if (s >= 1) return Math.PI / 4;
    return 0.5 * Math.asin(s);
  }

  canFire(side) { return this.alive && this.reload[side] <= 0; }

  // 斉射（順に少しずつ撃つ）
  fire(side, target, aimError = 0, rangeError = 0) {
    if (!this.canFire(side)) return false;
    this.reload[side] = this.reloadTime();
    const A = this.ammoDef;
    const range = this.range;

    const ports = this.model.gunPorts.filter(p => p.side === side);
    let dist = range;
    let aimPoint = null;

    if (target) {
      const sol = this.aimSolution(target);
      if (sol && sol.side === side && sol.inArc) {
        // 敵の未来位置を読む
        const tof = this._timeOfFlight(Math.min(sol.dist, range));
        const pred = _v2.copy(target.pos).addScaledVector(target.velocity(_v3), tof * (this.leadFactor ?? 1));
        aimPoint = pred.clone();
        dist = Math.min(this.pos.distanceTo(pred), range);
      }
    }
    dist *= 1 + (Math.random() - 0.5) * 2 * rangeError;
    dist = Math.max(12, Math.min(range * 1.05, dist));

    // 鎖弾は帆の高さを通るよう、少し遠くへ落ちる弾道で撃つ
    let maxDist = range * 1.05;
    if (A.aimHigh && target && target.rigBox) {
      const h = target.rigBox.y0 + (target.rigBox.y1 - target.rigBox.y0) * 0.4;
      const th = Math.max(0.04, this.elevationFor(dist));
      dist += h / Math.tan(th);
      maxDist = this.stats.range * 1.1;
    }
    dist = Math.min(maxDist, dist);

    let i = 0;
    for (const p of ports) {
      this.fireQueue.push({
        t: i * 0.055,
        port: p,
        dist,
        aimPoint,
        aimError,
      });
      i++;
    }
    return true;
  }

  _timeOfFlight(dist) {
    const v = this.stats.gun.muzzle;
    const th = this.elevationFor(dist);
    return dist / Math.max(1, v * Math.cos(th));
  }

  velocity(out) {
    return out.copy(this.forward).multiplyScalar(this.speed);
  }

  worldPortPos(port, out) {
    return out.copy(port.pos).applyMatrix4(this.group.matrixWorld);
  }

  // 砲弾が当たった。zone は 'hull'（船体）か 'rig'（帆）
  receiveShot(b, local, zone, worldPos) {
    if (!this.alive) return;
    const A = b.ammo;
    const base = this.stats.hull.baseHp;
    const L = this.stats.hull.length;
    const from = b.owner;

    let rake = 1, hullDmg = 0, rudD = 0;
    if (zone === 'hull') {
      rake = rakeMultiplier(b.vel, this);
      hullDmg = b.damage * A.hull * rake;
      // 舵：船尾付近に当たるか、船尾から縦に貫かれると傷む
      const inStern = local.z < -L * (0.5 - DAMAGE.sternZone) ? 1 : 0;
      const sternRake = rakeAlign(b.vel, this) > 0 ? (rake - 1) / (RAKE.stern - 1) : 0;
      const w = Math.max(inStern, sternRake);
      if (w > 0) rudD = b.damage * A.rudder * w / (base * DAMAGE.rudderPool);
    }
    // 帆：帆に当たれば満額、船体に当たっても索具が少し傷む
    const sailD = b.damage * A.sail * (zone === 'rig' ? 1 : 0.35) / (base * DAMAGE.sailPool);

    const before = { ...this.sys };
    this.sys.sail = Math.max(0, this.sys.sail - sailD);
    this.sys.rudder = Math.max(0, this.sys.rudder - rudD);
    if (from) {
      from.sailDealt += before.sail - this.sys.sail;
      if (A.id === 'chain') from.chainHits++;
    }
    if (this.onSystem) {
      if (before.sail >= DAMAGE.warn && this.sys.sail < DAMAGE.warn) this.onSystem('sail');
      if (before.rudder >= DAMAGE.warn && this.sys.rudder < DAMAGE.warn) this.onSystem('rudder');
    }
    if (zone === 'rig') {
      // 帆に穴が開いた：木片と布くずが散る
      this.fx.impact(worldPos, _v2.set(0, 1, 0), 0.45);
      if (from) from.shotsHit++;
      if (this.onHit) this.onHit(worldPos, 0, 1, 'rig');
      return;
    }
    this.takeDamage(hullDmg, worldPos, from, rake);
  }

  // 帆の高さの箱に入ったか（ローカル座標を返す）
  rigTest(worldPos) {
    const R = this.rigBox;
    if (!R) return null;
    const local = _v1.copy(worldPos);
    this.group.worldToLocal(local);
    if (local.y < R.y0 || local.y > R.y1) return null;
    if (local.z < R.z0 || local.z > R.z1) return null;
    if (Math.abs(local.x) > R.hw) return null;
    return local;
  }

  takeDamage(amount, worldPos, from, rake = 1) {
    if (!this.alive) return;
    this.hp -= amount;
    const n = _v1.subVectors(worldPos, this.pos).setY(0.4).normalize();
    this.fx.impact(worldPos, n, (0.7 + this.stats.hull.beam * 0.09) * (rake > RAKE.notify ? 1.6 : 1));
    if (from) {
      from.shotsHit++;
      from.damageDealt += Math.min(amount, this.hp + amount);
      if (rake >= RAKE.notify) from.rakeHits++;
    }
    if (this.onHit) this.onHit(worldPos, amount, rake);
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.sinking = true;
      this.sinkT = 0;
      this.fx.bigExplosion(
        _v2.copy(this.pos).setY(this.pos.y + this.stats.hull.freeboard),
        0.8 + this.stats.hull.length * 0.045
      );
    }
  }

  update(dt, projectiles) {
    // --- 発砲キュー ---
    for (let i = 0; i < this.fireQueue.length; i++) {
      const q = this.fireQueue[i];
      q.t -= dt;
      if (q.t > 0) continue;
      this._shoot(q, projectiles);
      this.fireQueue.splice(i, 1); i--;
    }
    this.reload['1'] = Math.max(0, this.reload['1'] - dt);
    this.reload['-1'] = Math.max(0, this.reload['-1'] - dt);

    // 応急修理：帆と舵は少しずつ直る
    if (this.alive) {
      this.sys.sail = Math.min(1, this.sys.sail + DAMAGE.repairSail * dt);
      this.sys.rudder = Math.min(1, this.sys.rudder + DAMAGE.repairRudder * dt);
    }

    this._updateRig(dt);

    if (this.sinking) { this._updateSinking(dt); return; }
    if (!this.alive) return;

    // --- 操縦 ---
    const rSpeed = 3.2;
    this.rudder += (this.rudderTarget - this.rudder) * Math.min(1, rSpeed * dt);

    // 風位で帆の効きが変わる（風上に立てるとほとんど進めない）
    this.sailEff = this.windEfficiency();
    const target = this.maxSpeed * this.throttle * this.condition * this.sailEff * this.sailFactor;
    const a = this.stats.accel * (target > this.speed ? 1 : 2.1);
    this.speed += (target - this.speed) * Math.min(1, a * dt * 1.6);

    // 速度が乗っていないと舵が効かない
    const way = Math.min(1, Math.abs(this.speed) / (this.maxSpeed * 0.42));
    const turnRate = this.stats.turn * this.rudder * way * this.condition * this.rudderFactor;
    this.yaw += turnRate * dt;

    this.forward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.pos.addScaledVector(this.forward, this.speed * dt);

    // 旋回による傾き＋風下へ押される傾き
    const heelTarget = -turnRate * this.speed * 0.055 + this._windHeel();
    this.heel += (heelTarget - this.heel) * Math.min(1, 2.4 * dt);

    this.updateTransform(dt);
    this._emitWake(dt);

    // 損傷煙
    if (this.hpRatio < 0.65) {
      const inten = (0.65 - this.hpRatio) / 0.65;
      const p = _v1.copy(this.pos);
      p.y += this.stats.hull.freeboard * 1.2;
      p.addScaledVector(this.forward, (Math.random() - 0.5) * this.stats.hull.length * 0.5);
      this.fx.damageSmoke(p, inten, dt);
    }
  }

  // 風を受けて風下側へ倒れる（帆を畳んでいれば起き上がる）
  _windHeel() {
    if (!this.wind) return 0;
    const rel = this.wind.relative(this.yaw);
    const spread = Math.max(0, this.furl) * this.stats.rig.sailScale;
    return Math.sin(rel) * 0.085 * spread * this.wind.strength;
  }

  // 帆を速力ノッチに合わせて展開／畳み、帆桁を風に合わせて振る
  _updateRig(dt) {
    const rigs = this.model.sailRigs;
    if (!rigs || !rigs.length) return;

    // 停船＝帆桁に畳んだ状態、全速＝全開
    const th = this.alive ? this.throttle : 0;
    const wantFurl = 0.12 + 0.88 * th;
    if (this.furl < 0) this.furl = wantFurl;
    else this.furl += (wantFurl - this.furl) * Math.min(1, 1.7 * dt);

    const wantBrace = this.wind ? this.wind.braceAngle(this.yaw) : 0;
    if (this.brace === null) this.brace = wantBrace;
    else this.brace += wrapPi(wantBrace - this.brace) * Math.min(1, 1.9 * dt);

    for (const r of rigs) {
      // 裂けた帆は垂れ下がって、風を受けなくなる
      const torn = r.tear !== undefined && this.sys.sail < r.tear;
      r.drop = (r.drop ?? 1) + ((torn ? 0.22 : 1) - (r.drop ?? 1)) * Math.min(1, 3 * dt);
      const f = this.furl * r.drop;
      r.pivot.rotation.y = this.brace * (torn ? 0.4 : 1);
      r.sail.scale.y = f;
      r.foot.position.y = -r.h * f;
    }
  }

  _shoot(q, projectiles) {
    const wp = this.worldPortPos(q.port, new THREE.Vector3());
    // 砲身の向き（舷の外向き）
    const dir = _v1.copy(this.right).multiplyScalar(q.port.side);
    dir.y = 0; dir.normalize();

    let yawDir = dir.clone();
    if (q.aimPoint) {
      const to = _v2.subVectors(q.aimPoint, wp).setY(0).normalize();
      // 射界内なら狙った方向へ（ただし舷の向きから大きくは外さない）
      const ang = Math.acos(Math.max(-1, Math.min(1, to.dot(dir))));
      if (ang < 1.0) yawDir = to;
    }

    const A = this.ammoDef;
    const err = (q.aimError + this.stats.gun.spread + A.spread * 0.4 + this._swayError()) * (Math.PI / 180);
    const jitter = (Math.random() + Math.random() - 1) * err;
    yawDir.applyAxisAngle(UP, jitter);

    const th0 = this.elevationFor(q.dist);
    const v = this.stats.gun.muzzle;
    // 散弾は1門から何発もばらまく
    const spreadRad = A.spread * (Math.PI / 180);
    for (let k = 0; k < A.pellets; k++) {
      const d = yawDir.clone();
      let th = th0;
      if (A.pellets > 1) {
        d.applyAxisAngle(UP, (Math.random() + Math.random() - 1) * spreadRad);
        th += (Math.random() + Math.random() - 1) * spreadRad * 0.5;
      }
      const vel = new THREE.Vector3(
        d.x * Math.cos(th) * v,
        Math.sin(th) * v,
        d.z * Math.cos(th) * v
      );
      // 自艦の速度を加算
      vel.addScaledVector(this.forward, this.speed * 0.55);
      projectiles.spawn(wp, vel, this.stats.gun.damage * this.damageScale, this, this.stats.gun.caliber, A);
      this.shotsFired++;
    }
    this.fx.muzzle(wp, yawDir, 0.7 + this.stats.gun.caliber * 3.4);
    if (this.onShot) this.onShot(wp, this.stats.gun.caliber);
  }

  // 波で船が揺れているぶん、狙いがぶれる
  _swayError() {
    return Math.abs(this.roll) * 26 + Math.abs(this.pitch) * 18;
  }

  updateTransform(dt) {
    const O = this.ocean;
    const L = this.stats.hull.length, Bm = this.stats.hull.beam;
    const c = Math.sin(this.yaw), s = Math.cos(this.yaw);
    const fx = c, fz = s;
    const rx = s, rz = -c;

    const px = this.pos.x, pz = this.pos.z;
    const d = L * 0.34, b = Bm * 0.5;
    const hC = O.heightAt(px, pz);
    const hF = O.heightAt(px + fx * d, pz + fz * d);
    const hA = O.heightAt(px - fx * d, pz - fz * d);
    const hR = O.heightAt(px + rx * b, pz + rz * b);
    const hL = O.heightAt(px - rx * b, pz - rz * b);

    const pitchT = Math.atan2(hA - hF, d * 2) * 0.85;
    const rollT = Math.atan2(hR - hL, b * 2) * 0.75;

    // ばね・ダンパで追従（船の慣性）
    const k = 26, damp = 7.5;
    if (dt > 0) {
      this.pitchV += (pitchT - this.pitch) * k * dt - this.pitchV * damp * dt;
      this.rollV += (rollT - this.roll) * k * dt - this.rollV * damp * dt;
      this.pitch += this.pitchV * dt;
      this.roll += this.rollV * dt;
    } else {
      this.pitch = pitchT; this.roll = rollT;
    }

    this.pos.y = (hC + hF + hA) / 3 - this.stats.hull.draft * 0.07 - this.submersion;
    this.group.position.copy(this.pos);
    this.group.rotation.set(this.pitch, this.yaw, this.roll + this.heel, 'YXZ');
    this.group.updateMatrixWorld(true);

    // 旗をはためかせる（風下へなびく）
    const f = this.model.flag;
    if (f) {
      const fp = this.model.flagPivot;
      if (fp && this.wind) fp.rotation.y = wrapPi(this.wind.toDir - this.yaw) - Math.PI / 2;
      const base = f.userData.base;
      const p = f.geometry.attributes.position;
      const t = performance.now() * 0.004;
      const wind = (this.wind ? 0.5 + this.wind.strength * 0.9 : 0.6)
        + Math.min(1.2, Math.abs(this.speed) * 0.06);
      for (let i = 0; i < p.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const u = x / (this.stats.hull.length * 0.10) + 0.5;
        p.setZ(i, Math.sin(t * 3 + u * 5.5) * 0.10 * u * wind * this.stats.hull.length * 0.1);
        p.setY(i, y + Math.sin(t * 2.4 + u * 3.4) * 0.03 * u * this.stats.hull.length * 0.1);
      }
      p.needsUpdate = true;
      f.geometry.computeVertexNormals();
    }

    // 水線の泡
    const fr = this.model.foamRing;
    if (fr) {
      const sp = Math.min(1, Math.abs(this.speed) / Math.max(1, this.maxSpeed));
      fr.material.opacity = 0.18 + sp * 0.5;
    }
  }

  _emitWake(dt) {
    const sp = Math.abs(this.speed);
    const rel = Math.min(1, sp / Math.max(1, this.maxSpeed));
    if (rel < 0.06) return;
    const L = this.stats.hull.length, Bm = this.stats.hull.beam;

    this._wakeAcc += dt * (6 + rel * 34);
    while (this._wakeAcc >= 1) {
      this._wakeAcc -= 1;
      const sideOff = (Math.random() - 0.5) * Bm * 1.5;
      const p = _v1.copy(this.pos)
        .addScaledVector(this.forward, -L * (0.45 + Math.random() * 0.35))
        .addScaledVector(this.right, sideOff);
      p.y = this.ocean.heightAt(p.x, p.z) + 0.06;
      this.fx.wake(p, _v2.copy(this.forward).multiplyScalar(this.speed), rel);
    }

    this._sprayAcc += dt * (rel * rel * 26);
    while (this._sprayAcc >= 1) {
      this._sprayAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const p = _v1.copy(this.pos)
        .addScaledVector(this.forward, L * 0.40)
        .addScaledVector(this.right, side * Bm * 0.42);
      p.y = this.ocean.heightAt(p.x, p.z) + 0.15;
      const d = _v2.copy(this.right).multiplyScalar(side * 0.7).addScaledVector(this.forward, 0.5);
      this.fx.bowSpray(p, d.normalize(), rel);
    }
  }

  _updateSinking(dt) {
    this.sinkT += dt;
    const t = this.sinkT;
    this.submersion = Math.min(this.stats.hull.draft * 2.6 + 8, Math.pow(t / 5.5, 2.2) * 14);
    if (this.sinkSide === undefined) this.sinkSide = Math.random() < 0.5 ? -0.72 : 0.72;
    this.heel += (0 - this.heel) * Math.min(1, 1.5 * dt);
    this.roll += (this.sinkSide - this.roll) * Math.min(1, 0.5 * dt);
    this.pitch += (-0.30 - this.pitch) * Math.min(1, 0.35 * dt);
    this.speed *= Math.exp(-0.9 * dt);
    this.pos.addScaledVector(this.forward, this.speed * dt);

    const hC = this.ocean.heightAt(this.pos.x, this.pos.z);
    this.pos.y = hC - this.submersion;
    this.group.position.copy(this.pos);
    this.group.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.group.updateMatrixWorld(true);

    // 沈みながら煙と泡
    if (t < 9) {
      const p = _v1.copy(this.pos);
      p.y = hC + 0.5;
      p.x += (Math.random() - 0.5) * this.stats.hull.length * 0.7;
      p.z += (Math.random() - 0.5) * this.stats.hull.length * 0.7;
      this.fx.damageSmoke(p, 0.9, dt);
      if (Math.random() < dt * 14) {
        this.fx.spray.spawn({
          pos: p.clone(),
          vel: new THREE.Vector3((Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2),
          color: new THREE.Color(0.9, 0.97, 1.0),
          size: 0.8, sizeEnd: 3.2, alpha: 0.6, life: 1.2, drag: 1.2, gravity: -4,
        });
      }
    }
    if (t > 14) this.group.visible = false;
  }

  // 砲弾との当たり判定（ローカル空間の箱）
  hitTest(worldPos) {
    const local = _v1.copy(worldPos);
    this.group.worldToLocal(local);
    const L = this.stats.hull.length, Bm = this.stats.hull.beam;
    if (Math.abs(local.z) > L * 0.5) return null;
    const taper = 1 - Math.pow(Math.abs(local.z) / (L * 0.5), 2.6) * 0.75;
    if (Math.abs(local.x) > Bm * 0.55 * taper) return null;
    if (local.y < -this.stats.hull.draft * 0.9 || local.y > this.stats.hull.freeboard * 2.4) return null;
    return local;
  }

  dispose(scene) {
    scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) {
          if (m.map && m.map.userData && m.map.userData.own) m.map.dispose();
          m.dispose();
        }
      }
    });
  }
}

const UP = new THREE.Vector3(0, 1, 0);

// ============================================================
//  レイキング（縦射）の威力倍率
//  砲弾の進行方向が相手の船体軸に沿うほど、船内を長く貫くので効く。
//  船尾から入ると舵・士官室・砲列の背中をまとめて抜けるので最も痛い。
// ============================================================
// 砲弾の水平進行方向と船首方向の内積（+1＝船尾から、-1＝船首から）
function rakeAlign(vel, ship) {
  const len = Math.hypot(vel.x, vel.z);
  if (len < 1e-4) return 0;
  return (vel.x * ship.forward.x + vel.z * ship.forward.z) / len;
}

export function rakeMultiplier(vel, ship) {
  const align = rakeAlign(vel, ship);
  const a = Math.abs(align);
  if (a <= RAKE.cosMin) return 1;
  const t = (a - RAKE.cosMin) / (1 - RAKE.cosMin);
  // align > 0 ＝ 弾が船と同じ向きに飛んでいる ＝ 船尾から突っ込んでいる
  const peak = align > 0 ? RAKE.stern : RAKE.bow;
  return 1 + t * (peak - 1);
}

// ============================================================
//  砲弾
// ============================================================
export class Projectiles {
  constructor(effects, ocean) {
    this.fx = effects;
    this.ocean = ocean;
    this.list = [];
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
  }

  spawn(pos, vel, damage, owner, caliber, ammo = AMMO.round) {
    this.list.push({
      pos: pos.clone(),
      vel: vel.clone(),
      damage, owner, ammo,
      r: Math.max(0.06, caliber * 0.85 * ammo.size),
      t: 0,
      trail: 0,
    });
  }

  update(dt, ships) {
    const fx = this.fx;
    let n = 0;
    const mesh = fx.ballMesh;
    for (let i = 0; i < this.list.length; i++) {
      const b = this.list[i];
      b.t += dt;
      b.vel.y -= GRAVITY * dt;
      // 空気抵抗
      b.vel.multiplyScalar(Math.exp(-0.055 * dt));

      const steps = 3;
      const sdt = dt / steps;
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        b.pos.addScaledVector(b.vel, sdt);

        for (const sh of ships) {
          if (sh === b.owner || !sh.alive) continue;
          let zone = 'hull';
          let local = sh.hitTest(b.pos);
          if (!local) { zone = 'rig'; local = sh.rigTest(b.pos); }
          if (local) {
            sh.receiveShot(b, { z: local.z }, zone, b.pos.clone());
            dead = true;
            break;
          }
        }
        if (dead) break;

        const wh = this.ocean.heightAt(b.pos.x, b.pos.z);
        if (b.pos.y <= wh) {
          const sp = new THREE.Vector3(b.pos.x, wh, b.pos.z);
          fx.waterSplash(sp, 0.5 + b.r * 2.2);
          if (this.onSplash) this.onSplash(sp);
          dead = true;
        }
      }

      if (b.t > 14) dead = true;
      if (dead) { this.list.splice(i, 1); i--; continue; }

      // 弾道の薄い煙
      b.trail += dt;
      if (b.trail > 0.045) {
        b.trail = 0;
        fx.smoke.spawn({
          pos: b.pos.clone(),
          vel: new THREE.Vector3(0, 0.5, 0),
          color: new THREE.Color(0.66, 0.66, 0.64),
          size: 0.28, sizeEnd: 1.5, alpha: 0.16, life: 0.55, drag: 1.4, buoyancy: 0.4,
        });
      }

      if (n < fx.MAX_BALLS) {
        this._s.setScalar(b.r);
        this._m.compose(b.pos, this._q, this._s);
        mesh.setMatrixAt(n++, this._m);
      }
    }
    mesh.count = n;
    if (n > 0) mesh.instanceMatrix.needsUpdate = true;
  }

  clear() { this.list.length = 0; this.fx.ballMesh.count = 0; }
}
