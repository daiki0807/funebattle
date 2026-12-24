// ============================================================
//  船バトル — メイン
// ============================================================
import * as THREE from '../vendor/three.module.js';
import { Sky } from './sky.js';
import { Ocean, makeFarSea } from './ocean.js';
import { Effects } from './effects.js';
import { ShipEntity, Projectiles } from './entities.js';
import { Captain } from './ai.js';
import { Wind } from './wind.js';
import { Editor, Hud, buildSetupCards, showResult, EMBLEM_COLORS } from './ui.js';
import * as SFX from './audio.js';
import {
  DIFFICULTIES, WEATHERS, HULLS, CANNONS, RIGS, ARMORS,
  HULL_COLORS, SAIL_COLORS, EMBLEMS, FIGUREHEADS,
  defaultShip, cpuShip, sanitize, computeStats, RAKE,
} from './config.js';

const $ = (s) => document.querySelector(s);
const ARENA_R = 430;
const SAVE_KEY = 'funebattle.ship.v1';

const OCEAN_PALETTE = {
  clear: [0x0c3f5c, 0x35a8bc, 0xf2fafc],
  sunset: [0x1b2340, 0x9c6455, 0xffe6cf],
  storm: [0x101c24, 0x3c5763, 0xe3ecf0],
};

class Game {
  constructor() {
    this.state = 'boot';
    this.clock = new THREE.Clock();
    this.setup = { difficulty: 'normal', weather: 'clear' };
    this.cfg = this.loadShip();

    // 風。造船所やタイトルでも帆を風に合わせたいので最初から持たせる
    this.wind = new Wind();
    this.wind.setDirection(2.4);

    this.initRenderer();
    this.initScene();
    this.initInput();
    this.initUI();

    this.projectiles = new Projectiles(this.fx, this.ocean);
    this.projectiles.onSplash = (p) => SFX.splash(p.distanceTo(this.camera.position), 1);

    this.frameTimes = [];
    this.quality = 1;

    window.addEventListener('resize', () => this.resize());
    this.resize();

    this.renderer.setAnimationLoop(() => this.tick());

    // 最初のフレームを描いてから読み込み画面を消す
    setTimeout(() => {
      $('#loading').classList.add('done');
      setTimeout(() => { $('#loading').style.display = 'none'; }, 700);
      this.toTitle();
    }, 380);
  }

  // ----------------------------------------------------------
  initRenderer() {
    const canvas = $('#c');
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 26000);
    this.camera.position.set(0, 24, 60);

    this.sky = new Sky();
    this.scene.add(this.sky.mesh);

    this.ocean = new Ocean(1);
    this.scene.add(this.ocean.mesh);
    this.farSea = makeFarSea();
    this.scene.add(this.farSea);

