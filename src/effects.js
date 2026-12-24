// ============================================================
//  エフェクト（煙・炎・水しぶき・破片・砲弾・航跡）
// ============================================================
import * as THREE from '../vendor/three.module.js';
import * as TEX from './textures.js';

const PARTICLE_VERT = /* glsl */`
attribute float aSize;
attribute vec3  aColor;
attribute float aAlpha;
attribute float aRot;
uniform float uScale;
varying vec3  vCol;
varying float vA;
varying float vR;
varying float vFogDepth;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (uScale / max(0.001, -mv.z));
  gl_Position = projectionMatrix * mv;
  vCol = aColor; vA = aAlpha; vR = aRot; vFogDepth = -mv.z;
}
`;

const PARTICLE_FRAG = /* glsl */`
#include <common>
uniform sampler2D uTex;
uniform vec3  uFogColor;
uniform float uFogDensity;
uniform float uFogMix;
varying vec3  vCol;
varying float vA;
varying float vR;
varying float vFogDepth;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float c = cos(vR), s = sin(vR);
  // 回転で範囲外になった分は端の透明部分にクランプされる（切り欠きを出さない）
  uv = clamp(vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y) + 0.5, 0.0, 1.0);
  vec4 t = texture2D(uTex, uv);
  float a = t.a * vA;
  if (a < 0.004) discard;
  float fd = uFogDensity * vFogDepth;
  float f = 1.0 - exp(-fd * fd);
  vec3 col = vCol * t.rgb;
  col = mix(col, uFogColor, f * uFogMix);
  a *= mix(1.0, 1.0 - f, 1.0 - uFogMix);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

class ParticlePool {
  constructor(max, texture, blending, fogMix = 1) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.rot = new Float32Array(max);

    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.buoy = new Float32Array(max);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    this.uniforms = {
      uTex: { value: texture },
      uScale: { value: 500 },
      uFogColor: { value: new THREE.Color(0x9fc3dd) },
      uFogDensity: { value: 0.0016 },
      uFogMix: { value: fogMix },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending,
    });
    this.geometry = g;
    this.mesh = new THREE.Points(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  spawn(o) {
    let i;
    if (this.count < this.max) { i = this.count++; }
    else { i = (Math.random() * this.max) | 0; }
    const p = o.pos;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    const v = o.vel || ZERO;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    const c = o.color || WHITE;
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.life[i] = 0;
    this.maxLife[i] = o.life ?? 1;
    this.size0[i] = o.size ?? 1;
    this.size1[i] = o.sizeEnd ?? (o.size ?? 1);
    this.alpha0[i] = o.alpha ?? 1;
    this.drag[i] = o.drag ?? 0.6;
    this.grav[i] = o.gravity ?? 0;
    this.buoy[i] = o.buoyancy ?? 0;
    this.rot[i] = o.rot ?? Math.random() * 6.28;
    this.spin[i] = o.spin ?? (Math.random() - 0.5) * 1.2;
    this.size[i] = this.size0[i];
    this.alpha[i] = this.alpha0[i];
  }

  _remove(i) {
    const last = --this.count;
    if (i !== last) {
      for (const a of ['pos', 'col', 'vel']) {
        this[a][i * 3] = this[a][last * 3];
        this[a][i * 3 + 1] = this[a][last * 3 + 1];
        this[a][i * 3 + 2] = this[a][last * 3 + 2];
      }
      for (const a of ['size', 'alpha', 'rot', 'life', 'maxLife', 'size0', 'size1', 'alpha0', 'drag', 'grav', 'spin', 'buoy']) {
        this[a][i] = this[a][last];
      }
    }
  }

  update(dt) {
    for (let i = 0; i < this.count; i++) {
      this.life[i] += dt;
      const t = this.life[i] / this.maxLife[i];
      if (t >= 1) { this._remove(i); i--; continue; }
      const d = Math.exp(-this.drag[i] * dt);
      const i3 = i * 3;
      this.vel[i3] *= d;
      this.vel[i3 + 1] = (this.vel[i3 + 1] + (this.grav[i] + this.buoy[i]) * dt) * d;
      this.vel[i3 + 2] *= d;
      // 浮く粒（煙）は風に流される。抵抗で減速したぶんだけ風速に近づく
      if (this.buoy[i] > 0) {
        const w = 1 - d;
        this.vel[i3] += PWIND.x * w;
        this.vel[i3 + 2] += PWIND.z * w;
      }
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.rot[i] += this.spin[i] * dt;
      this.size[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * t;
      // 出だしで立ち上がり、終盤で消える
      const fade = Math.min(1, t * 8) * (1 - t) * (1 - t);
      this.alpha[i] = this.alpha0[i] * fade * 1.25;
    }
    const g = this.geometry;
    g.setDrawRange(0, this.count);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha', 'aRot']) {
      g.attributes[a].needsUpdate = true;
    }
  }
}

const ZERO = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);

// 煙を流す風（水平成分のみ）
const PWIND = { x: 0, z: 0 };

// ------------------------------------------------------------
//  水面の波紋リング
// ------------------------------------------------------------
function ringTexture() {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, S * 0.24, S / 2, S / 2, S * 0.5);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.78, 'rgba(230,248,255,0.5)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  return t;
}

// ============================================================
export class Effects {
  constructor(scene, ocean) {
    this.scene = scene;
    this.ocean = ocean;

    this.smoke = new ParticlePool(2400, TEX.smokeSprite(), THREE.NormalBlending, 1);
    this.fire = new ParticlePool(900, TEX.glowSprite(), THREE.AdditiveBlending, 0);
    this.spray = new ParticlePool(2600, TEX.dropletSprite(), THREE.NormalBlending, 1);
    this.pools = [this.smoke, this.fire, this.spray];
    for (const p of this.pools) scene.add(p.mesh);

    // 砲弾（インスタンス描画）
    const ballGeo = new THREE.SphereGeometry(1, 10, 8);
    const ballMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.55, metalness: 0.7 });
    this.MAX_BALLS = 220;
    this.ballMesh = new THREE.InstancedMesh(ballGeo, ballMat, this.MAX_BALLS);
    this.ballMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ballMesh.frustumCulled = false;
    this.ballMesh.castShadow = true;
    this.ballMesh.count = 0;
    scene.add(this.ballMesh);

    // 破片
    const debGeo = new THREE.BoxGeometry(1, 1, 1);
    const debMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 });
    this.MAX_DEB = 160;
    this.debMesh = new THREE.InstancedMesh(debGeo, debMat, this.MAX_DEB);
    this.debMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debMesh.frustumCulled = false;
    this.debMesh.castShadow = true;
    this.debMesh.count = 0;
    this.debris = [];
    scene.add(this.debMesh);

    // 波紋リング
    this.MAX_RINGS = 26;
    const rgeo = new THREE.PlaneGeometry(1, 1);
    rgeo.rotateX(-Math.PI / 2);
    const rmat = new THREE.MeshBasicMaterial({
      map: ringTexture(), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 1.0, toneMapped: false,
    });
    this.ringMesh = new THREE.InstancedMesh(rgeo, rmat, this.MAX_RINGS);
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.count = 0;
    this.ringMesh.renderOrder = 5;
    this.rings = [];
    scene.add(this.ringMesh);

    // 閃光用のライト（使い回す）
    this.lights = [];
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0xffb050, 0, 90, 2);
      l.visible = false;
      scene.add(l);
      this.lights.push({ light: l, t: 0, dur: 0, power: 0 });
    }

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  setFog(color, density) {
    for (const p of this.pools) {
      p.uniforms.uFogColor.value.setHex(color);
      p.uniforms.uFogDensity.value = density;
    }
  }

  // 煙の流れる向き（風が吹いていく方位と強さ）
  setWind(dirYaw, speed) {
    PWIND.x = Math.sin(dirYaw) * speed;
    PWIND.z = Math.cos(dirYaw) * speed;
  }

  setViewport(height, fov) {
    const s = (height * 0.5) / Math.tan((fov * Math.PI) / 360);
    for (const p of this.pools) p.uniforms.uScale.value = s;
  }

  flash(pos, power = 1, color = 0xffb050, dur = 0.13) {
    let slot = this.lights.find(l => !l.light.visible);
    if (!slot) slot = this.lights[0];
    slot.light.position.copy(pos);
    slot.light.color.setHex(color);
    slot.light.visible = true;
    slot.t = 0; slot.dur = dur; slot.power = power;
  }

  // --- 発砲 --------------------------------------------------
  muzzle(pos, dir, scale = 1) {
    this.flash(pos.clone().addScaledVector(dir, 1.2), 260 * scale, 0xffc070, 0.11);
    const c = this._c;
    for (let i = 0; i < 9; i++) {
      c.setHSL(0.09 - Math.random() * 0.04, 1.0, 0.34 + Math.random() * 0.24);
      this.fire.spawn({
        pos: pos.clone().addScaledVector(dir, 0.3 + Math.random() * 1.2),
        vel: dir.clone().multiplyScalar(14 + Math.random() * 22)
          .add(rnd3(4.5)).add(new THREE.Vector3(0, 1.5, 0)),
        color: c.clone(),
        size: (0.6 + Math.random() * 1.0) * scale,
        sizeEnd: (2.2 + Math.random() * 1.8) * scale,
        alpha: 0.70, life: 0.10 + Math.random() * 0.14, drag: 4.2,
      });
    }
    for (let i = 0; i < 20; i++) {
      const g = 0.40 + Math.random() * 0.26;
      this.smoke.spawn({
        pos: pos.clone().addScaledVector(dir, Math.random() * 2.6),
        vel: dir.clone().multiplyScalar(4 + Math.random() * 14)
          .add(rnd3(2.8)).add(new THREE.Vector3(0, 1.2 + Math.random() * 1.8, 0)),
        color: new THREE.Color(g, g * 0.985, g * 0.95),
        size: (1.8 + Math.random() * 1.8) * scale,
        sizeEnd: (8.0 + Math.random() * 7.0) * scale,
        alpha: 0.42 + Math.random() * 0.18, life: 2.8 + Math.random() * 3.0,
        drag: 0.95, buoyancy: 0.32, spin: (Math.random() - 0.5) * 0.8,
      });
    }
  }

  // --- 着弾（水） --------------------------------------------
  waterSplash(pos, scale = 1) {
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random();
      this.spray.spawn({
        pos: pos.clone().add(new THREE.Vector3(Math.cos(a) * r * 1.4, 0.2, Math.sin(a) * r * 1.4)),
        vel: new THREE.Vector3(Math.cos(a) * r * (3 + 7 * Math.random()), 9 + Math.random() * 15 * scale, Math.sin(a) * r * (3 + 7 * Math.random())),
        color: new THREE.Color(0.92, 0.97, 1.0),
        size: (0.7 + Math.random() * 1.5) * scale,
        sizeEnd: (1.8 + Math.random() * 2.4) * scale,
        alpha: 0.85, life: 0.85 + Math.random() * 0.7,
        drag: 0.5, gravity: -17,
      });
    }
    // 中心の水柱
    for (let i = 0; i < 8; i++) {
      this.spray.spawn({
        pos: pos.clone().add(rnd3(0.5)),
        vel: new THREE.Vector3(0, 15 + Math.random() * 12, 0).add(rnd3(1.6)),
        color: new THREE.Color(0.95, 0.99, 1.0),
        size: 1.4 * scale, sizeEnd: 4.2 * scale,
        alpha: 0.8, life: 0.9 + Math.random() * 0.4,
        drag: 0.7, gravity: -15,
      });
    }
    this.ring(pos, 2.5 * scale, 16 * scale, 1.1);
  }

  ring(pos, r0, r1, life) {
    if (this.rings.length >= this.MAX_RINGS) this.rings.shift();
    this.rings.push({ pos: pos.clone(), r0, r1, life, t: 0 });
  }

  // --- 着弾（船） --------------------------------------------
  impact(pos, normal, scale = 1) {
    this.flash(pos, 200 * scale, 0xff9040, 0.16);
    const c = this._c;
    for (let i = 0; i < 16; i++) {
      c.setHSL(0.07 - Math.random() * 0.05, 1.0, 0.32 + Math.random() * 0.26);
      this.fire.spawn({
        pos: pos.clone().add(rnd3(0.5)),
        vel: rnd3(11).addScaledVector(normal, 5 + Math.random() * 9).add(new THREE.Vector3(0, 3, 0)),
        color: c.clone(),
        size: (0.6 + Math.random()) * scale, sizeEnd: (2.4 + Math.random() * 2) * scale,
        alpha: 1.0, life: 0.2 + Math.random() * 0.3, drag: 3.0,
      });
    }
    for (let i = 0; i < 12; i++) {
      const g = 0.30 + Math.random() * 0.28;
      this.smoke.spawn({
        pos: pos.clone().add(rnd3(0.6)),
        vel: rnd3(5).addScaledVector(normal, 3).add(new THREE.Vector3(0, 2.6, 0)),
        color: new THREE.Color(g, g * 0.94, g * 0.9),
        size: 1.0 * scale, sizeEnd: (5 + Math.random() * 4) * scale,
        alpha: 0.7, life: 1.6 + Math.random() * 1.4, drag: 1.0, buoyancy: 0.7,
      });
    }
    for (let i = 0; i < 7; i++) this.spawnDebris(pos, normal, scale);
  }

  spawnDebris(pos, normal, scale) {
    if (this.debris.length >= this.MAX_DEB) this.debris.shift();
    this.debris.push({
      pos: pos.clone(),
      vel: rnd3(9).addScaledVector(normal, 4 + Math.random() * 7).add(new THREE.Vector3(0, 5 + Math.random() * 5, 0)),
      rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      spin: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
      size: new THREE.Vector3(0.1 + Math.random() * 0.28, 0.06 + Math.random() * 0.12, 0.4 + Math.random() * 0.9).multiplyScalar(scale),
      t: 0, life: 2.6 + Math.random() * 1.6,
    });
  }

  // --- 大爆発（撃沈） ----------------------------------------
  bigExplosion(pos, scale = 1) {
    this.flash(pos, 900 * scale, 0xffa040, 0.5);
    const c = this._c;
    for (let i = 0; i < 60; i++) {
      c.setHSL(0.08 - Math.random() * 0.06, 1.0, 0.30 + Math.random() * 0.30);
      this.fire.spawn({
        pos: pos.clone().add(rnd3(2.2 * scale)),
        vel: rnd3(16 * scale).add(new THREE.Vector3(0, 9 + Math.random() * 14, 0)),
        color: c.clone(),
        size: (1.6 + Math.random() * 2.4) * scale, sizeEnd: (7 + Math.random() * 6) * scale,
        alpha: 1.0, life: 0.5 + Math.random() * 0.7, drag: 1.6,
      });
    }
    for (let i = 0; i < 46; i++) {
      const g = 0.22 + Math.random() * 0.3;
      this.smoke.spawn({
        pos: pos.clone().add(rnd3(2.5 * scale)),
        vel: rnd3(9 * scale).add(new THREE.Vector3(0, 5 + Math.random() * 8, 0)),
        color: new THREE.Color(g, g * 0.95, g * 0.92),
        size: (2.4 + Math.random() * 2) * scale, sizeEnd: (14 + Math.random() * 12) * scale,
        alpha: 0.75, life: 3.5 + Math.random() * 3.5, drag: 0.8, buoyancy: 0.85,
      });
    }
    for (let i = 0; i < 26; i++) this.spawnDebris(pos, new THREE.Vector3(0, 1, 0), scale * 1.6);
    this.ring(pos, 4 * scale, 42 * scale, 2.0);
  }

  // --- 継続的な被害の煙 --------------------------------------
  damageSmoke(pos, intensity, dt) {
    if (Math.random() > intensity * dt * 22) return;
    const g = 0.16 + Math.random() * 0.24;
    this.smoke.spawn({
      pos: pos.clone().add(rnd3(0.9)),
      vel: rnd3(1.2).add(new THREE.Vector3(0, 2.2 + Math.random() * 2.4, 0)),
      color: new THREE.Color(g, g * 0.95, g * 0.93),
      size: 1.2, sizeEnd: 8 + Math.random() * 6,
      alpha: 0.55, life: 3.0 + Math.random() * 2.5, drag: 0.7, buoyancy: 0.9,
    });
    if (intensity > 0.55 && Math.random() < 0.4) {
      const c = new THREE.Color().setHSL(0.07, 1.0, 0.55);
      this.fire.spawn({
        pos: pos.clone().add(rnd3(0.6)),
        vel: new THREE.Vector3(0, 2.5 + Math.random() * 3, 0).add(rnd3(1)),
        color: c, size: 0.8, sizeEnd: 2.4,
        alpha: 0.85, life: 0.4 + Math.random() * 0.4, drag: 1.5,
      });
    }
  }

  // --- 航跡 --------------------------------------------------
  wake(pos, vel, strength) {
    this.spray.spawn({
      pos: pos.clone().add(rnd3(0.6)),
      vel: vel.clone().multiplyScalar(-0.10).add(rnd3(0.7)).add(new THREE.Vector3(0, 0.4, 0)),
      color: new THREE.Color(0.95, 0.99, 1.0),
      size: 1.0 + Math.random() * 1.4,
      sizeEnd: 5.0 + Math.random() * 5 * strength,
      alpha: 0.24 + 0.3 * strength,
      life: 1.6 + Math.random() * 1.8,
      drag: 1.4, gravity: -0.4,
    });
  }

  bowSpray(pos, dir, strength) {
    for (let i = 0; i < 2; i++) {
      this.spray.spawn({
        pos: pos.clone().add(rnd3(0.7)),
        vel: dir.clone().multiplyScalar(2 + Math.random() * 4 * strength)
          .add(rnd3(2.2)).add(new THREE.Vector3(0, 2.5 + Math.random() * 3 * strength, 0)),
        color: new THREE.Color(0.96, 0.99, 1.0),
        size: 0.5 + Math.random() * 0.7,
        sizeEnd: 2.2 + Math.random() * 2.4,
        alpha: 0.6 * strength + 0.2, life: 0.7 + Math.random() * 0.6,
        drag: 0.9, gravity: -11,
      });
    }
  }

  // --- 更新 --------------------------------------------------
  update(dt) {
    for (const p of this.pools) p.update(dt);

    // ライトの減衰
    for (const s of this.lights) {
      if (!s.light.visible) continue;
      s.t += dt;
      const k = 1 - s.t / s.dur;
      if (k <= 0) { s.light.visible = false; s.light.intensity = 0; continue; }
      s.light.intensity = s.power * k * k;
    }

    // 破片
    const m = this._m, q = this._q, v = this._v, sc = this._s;
    let n = 0;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      d.t += dt;
      if (d.t > d.life) { this.debris.splice(i, 1); i--; continue; }
      d.vel.y -= 19 * dt;
      d.vel.multiplyScalar(Math.exp(-0.35 * dt));
      d.pos.addScaledVector(d.vel, dt);
      d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
      const wh = this.ocean ? this.ocean.heightAt(d.pos.x, d.pos.z) : 0;
      if (d.pos.y < wh) {
        this.waterSplash(new THREE.Vector3(d.pos.x, wh, d.pos.z), 0.28);
        this.debris.splice(i, 1); i--; continue;
      }
      if (n < this.MAX_DEB) {
        q.setFromEuler(d.rot);
        m.compose(d.pos, q, sc.copy(d.size));
        this.debMesh.setMatrixAt(n++, m);
      }
    }
    this.debMesh.count = n;
    if (n > 0) this.debMesh.instanceMatrix.needsUpdate = true;

    // 波紋
    let rn = 0;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      r.t += dt;
      const k = r.t / r.life;
      if (k >= 1) { this.rings.splice(i, 1); i--; continue; }
      const rad = r.r0 + (r.r1 - r.r0) * Math.pow(k, 0.55);
      const wh = this.ocean ? this.ocean.heightAt(r.pos.x, r.pos.z) : 0;
      v.set(r.pos.x, wh + 0.16, r.pos.z);
      q.identity();
      sc.set(rad, 1, rad);
      m.compose(v, q, sc);
      if (rn < this.MAX_RINGS) {
        const f = Math.min(1, (1 - k) * 2.2) * 0.55;
        this.ringMesh.setMatrixAt(rn, m);
        this.ringMesh.setColorAt(rn, this._c.setRGB(f, f, f));
        rn++;
      }
    }
    this.ringMesh.count = rn;
    if (rn > 0) {
      this.ringMesh.instanceMatrix.needsUpdate = true;
      if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    }
  }
}

function rnd3(s) {
  return new THREE.Vector3(
    (Math.random() - 0.5) * 2 * s,
    (Math.random() - 0.5) * 2 * s,
    (Math.random() - 0.5) * 2 * s,
  );
}