    this.sun = new THREE.DirectionalLight(0xfff3dd, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.14;
    this._shadowExt = 70;
    this.setShadowExtent(70);
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    this.hemi = new THREE.HemisphereLight(0xbcd8f0, 0x2a4048, 0.6);
    this.scene.add(this.hemi);

    this.fx = new Effects(this.scene, this.ocean);

    // 照準リング
    this.targetRing = new THREE.Mesh(
      ringGeo(1.0, 1.14),
      new THREE.MeshBasicMaterial({
        color: 0x63c98a, transparent: true, opacity: 0.85,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.targetRing.visible = false;
    this.targetRing.renderOrder = 6;
    this.scene.add(this.targetRing);

    // 射程リング
    this.rangeRing = new THREE.Mesh(
      ringGeo(1.0, 1.008),
      new THREE.MeshBasicMaterial({
        color: 0x9fd6cf, transparent: true, opacity: 0.28,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.rangeRing.visible = false;
    this.rangeRing.renderOrder = 6;
    this.scene.add(this.rangeRing);

    // 戦域の境界
    this.boundary = makeBoundary(ARENA_R);
    this.boundary.visible = false;
    this.scene.add(this.boundary);

    this.applyWeather(WEATHERS[this.setup.weather]);

    // カメラ制御の状態
    this.cam = {
      mode: 0,                    // 0:追尾 1:上空 2:自由
      theta: 0, phi: 0.26,
      zoom: 1, idle: 0,
      pos: new THREE.Vector3(0, 30, 80),
      look: new THREE.Vector3(),
      dragging: false,
    };
  }

  setShadowExtent(s) {
    const c = this.sun.shadow.camera;
    c.left = -s; c.right = s; c.top = s; c.bottom = -s;
    c.updateProjectionMatrix();
  }

  applyWeather(w) {
    this.weather = w;
    this.wind.setWeather(w);
    this.ocean.setWindDir(this.wind.base);   // うねりを風下へ揃える
    this.fx.setWind(this.wind.toDir, 3.2 * w.windSpeed);
    this.sky.apply(w);
    const dir = new THREE.Vector3(...w.sunDir).normalize();
    this.sun.position.copy(dir).multiplyScalar(180);
    this.sun.color.setHex(w.sunColor);
    this.sun.intensity = w.sunIntensity;
    this.hemi.intensity = w.ambient;
    this.renderer.toneMappingExposure = w.exposure;

    this.scene.fog = new THREE.FogExp2(w.fogColor, w.fogDensity);
    this.fx.setFog(w.fogColor, w.fogDensity);
    this.farSea.material.color.setHex(OCEAN_PALETTE[w.id][0]).convertSRGBToLinear();

    this.ocean.setWeather(w);
    this.ocean.setSun(dir);
    this.ocean.setPalette(...OCEAN_PALETTE[w.id]);

    // 空から環境マップを焼く
    this.sky.uniforms.uTime.value = 0;
    const env = this.sky.bakeEnvironment(this.renderer);
    this.scene.environment = env;

    SFX.setAmbient(w.id === 'storm' ? 1.4 : 1.0, w.windSpeed);
  }

  // ----------------------------------------------------------
  initInput() {
    this.keys = {};
    const canvas = $('#c');

    addEventListener('keydown', (e) => {
      if (e.repeat) { return; }
      const k = e.key.toLowerCase();
      this.keys[k] = true;
      if (this.state !== 'battle' || this.paused) {
        if (k === 'escape' && this.state === 'battle' && this.paused) this.resume();
        return;
      }
      if (k === 'w' || k === 'arrowup') this.notchThrottle(1);
      if (k === 's' || k === 'arrowdown') this.notchThrottle(-1);
      if (k === 'q') this.playerFire(-1);
      if (k === 'e') this.playerFire(1);
      if (k === ' ') { e.preventDefault(); this.playerFire(-1); this.playerFire(1); }
      if (k === '1') this.playerAmmo('round');
      if (k === '2') this.playerAmmo('chain');
      if (k === '3') this.playerAmmo('grape');
      if (k === 'r') this.playerAmmo(null);
      if (k === 'c') this.cycleCamera();
      if (k === 'escape') this.pause();
    });
    addEventListener('keyup', (e) => { this.keys[e.key.toLowerCase()] = false; });
    addEventListener('blur', () => { this.keys = {}; });

    // マウスで見回す
    let px = 0, py = 0;
    const down = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      this.cam.dragging = true;
      px = e.clientX ?? e.touches[0].clientX;
      py = e.clientY ?? e.touches[0].clientY;
    };
    const move = (e) => {
      if (!this.cam.dragging) return;
      const cx = e.clientX ?? (e.touches && e.touches[0].clientX);
      const cy = e.clientY ?? (e.touches && e.touches[0].clientY);
      if (cx === undefined) return;
      this.cam.theta -= (cx - px) * 0.006;
      this.cam.phi = clamp(this.cam.phi + (cy - py) * 0.004, -0.12, 1.25);
      px = cx; py = cy;
      this.cam.idle = 0;
    };
    const up = () => { this.cam.dragging = false; };
    canvas.addEventListener('mousedown', down);
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
    canvas.addEventListener('touchstart', down, { passive: true });
    canvas.addEventListener('touchmove', move, { passive: true });
    addEventListener('touchend', up);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.cam.zoom = clamp(this.cam.zoom * (1 + Math.sign(e.deltaY) * 0.11), 0.45, 2.6);
    }, { passive: false });

    // モバイル操作
    const isTouch = matchMedia('(pointer: coarse)').matches;
    if (isTouch) $('#touchCtl').hidden = false;
    this.touch = {};
    for (const b of document.querySelectorAll('#touchCtl button')) {
      const k = b.dataset.k;
      const on = (e) => {
        e.preventDefault();
        if (k === 'thrUp') this.notchThrottle(1);
        else if (k === 'thrDn') this.notchThrottle(-1);
        else if (k === 'fireL') this.playerFire(-1);
        else if (k === 'fireR') this.playerFire(1);
        else if (k === 'ammo') this.playerAmmo(null);
        else this.touch[k] = true;
      };
      const off = (e) => { e.preventDefault(); this.touch[k] = false; };
      b.addEventListener('touchstart', on, { passive: false });
      b.addEventListener('touchend', off, { passive: false });
      b.addEventListener('mousedown', on);
      b.addEventListener('mouseup', off);
      b.addEventListener('mouseleave', off);
    }

    // 音の初期化はユーザー操作のあとで
    const kick = () => {
      SFX.initAudio(); SFX.resumeAudio();
      removeEventListener('pointerdown', kick);
      removeEventListener('keydown', kick);
    };
    addEventListener('pointerdown', kick);
    addEventListener('keydown', kick);
  }

  // ----------------------------------------------------------
  initUI() {
    $('#btn-toEditor').onclick = () => { SFX.ui('confirm'); this.toEditor(); };
    $('#btn-help').onclick = () => { SFX.ui('click'); $('#scr-help').hidden = false; };
    $('#btn-helpClose').onclick = () => { SFX.ui('click'); $('#scr-help').hidden = true; };
    $('#btn-backTitle').onclick = () => { SFX.ui('back'); this.toTitle(); };
    $('#btn-toSetup').onclick = () => { SFX.ui('confirm'); this.toSetup(); };
    $('#btn-backEditor').onclick = () => { SFX.ui('back'); this.toEditor(); };
    $('#btn-battle').onclick = () => { SFX.ui('confirm'); this.startBattle(); };
    $('#btn-random').onclick = () => { SFX.ui('click'); this.randomize(); };
    $('#btn-again').onclick = () => { SFX.ui('confirm'); this.startBattle(); };
    $('#btn-refit').onclick = () => { SFX.ui('click'); this.toEditor(); };
    $('#btn-title').onclick = () => { SFX.ui('back'); this.toTitle(); };
    $('#btn-resume').onclick = () => { SFX.ui('click'); this.resume(); };
    $('#btn-giveup').onclick = () => { SFX.ui('back'); this.resume(); this.toTitle(); };

    const sb = $('#btn-sound');
    sb.onclick = () => {
      SFX.initAudio();
      const v = !SFX.isEnabled();
      SFX.setEnabled(v);
      sb.textContent = v ? '🔊' : '🔇';
      sb.classList.toggle('off', !v);
    };

    this.hud = new Hud();
    this.hud.onAmmo = (id) => this.playerAmmo(id);
    buildSetupCards(this.setup, () => {
      this.applyWeather(WEATHERS[this.setup.weather]);
    });
  }

  // ----------------------------------------------------------
  loadShip() {
    try {
      const s = localStorage.getItem(SAVE_KEY);
      if (s) return sanitize({ ...defaultShip(), ...JSON.parse(s) });
    } catch (e) { /* 無視 */ }
    return defaultShip();
  }
  saveShip() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.cfg)); } catch (e) { /* 無視 */ }
  }

  randomize() {
    const pick = (a) => a[(Math.random() * a.length) | 0];
    // まともに動く範囲に収まるまで引き直す
    for (let i = 0; i < 40; i++) {
      const hull = pick(Object.keys(HULLS));
      this.cfg.hull = hull;
      this.cfg.cannon = pick(Object.keys(CANNONS));
      this.cfg.gunsPerSide = 1 + ((Math.random() * HULLS[hull].maxGunsPerSide) | 0);
      this.cfg.rig = pick(Object.keys(RIGS));
      this.cfg.armor = pick(Object.keys(ARMORS));
      const load = computeStats(this.cfg).load;
      if (load >= 0.30 && load <= 1.0) break;
    }
    this.cfg.colorIdx = (Math.random() * HULL_COLORS.length) | 0;
    this.cfg.sailIdx = (Math.random() * SAIL_COLORS.length) | 0;
    this.cfg.flagIdx = (Math.random() * SAIL_COLORS.length) | 0;
    this.cfg.emblem = pick(EMBLEMS).id;
    this.cfg.emblemColor = pick(EMBLEM_COLORS);
    this.cfg.figurehead = pick(FIGUREHEADS).id;
    sanitize(this.cfg);
    this.editor.buildTabs();
    this.editor.render();
    this.rebuildPreview();
  }

  // ----------------------------------------------------------
  //  画面遷移
  // ----------------------------------------------------------
  showScreen(id) {
    for (const s of document.querySelectorAll('.screen')) {
      if (s.id !== 'scr-help' && s.id !== 'scr-pause') s.hidden = (s.id !== id);
    }
    $('#hud').hidden = (id !== null);
    if (id !== null) $('#hud').hidden = true;
  }

  clearShips() {
    for (const s of [this.player, this.enemy, this.preview]) {
      if (s) s.dispose(this.scene);
    }
    this.player = this.enemy = this.preview = null;
    this.captain = null;
    this.projectiles.clear();
  }

  toTitle() {
    this.state = 'title';
    this.paused = false;
    this.clearShips();
    this.showScreen('scr-title');
    this.boundary.visible = false;
    this.targetRing.visible = false;
    this.rangeRing.visible = false;
    this.applyWeather(WEATHERS.clear);

    this.preview = new ShipEntity(this.cfg, this.scene, this.ocean, this.fx,
      { x: 0, z: 0, yaw: 0.5, wind: this.wind });
    this.preview.setThrottle(1.0);   // 帆を全開で見せる
    this.cam.theta = 2.15; this.cam.phi = 0.20; this.cam.zoom = 1.15;
    this.autoRotate = 0.10;
    this.camSnap = true;
  }

  toEditor() {
    this.state = 'editor';
    this.clearShips();
    this.showScreen('scr-editor');
    this.boundary.visible = false;
    this.targetRing.visible = false;
    this.rangeRing.visible = false;
    this.applyWeather(WEATHERS.clear);

    this.preview = new ShipEntity(this.cfg, this.scene, this.ocean, this.fx, { x: 0, z: 0, yaw: 0.7, wind: this.wind });
    this.preview.setThrottle(0.85);  // 帆装の違いが見えるよう大きく張る
    this.cam.theta = 2.35; this.cam.phi = 0.24; this.cam.zoom = 0.86;
    this.autoRotate = 0.055;
    this.camSnap = true;

    if (!this.editor) {
      this.editor = new Editor(this.cfg, (rebuild) => {
        this.saveShip();
        if (rebuild) this.rebuildPreview();
      });
    } else {
      this.editor.cfg = this.cfg;
      $('#shipName').value = this.cfg.name;
      this.editor.buildTabs();
      this.editor.render();
    }
  }

  rebuildPreview() {
    if (this.state !== 'editor' && this.state !== 'title') return;
    if (this._rebuildQueued) return;
    this._rebuildQueued = true;
    requestAnimationFrame(() => {
      this._rebuildQueued = false;
      if (!this.preview) return;
      const old = this.preview;
      const p = { x: old.pos.x, z: old.pos.z, yaw: old.yaw, wind: this.wind };
      const th = old.throttle, sp = old.speed;
      old.dispose(this.scene);
      this.preview = new ShipEntity(this.cfg, this.scene, this.ocean, this.fx, p);
      this.preview.setThrottle(th);
      this.preview.speed = sp;
    });
  }

  toSetup() {
    this.state = 'setup';
    this.showScreen('scr-setup');
    buildSetupCards(this.setup, () => this.applyWeather(WEATHERS[this.setup.weather]));
    this.applyWeather(WEATHERS[this.setup.weather]);
    this.cam.zoom = 1.5;
    this.autoRotate = 0.07;
    this.camSnap = true;
  }

  // ----------------------------------------------------------
  startBattle() {
    this.clearShips();
    this.showScreen(null);
    $('#hud').hidden = false;
    this.state = 'battle';
    this.paused = false;
    this.battleTime = 0;
    this.resultT = -1;
    this.outT = 0;

    const diff = DIFFICULTIES[this.setup.difficulty];
    this.diff = diff;
    // 風向は毎回ランダム。うねりも風下へ揃える
    this.wind.setDirection(Math.random() * Math.PI * 2);
    this.applyWeather(WEATHERS[this.setup.weather]);

    const startDist = 260;
    const a = Math.random() * Math.PI * 2;
    const px = Math.cos(a) * startDist * 0.5, pz = Math.sin(a) * startDist * 0.5;

    this.player = new ShipEntity(this.cfg, this.scene, this.ocean, this.fx, {
      isPlayer: true, x: px, z: pz, yaw: Math.atan2(-px, -pz), wind: this.wind,
    });
    this.player.arenaR = ARENA_R;

    const ecfg = cpuShip(diff.id);
    this.enemy = new ShipEntity(ecfg, this.scene, this.ocean, this.fx, {
      x: -px, z: -pz, yaw: Math.atan2(px, pz), wind: this.wind,
      hpScale: diff.hpScale, damageScale: diff.damageScale,
      reloadScale: diff.reloadScale, speedScale: diff.speedScale,
      leadFactor: diff.lead,
    });
    this.captain = new Captain(this.enemy, this.player, diff, ARENA_R, this.wind);

    // 音のフック（縦射は表示も出す）
    const camP = this.camera.position;
    this.player.onShot = (p) => SFX.boom(p.distanceTo(camP), 0.7 + this.player.stats.gun.caliber * 3);
    this.enemy.onShot = (p) => SFX.boom(p.distanceTo(camP), 0.7 + this.enemy.stats.gun.caliber * 3);
    this.player.onHit = (p, amt, rake) => {
      SFX.hit(p.distanceTo(camP));
      this.hud.hit();
      if (rake >= RAKE.notify) this.hud.showRake(rake, true);
    };
    this.enemy.onHit = (p, amt, rake) => {
      SFX.hit(p.distanceTo(camP));
      if (rake >= RAKE.notify) this.hud.showRake(rake, false);
    };
    // 帆・舵が使いものにならなくなったら知らせる
    this.player.onSystem = (kind) => this.hud.showSystem(kind, true);
    this.enemy.onSystem = (kind) => this.hud.showSystem(kind, false);

    this.boundary.visible = true;
    this.rangeRing.visible = true;
    this.targetRing.visible = true;

    this.cam.mode = 0;
    this.cam.theta = 0; this.cam.phi = 0.26; this.cam.zoom = 1;
    this.cam.pos.copy(this.player.pos).addScaledVector(this.player.forward, -40).setY(24);

    this.softTheta = 0;
    this.camSnap = true;
    this.hud.begin(this.player, this.enemy, diff);
    this.player.setThrottle(2 / 3);
  }

  notchThrottle(d) {
    if (!this.player || !this.player.alive) return;
    const n = clamp(Math.round(this.player.throttle * 3) + d, 0, 3);
    this.player.setThrottle(n / 3);
    SFX.ui('click');
  }

  playerFire(side) {
    const p = this.player;
    if (!p || !p.alive) return;
    if (!p.canFire(side)) return;
    p.leadFactor = 1;
    p.fire(side, this.enemy, 0, 0);
  }

  // 弾種を替える（id が null なら順送り）
  playerAmmo(id) {
    const p = this.player;
    if (this.state !== 'battle' || this.paused || !p || !p.alive) return;
    const ok = id ? p.setAmmo(id) : p.cycleAmmo(1);
    if (ok) SFX.ui('click');
  }

  cycleCamera() {
    this.cam.mode = (this.cam.mode + 1) % 3;
    this.cam.theta = 0;
    SFX.ui('click');
  }

  pause() {
    if (this.state !== 'battle' || this.paused) return;
    this.paused = true;
    $('#scr-pause').hidden = false;
  }
  resume() {
    this.paused = false;
    $('#scr-pause').hidden = true;
  }

  finishBattle(win) {
    this.state = 'result';
    this.showScreen('scr-result');
    showResult(win, this.player, this.enemy, this.battleTime, this.diff);
    SFX.fanfare(win);
    this.boundary.visible = false;
    this.targetRing.visible = false;
    this.rangeRing.visible = false;
  }

  // ----------------------------------------------------------
  //  毎フレーム
  // ----------------------------------------------------------
  tick() {
    const raw = this.clock.getDelta();
    const dt = Math.min(0.05, raw);
    this.monitorPerf(raw);

    this.sky.uniforms.uTime.value += dt;
    this.sky.mesh.position.copy(this.camera.position);
    this.ocean.update(dt, this.camera);

    // 風はゆっくり振れる。煙の流れも合わせる
    this.wind.update(dt);
    this.fx.setWind(this.wind.toDir, 3.2 * this.weather.windSpeed);

    if (this.state === 'battle' && !this.paused) this.updateBattle(dt);
    else if (this.state === 'result') this.updateAfterBattle(dt);
    else this.updatePreview(dt);

    this.fx.update(dt);
    this.updateSunFollow();

    this.renderer.render(this.scene, this.camera);
  }

  updatePreview(dt) {
    const s = this.preview;
    if (!s) return;
    s.update(dt, this.projectiles);
    // ぐるっと回りながら見せる
    this.cam.idle += dt;
    if (!this.cam.dragging && this.cam.idle > 2.2) this.cam.theta += this.autoRotate * dt;

    const L = s.stats.hull.length;
    const dist = L * 2.15 * this.cam.zoom;
    const h = L * (0.42 + this.cam.phi * 0.9) * this.cam.zoom;
    const target = _v.copy(s.pos).setY(s.pos.y + L * 0.32);
    const ang = s.yaw + this.cam.theta;
    const want = _v2.set(
      target.x + Math.sin(ang) * dist,
      target.y + h,
      target.z + Math.cos(ang) * dist
    );
    const k = this.camSnap ? 1 : 1 - Math.exp(-3.5 * dt);
    this.cam.pos.lerp(want, k);
    this.cam.pos.y = Math.max(this.cam.pos.y, this.ocean.heightAt(this.cam.pos.x, this.cam.pos.z) + 2.2);
    this.camera.position.copy(this.cam.pos);
    this.cam.look.lerp(target, this.camSnap ? 1 : 1 - Math.exp(-6 * dt));
    this.camSnap = false;
    this.camera.lookAt(this.cam.look);

    // 遠くに行き過ぎたら原点に戻す
    if (s.pos.length() > 900) { s.pos.set(0, 0, 0); }
  }

  updateBattle(dt) {
    this.battleTime += dt;
    const p = this.player, e = this.enemy;

    // 舵の入力
    let rud = 0;
    if (this.keys['a'] || this.keys['arrowleft'] || this.touch.left) rud -= 1;
    if (this.keys['d'] || this.keys['arrowright'] || this.touch.right) rud += 1;
    p.setRudder(rud);

    this.captain.update(dt);
    p.update(dt, this.projectiles);
    e.update(dt, this.projectiles);
    this.projectiles.update(dt, [p, e]);

    this.separate(p, e);

    // 戦域の外
    const r = Math.hypot(p.pos.x, p.pos.z);
    const out = r > ARENA_R && p.alive;
    if (out) {
      this.outT += dt;
      if (this.outT > 5) p.hp -= 9 * dt;
      if (p.hp <= 0 && p.alive) p.takeDamage(1, p.pos.clone(), null);
    } else this.outT = 0;

    this.updateAimRings();
    this.updateCamera(dt);
    this.hud.update(dt, p, e, out, this.wind);

    // 決着
    if (this.resultT < 0) {
      if (!e.alive) {
        this.resultT = 0;
        this.hud.showKill('撃 沈 ！', '#ffd98a');
        SFX.bigBoom(e.pos.distanceTo(this.camera.position));
      } else if (!p.alive) {
        this.resultT = 0;
        this.hud.showKill('轟 沈 …', '#ff9d7a');
        SFX.bigBoom(0);
      }
    } else {
      this.resultT += dt;
      if (this.resultT > 4.2) this.finishBattle(!!this.enemy && !this.enemy.alive);
    }
  }

  updateAfterBattle(dt) {
    // 結果画面の裏でも海と船は動かす
    if (this.player) this.player.update(dt, this.projectiles);
    if (this.enemy) this.enemy.update(dt, this.projectiles);
    this.projectiles.update(dt, [this.player, this.enemy].filter(Boolean));
    this.updateCamera(dt);
  }

  // 船同士がめり込まないように
  separate(a, b) {
    if (!a.alive || !b.alive) return;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    const rr = (a.stats.hull.beam + b.stats.hull.beam) * 0.55 + (a.stats.hull.length + b.stats.hull.length) * 0.16;
    if (d > rr || d < 0.001) return;
    const push = (rr - d) * 0.5;
    const nx = dx / d, nz = dz / d;
    a.pos.x -= nx * push; a.pos.z -= nz * push;
    b.pos.x += nx * push; b.pos.z += nz * push;
    a.speed *= 0.90; b.speed *= 0.90;
    if (!this._bumpT || performance.now() - this._bumpT > 900) {
      this._bumpT = performance.now();
      SFX.hit(20);
      const mid = new THREE.Vector3((a.pos.x + b.pos.x) / 2, this.ocean.heightAt(a.pos.x, a.pos.z) + 1, (a.pos.z + b.pos.z) / 2);
      this.fx.waterSplash(mid, 1.1);
      a.hp -= 2; b.hp -= 2;
    }
  }

  updateAimRings() {
    const p = this.player, e = this.enemy;
    if (!p || !e) return;

    // 敵を囲むリング（射撃解の良し悪しで色が変わる）
    if (e.alive && p.alive) {
      const sol = p.aimSolution(e);
      const rad = Math.max(9, e.stats.hull.length * 0.62);
      this.targetRing.visible = true;
      this.targetRing.scale.set(rad, 1, rad);
      const y = this.ocean.heightAt(e.pos.x, e.pos.z);
      this.targetRing.position.set(e.pos.x, y + 0.5, e.pos.z);
      let col = 0xe0604a;
      if (sol && sol.inRange) col = sol.inArc ? 0x63c98a : 0xe0b040;
      this.targetRing.material.color.setHex(col);
      const pulse = 0.55 + 0.28 * Math.sin(performance.now() * 0.006);
      this.targetRing.material.opacity = (sol && sol.valid) ? pulse + 0.25 : pulse * 0.7;
    } else {
      this.targetRing.visible = false;
    }

    // 自艦の射程リング
    if (p.alive) {
      this.rangeRing.visible = true;
      const r = p.range;
      this.rangeRing.scale.set(r, 1, r);
      this.rangeRing.position.set(p.pos.x, this.ocean.heightAt(p.pos.x, p.pos.z) + 0.35, p.pos.z);
    } else this.rangeRing.visible = false;

    this.boundary.position.y = Math.sin(performance.now() * 0.0006) * 0.4;
  }

  updateCamera(dt) {
    const s = this.player;
    if (!s) return;
    const L = s.stats.hull.length;
    const mode = this.cam.mode;

    // 敵の方向へカメラをゆるく振る（舷側の敵が画面から消えないように）
    let softWant = 0;
    const foe = this.enemy;
    if (mode !== 1 && foe && foe.alive && s.alive) {
      const rel = wrapPi(Math.atan2(foe.pos.x - s.pos.x, foe.pos.z - s.pos.z) - s.yaw);
      softWant = clamp(rel, -1.75, 1.75) * 0.95;
    }
    this.softTheta = (this.softTheta || 0);
    this.softTheta += (softWant - this.softTheta) * (1 - Math.exp(-2.4 * dt));

    let want, target;
    if (mode === 1) {
      // 上空
      target = _v.copy(s.pos).setY(s.pos.y);
      want = _v2.set(target.x, target.y + L * 3.4 * this.cam.zoom, target.z - L * 0.9);
    } else {
      const ang = s.yaw + Math.PI + this.softTheta + (mode === 2 ? this.cam.theta : this.cam.theta * 0.85);
      const dist = L * (mode === 2 ? 3.6 : 3.1) * this.cam.zoom;
      const h = L * (0.98 + this.cam.phi * 1.4) * this.cam.zoom;
      target = _v.copy(s.pos).setY(s.pos.y + L * 0.10);
      want = _v2.set(
        target.x + Math.sin(ang) * dist,
        target.y + h,
        target.z + Math.cos(ang) * dist
      );
      // 視線もカメラと同じ向きへ振る（船が画面の下寄りに来る）
      const la = s.yaw + this.softTheta * 0.95;
      target.x += Math.sin(la) * L * 1.05;
      target.z += Math.cos(la) * L * 1.05;
    }

    // 自由視点以外はゆっくり真後ろに戻る
    if (mode !== 2 && !this.cam.dragging) {
      this.cam.idle += dt;
      if (this.cam.idle > 1.6) this.cam.theta *= Math.exp(-1.4 * dt);
    } else this.cam.idle = 0;

    const lag = mode === 1 ? 4.5 : 5.5;
    this.cam.pos.lerp(want, this.camSnap ? 1 : 1 - Math.exp(-lag * dt));
    const wave = this.ocean.heightAt(this.cam.pos.x, this.cam.pos.z);
    this.cam.pos.y = Math.max(this.cam.pos.y, wave + 2.6);
    this.camera.position.copy(this.cam.pos);
    this.cam.look.lerp(target, this.camSnap ? 1 : 1 - Math.exp(-7 * dt));
    this.camSnap = false;
    this.camera.lookAt(this.cam.look);
  }

  updateSunFollow() {
    const focus = this.player || this.preview;
    if (!focus) return;
    let cx = focus.pos.x, cz = focus.pos.z, ext = 62;
    if (this.enemy && this.enemy.group.visible) {
      const d = Math.hypot(this.enemy.pos.x - cx, this.enemy.pos.z - cz);
      if (d < 110) {
        cx = (cx + this.enemy.pos.x) / 2;
        cz = (cz + this.enemy.pos.z) / 2;
        ext = Math.max(62, d * 0.72 + 34);
      }
    }
    if (Math.abs(ext - this._shadowExt) > 4) {
      this._shadowExt = ext;
      this.setShadowExtent(ext);
    }
    this.sunTarget.position.set(cx, 0, cz);
    const dir = new THREE.Vector3(...this.weather.sunDir).normalize();
    this.sun.position.copy(this.sunTarget.position).addScaledVector(dir, 170);
  }

  // 重いときは自動で品質を落とす
  monitorPerf(raw) {
    this.frameTimes.push(raw);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    if (avg > 0.032 && this.quality > 0) {
      this.quality = 0;
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.renderer.shadowMap.needsUpdate = true;
      this.scene.traverse(o => { if (o.isMesh) o.castShadow = false; });
    }
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fx.setViewport(h * Math.min(devicePixelRatio, 2), this.camera.fov);
  }
}

// ------------------------------------------------------------
function ringGeo(inner, outer) {
  const g = new THREE.RingGeometry(inner, outer, 96, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

function makeBoundary(R) {
  const c = document.createElement('canvas');
  c.width = 8; c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 128, 0, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.20)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 8, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(90, 1);

  const geo = new THREE.CylinderGeometry(R, R, 34, 96, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, color: 0xff8060, transparent: true, opacity: 0.30,
    side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = 14;
  m.renderOrder = 4;
  return m;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function wrapPi(a) {
  const t = Math.PI * 2;
  a = (a + Math.PI) % t;
  if (a < 0) a += t;
  return a - Math.PI;
}
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

// ------------------------------------------------------------
window.addEventListener('error', (e) => {
  const l = document.querySelector('#loading');
  if (l && !l.classList.contains('done')) {
    l.querySelector('.ltext').textContent = 'エラー: ' + (e.message || e);
    l.querySelector('.ltext').style.color = '#e0604a';
  }
  console.error(e.error || e.message);
});

window.__game = new Game();
