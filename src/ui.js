// ============================================================
//  UI：造船所パネル・出撃設定・戦闘HUD・レーダー
// ============================================================
import {
  HULLS, CANNONS, RIGS, ARMORS, HULL_COLORS, SAIL_COLORS,
  EMBLEMS, FIGUREHEADS, DIFFICULTIES, WEATHERS, computeStats, sanitize,
  windSensLabel, AMMO, AMMO_ORDER, DAMAGE,
} from './config.js';
import * as SFX from './audio.js';

export const EMBLEM_COLORS = [
  '#b33a34', '#efe6d2', '#2f4f8f', '#1c1c22',
  '#d9b055', '#3f7a4e', '#7c4a8f', '#d97a3a',
];

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

// ============================================================
//  造船所
// ============================================================
export class Editor {
  constructor(cfg, onChange) {
    this.cfg = cfg;
    this.onChange = onChange;
    this.tab = 0;
    this.prevBars = null;
    this.tabsEl = $('#ed-tabs');
    this.bodyEl = $('#ed-body');
    this.TABS = [
      { name: '船体', build: (b) => this.tabHull(b) },
      { name: '武装', build: (b) => this.tabGuns(b) },
      { name: '帆・装甲', build: (b) => this.tabRig(b) },
      { name: '外見', build: (b) => this.tabLook(b) },
    ];
    this.buildTabs();
    this.render();

    const nameInput = $('#shipName');
    nameInput.value = cfg.name;
    nameInput.addEventListener('input', () => {
      this.cfg.name = nameInput.value.trim() || '名もなき船';
      this.onChange(false);
    });
  }

  buildTabs() {
    this.tabsEl.innerHTML = '';
    this.TABS.forEach((t, i) => {
      const b = el('button', i === this.tab ? 'on' : '', t.name);
      b.onclick = () => { this.tab = i; SFX.ui('click'); this.buildTabs(); this.render(); };
      this.tabsEl.appendChild(b);
    });
  }

  change(rebuild = true) {
    sanitize(this.cfg);
    this.render();
    this.onChange(rebuild);
  }

  render() {
    this.bodyEl.innerHTML = '';
    this.TABS[this.tab].build(this.bodyEl);
    this.renderStats();
  }

  // --- 汎用の選択肢 ---
  optList(parent, items, current, onPick, tagFn) {
    for (const it of items) {
      const o = el('button', 'opt' + (it.id === current ? ' on' : ''));
      const t = el('div', 'opt-t');
      t.appendChild(el('b', null, it.name));
      if (it.kana) t.appendChild(el('span', null, it.kana));
      if (tagFn) {
        const tg = tagFn(it);
        if (tg) t.appendChild(el('span', 'opt-tag', tg));
      }
      o.appendChild(t);
      if (it.desc) o.appendChild(el('div', 'opt-d', it.desc));
      o.onclick = () => { SFX.ui('click'); onPick(it); };
      parent.appendChild(o);
    }
  }

  group(parent, title) {
    const g = el('div', 'grp');
    g.appendChild(el('div', 'grp-h', title));
    parent.appendChild(g);
    return g;
  }

  // --- タブ：船体 ---
  tabHull(b) {
    const g = this.group(b, '船 体');
    this.optList(g, Object.values(HULLS), this.cfg.hull, (it) => {
      this.cfg.hull = it.id;
      this.cfg.gunsPerSide = Math.min(this.cfg.gunsPerSide, it.maxGunsPerSide);
      this.change();
    }, (it) => `砲門 最大${it.maxGunsPerSide}`);
  }

  // --- タブ：武装 ---
  tabGuns(b) {
    const g = this.group(b, '砲 の 種 類');
    this.optList(g, Object.values(CANNONS), this.cfg.cannon,
      (it) => { this.cfg.cannon = it.id; this.change(); },
      (it) => `重さ ${it.weight.toFixed(1)}`);

    const hull = HULLS[this.cfg.hull];
    const g2 = this.group(b, '片 舷 の 砲 門 数');
    const row = el('div', 'range-row');
    const inp = el('input');
    inp.type = 'range';
    inp.min = 1; inp.max = hull.maxGunsPerSide; inp.step = 1;
    inp.value = this.cfg.gunsPerSide;
    const val = el('div', 'range-val');
    const upd = () => {
      const p = ((inp.value - inp.min) / Math.max(1, inp.max - inp.min)) * 100;
      inp.style.setProperty('--p', p + '%');
      val.textContent = `${inp.value} 門 ×2`;
    };
    inp.addEventListener('input', () => {
      this.cfg.gunsPerSide = +inp.value;
      upd();
      this.change();
    });
    upd();
    row.appendChild(inp); row.appendChild(val);
    g2.appendChild(row);
    g2.appendChild(el('div', 'opt-d',
      '門数を増やすと一斉射の火力が上がりますが、そのぶん重くなって船足が落ちます。'));
  }

  // --- タブ：帆・装甲 ---
  tabRig(b) {
    const g = this.group(b, '帆 装');
    this.optList(g, Object.values(RIGS), this.cfg.rig,
      (it) => { this.cfg.rig = it.id; this.change(); },
      (it) => `速度 ×${it.speed.toFixed(2)} / 風の影響 ${windSensLabel(it)}`);
    g.appendChild(el('div', 'opt-d',
      '帆船は風上へはほとんど進めません。「風の影響」が大きい帆装ほど、追い風では速く、風上では止まります。'));
    const g2 = this.group(b, '船 体 構 造');
    this.optList(g2, Object.values(ARMORS), this.cfg.armor,
      (it) => { this.cfg.armor = it.id; this.change(); },
      (it) => `耐久 ×${it.hp.toFixed(2)}`);
  }

  // --- タブ：外見 ---
  tabLook(b) {
    const g1 = this.group(b, '船 体 の 色');
    const r1 = el('div', 'sw-row');
    HULL_COLORS.forEach((c, i) => {
      const s = el('button', 'sw' + (i === this.cfg.colorIdx ? ' on' : ''));
      s.style.background = c.hull;
      s.title = c.name;
      s.appendChild(el('i')).style.background = c.trim;
      s.onclick = () => { this.cfg.colorIdx = i; SFX.ui('click'); this.change(); };
      r1.appendChild(s);
    });
    g1.appendChild(r1);

    const g2 = this.group(b, '帆 の 色');
    const r2 = el('div', 'sw-row');
    SAIL_COLORS.forEach((c, i) => {
      const s = el('button', 'sw' + (i === this.cfg.sailIdx ? ' on' : ''));
      s.style.background = c.c; s.title = c.name;
      s.onclick = () => { this.cfg.sailIdx = i; SFX.ui('click'); this.change(); };
      r2.appendChild(s);
    });
    g2.appendChild(r2);

    const g3 = this.group(b, '紋 章');
    const r3 = el('div', 'chip-row');
    EMBLEMS.forEach((e) => {
      const c = el('button', 'chip' + (e.id === this.cfg.emblem ? ' on' : ''), e.name);
      c.onclick = () => { this.cfg.emblem = e.id; SFX.ui('click'); this.change(); };
      r3.appendChild(c);
    });
    g3.appendChild(r3);

    const g4 = this.group(b, '紋 章 の 色');
    const r4 = el('div', 'sw-row');
    EMBLEM_COLORS.forEach((c) => {
      const s = el('button', 'sw' + (c === this.cfg.emblemColor ? ' on' : ''));
      s.style.background = c;
      s.onclick = () => { this.cfg.emblemColor = c; SFX.ui('click'); this.change(); };
      r4.appendChild(s);
    });
    g4.appendChild(r4);

    const g5 = this.group(b, '船 首 像');
    const r5 = el('div', 'chip-row');
    FIGUREHEADS.forEach((f) => {
      const c = el('button', 'chip' + (f.id === this.cfg.figurehead ? ' on' : ''), f.name);
      c.onclick = () => { this.cfg.figurehead = f.id; SFX.ui('click'); this.change(); };
      r5.appendChild(c);
    });
    g5.appendChild(r5);

    const g6 = this.group(b, '旗 の 色');
    const r6 = el('div', 'sw-row');
    SAIL_COLORS.forEach((c, i) => {
      const s = el('button', 'sw' + (i === this.cfg.flagIdx ? ' on' : ''));
      s.style.background = c.c; s.title = c.name;
      s.onclick = () => { this.cfg.flagIdx = i; SFX.ui('click'); this.change(); };
      r6.appendChild(s);
    });
    g6.appendChild(r6);
  }

  // --- 性能表示 ---
  renderStats() {
    const st = computeStats(this.cfg);
    const list = $('#statList');
    const rows = [
      ['最高速力', st.bars.speed, `${st.speed.toFixed(1)} m/s`],
      ['旋回性能', st.bars.turn, `${(st.turn * 57.3).toFixed(0)} °/s`],
      ['一斉射火力', st.bars.power, `${st.broadside}`],
      ['耐久', st.bars.armorB, `${st.hp}`],
      ['連射速度', st.bars.rate, `${st.reload.toFixed(1)} 秒`],
      ['射程', st.bars.rangeB, `${st.range} m`],
    ];
    list.innerHTML = '';
    rows.forEach(([label, v, num], i) => {
      const s = el('div', 'stat');
      const t = el('div', 'stat-t');
      t.appendChild(el('span', null, label));
      t.appendChild(el('b', null, num));
      const bar = el('div', 'stat-bar');
      const fill = el('i');
      fill.style.width = (v * 100).toFixed(1) + '%';
      bar.appendChild(fill);
      if (this.prevBars) {
        const pv = this.prevBars[i];
        if (Math.abs(pv - v) > 0.004) {
          const mark = el('u');
          mark.style.left = `calc(${(pv * 100).toFixed(1)}% - 1px)`;
          bar.appendChild(mark);
          if (v < pv) fill.classList.add('down');
        }
      }
      s.appendChild(t); s.appendChild(bar);
      list.appendChild(s);
    });
    this.prevBars = rows.map(r => r[1]);

    // 積載バランス
    const load = Math.min(1.4, st.load);
    $('#loadFill').style.width = Math.min(100, (load / 1.4) * 100) + '%';
    $('#loadVal').textContent = `${(st.load * 100).toFixed(0)}%`;
    let note;
    if (st.load < 0.45) note = '身軽です。速さと旋回で勝負するタイプ。';
    else if (st.load < 0.75) note = 'ちょうど良い積み方。素直に扱えます。';
    else if (st.load < 1.05) note = 'かなり重い。舵の効きに注意。';
    else note = '積みすぎです。まともに動きません。';
    $('#loadNote').textContent = note;

    // 諸元
    const specs = [
      ['船体', st.hull.name, ''],
      ['砲', st.gun.name, ''],
      ['砲門', `${st.guns * 2}`, '門'],
      ['一斉射', `${st.broadside}`, 'ダメージ'],
      ['装填', st.reload.toFixed(1), '秒'],
      ['射程', `${st.range}`, 'm'],
    ];
    const sg = $('#specGrid');
    sg.innerHTML = '';
    for (const [k, v, u] of specs) {
      const d = el('div', 'spec');
      d.appendChild(el('em', null, k));
      d.appendChild(el('b', null, `${v}<small>${u}</small>`));
      sg.appendChild(d);
    }
  }
}

// ============================================================
//  出撃設定カード
// ============================================================
export function buildSetupCards(state, onChange) {
  const dc = $('#diffCards');
  dc.innerHTML = '';
  for (const d of Object.values(DIFFICULTIES)) {
    const c = el('div', 'card' + (d.id === state.difficulty ? ' on' : ''));
    c.style.borderTopColor = d.color;
    const t = el('div', 'card-t');
    const b = el('b', null, d.name); b.style.color = d.color;
    t.appendChild(b);
    t.appendChild(el('span', null, d.sub));
    c.appendChild(t);
    c.appendChild(el('div', 'card-d', d.desc));
    c.onclick = () => { state.difficulty = d.id; SFX.ui('click'); buildSetupCards(state, onChange); onChange(); };
    dc.appendChild(c);
  }
  const wc = $('#weatherCards');
  wc.innerHTML = '';
  for (const w of Object.values(WEATHERS)) {
    const c = el('div', 'card' + (w.id === state.weather ? ' on' : ''));
    const t = el('div', 'card-t');
    t.appendChild(el('b', null, w.name));
    c.appendChild(t);
    c.appendChild(el('div', 'card-d', w.desc));
    c.onclick = () => { state.weather = w.id; SFX.ui('click'); buildSetupCards(state, onChange); onChange(); };
    wc.appendChild(c);
  }
}

// ============================================================
//  戦闘HUD
// ============================================================
export class Hud {
  constructor() {
    this.root = $('#hud');
    this.enemyHp = $('#enemyHp');
    this.enemyHpText = $('#enemyHpText');
    this.enemyName = $('#enemyName');
    this.enemyTag = $('#enemyTag');
    this.myHp = $('#myHp');
    this.myHpText = $('#myHpText');
    this.myName = $('#myName');
    this.dist = $('#distText');
    this.notches = [...$('#notches').children];
    this.speedText = $('#speedText');
    this.rudder = $('#rudderNeedle');
    this.bsL = $('#bsL'); this.bsR = $('#bsR');
    this.bsLBar = this.bsL.querySelector('.bar i');
    this.bsRBar = this.bsR.querySelector('.bar i');
    this.tfL = $('#tfL'); this.tfR = $('#tfR');
    this.tfLBtn = this.tfL && this.tfL.parentElement;
    this.tfRBtn = this.tfR && this.tfR.parentElement;
    this.warn = $('#warnBanner');
    this.flash = $('#hitFlash');
    this.kill = $('#killMsg');
    this.rake = $('#rakeMsg');
    this.radar = $('#radar');
    this.rctx = this.radar.getContext('2d');
    this.windDial = $('#windDial');
    this.wctx = this.windDial.getContext('2d');
    this.windPos = $('#windPos');
    this.windEff = $('#windEff');
    this._flashT = 0;
    this._rakeT = 0;

    // 損傷の部位
    this.mySail = $('#mySail');
    this.myRudder = $('#myRudder');
    this.enemySail = $('#enemySail');
    this.enemyRudder = $('#enemyRudder');
    this.enemyAmmo = $('#enemyAmmo');
    this.sysMsg = $('#sysMsg');
    this._sysT = 0;

    // 弾種の選択ボタン（押されたら onAmmo(id) を呼ぶ）
    this.onAmmo = null;
    this.ammoSel = $('#ammoSel');
    this.ammoBtns = {};
    for (const id of AMMO_ORDER) {
      const A = AMMO[id];
      const b = el('button', null,
        `<b>${A.key}</b>${A.name}<small>${A.range < 1 ? '射程' + Math.round(A.range * 100) + '%' : ''}</small>`);
      b.title = A.desc;
      b.onclick = () => this.onAmmo && this.onAmmo(id);
      this.ammoSel.appendChild(b);
      this.ammoBtns[id] = b;
    }
    this.tAmmo = $('#tAmmo');
  }

  // 帆・舵をやられた／やったときの知らせ
  showSystem(kind, mine) {
    const msgs = mine
      ? { sail: ['帆 を や ら れ た', '船足が落ちる。修理を待つか、近くで散弾を'],
          rudder: ['舵 を や ら れ た', '曲がりにくい。船尾を見せるな'] }
      : { sail: ['敵 の 帆 を 裂 い た', '船足が落ちた。今のうちに背後へ'],
          rudder: ['敵 の 舵 を 砕 い た', 'しばらく曲がれない'] };
    const [t, sub] = msgs[kind];
    this._sysT = 2.2;
    this.sysMsg.hidden = false;
    this.sysMsg.style.color = mine ? '#ff9d7a' : '#9fe0ff';
    this.sysMsg.innerHTML = `${t}<small>${sub}</small>`;
    this.sysMsg.style.animation = 'none';
    void this.sysMsg.offsetWidth;
    this.sysMsg.style.animation = '';
  }

  begin(player, enemy, diff) {
    this.myName.textContent = player.cfg.name;
    this.enemyName.textContent = enemy.cfg.name;
    this.enemyTag.textContent = diff.sub;
    this.enemyTag.style.color = diff.color;
    this.kill.hidden = true;
    this.warn.hidden = true;
    this.rake.hidden = true;
    this._rakeT = 0;
    this.sysMsg.hidden = true;
    this._sysT = 0;
    this.flash.style.opacity = 0;
  }

  hit() { this._flashT = 0.5; }

  // 縦射の通知（同じ斉射で何度も出さないよう、出ている間は上書きしない）
  showRake(mult, taken) {
    if (this._rakeT > 0.9) return;
    this._rakeT = 1.5;
    this.rake.hidden = false;
    this.rake.style.color = taken ? '#ff9d7a' : '#ffd98a';
    this.rake.innerHTML = taken
      ? `縦 射 を 受 け た<small>船首・船尾を向けるな</small>`
      : `縦 射 ！<small>ダメージ ×${mult.toFixed(1)}</small>`;
    // アニメーションを毎回頭から流す
    this.rake.style.animation = 'none';
    void this.rake.offsetWidth;
    this.rake.style.animation = '';
  }

  showKill(text, color) {
    this.kill.hidden = false;
    this.kill.textContent = text;
    this.kill.style.color = color || '#fff';
  }

  update(dt, player, enemy, outOfBounds, wind) {
    const SPEED_NAMES = ['停船', '微速', '半速', '全速'];

    const ehp = enemy.hpRatio;
    this.enemyHp.style.width = (ehp * 100) + '%';
    this.enemyHpText.textContent = Math.ceil(ehp * 100) + '%';

    const php = player.hpRatio;
    this.myHp.style.width = (php * 100) + '%';
    this.myHp.style.background = php > 0.5
      ? 'linear-gradient(90deg,#63c98a,#a8ffcb)'
      : php > 0.25 ? 'linear-gradient(90deg,#e0b040,#ffd77a)'
      : 'linear-gradient(90deg,#e0604a,#ff9d7a)';
    this.myHpText.textContent = `${Math.ceil(player.hp)} / ${Math.round(player.maxHp)}`;

    const d = Math.hypot(enemy.pos.x - player.pos.x, enemy.pos.z - player.pos.z);
    this.dist.textContent = Math.round(d);

    const notch = Math.round(player.throttle * 3);
    this.notches.forEach((n, i) => n.classList.toggle('on', i < notch));
    this.speedText.textContent = `${SPEED_NAMES[notch]}  ${Math.abs(player.speed).toFixed(1)}m/s`;
    this.rudder.style.left = `calc(${50 + player.rudder * 44}% )`;

    const rt = player.reloadTime();
    const rl = 1 - player.reload['-1'] / rt;
    const rr = 1 - player.reload['1'] / rt;
    this.bsLBar.style.width = Math.min(1, rl) * 100 + '%';
    this.bsRBar.style.width = Math.min(1, rr) * 100 + '%';
    this.bsL.classList.toggle('ready', player.reload['-1'] <= 0);
    this.bsR.classList.toggle('ready', player.reload['1'] <= 0);
    if (this.tfL) {
      this.tfL.style.width = Math.min(1, rl) * 100 + '%';
      this.tfR.style.width = Math.min(1, rr) * 100 + '%';
      this.tfLBtn.classList.toggle('ready', player.reload['-1'] <= 0);
      this.tfRBtn.classList.toggle('ready', player.reload['1'] <= 0);
    }

    this.warn.hidden = !outOfBounds;

    // 帆・舵
    const lvl = (v) => v < 0.3 ? 'broken' : v < 0.7 ? 'hurt' : '';
    for (const [elm, v] of [[this.mySail, player.sys.sail], [this.myRudder, player.sys.rudder]]) {
      elm.style.width = (v * 100) + '%';
      elm.className = lvl(v);
    }
    for (const [elm, name, v] of [[this.enemySail, '帆', enemy.sys.sail], [this.enemyRudder, '舵', enemy.sys.rudder]]) {
      elm.textContent = `${name} ${Math.round(v * 100)}%`;
      elm.className = 'sys-chip ' + lvl(v);
    }
    this.enemyAmmo.textContent = AMMO[enemy.ammo].name;
    for (const id of AMMO_ORDER) this.ammoBtns[id].classList.toggle('on', player.ammo === id);
    if (this.tAmmo) this.tAmmo.textContent = AMMO[player.ammo].name;

    if (this._sysT > 0) {
      this._sysT -= dt;
      if (this._sysT <= 0) this.sysMsg.hidden = true;
    }

    if (this._flashT > 0) {
      this._flashT -= dt;
      this.flash.style.opacity = Math.max(0, Math.min(0.9, this._flashT * 1.6));
    }
    if (this._rakeT > 0) {
      this._rakeT -= dt;
      if (this._rakeT <= 0) this.rake.hidden = true;
    }

    if (wind) this.drawWind(player, wind);
    this.drawRadar(player, enemy, wind);
  }

  // 風配図：外周のふくらみが「その向きに走ったときの帆の効き」
  drawWind(player, wind) {
    const g = this.wctx;
    const W = this.windDial.width, H = this.windDial.height;
    const R = W * 0.35;
    const rig = player.stats.rig;
    g.clearRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2);

    // 相対方位 a（0=船首, +=右舷）を画面座標へ
    const P = (a, r) => [Math.sin(a) * r, -Math.cos(a) * r];
    const relWind = wind.relative(player.yaw);
    const effAt = (a) => wind.efficiency(player.yaw + a, rig);
    const radiusOf = (e) => R * (0.30 + 0.70 * Math.min(1.25, e) / 1.25);

    const N = 72;
    // 走れない向き（効きが半分未満）は赤で塗る
    g.fillStyle = 'rgba(224,96,74,.22)';
    g.beginPath(); g.moveTo(0, 0);
    let open = false;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const e = effAt(a);
      if (e < 0.5) {
        const [x, y] = P(a, radiusOf(e));
        if (!open) { g.moveTo(0, 0); open = true; }
        g.lineTo(x, y);
      } else if (open) { g.lineTo(0, 0); open = false; }
    }
    if (open) g.lineTo(0, 0);
    g.fill();

    // 帆の効きの外形
    g.beginPath();
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const [x, y] = P(a, radiusOf(effAt(a)));
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = 'rgba(217,176,85,.16)';
    g.fill();
    g.strokeStyle = 'rgba(240,213,144,.62)';
    g.lineWidth = 1.6;
    g.stroke();

    // 風の来る向き（外から中心へ向かう矢印）
    const [wx, wy] = P(relWind, R * 1.34);
    g.save();
    g.translate(wx, wy);
    g.rotate(relWind);            // 矢印を中心向きに
    g.fillStyle = '#9fd6cf';
    g.beginPath();
    g.moveTo(0, 9); g.lineTo(5.4, -2.6); g.lineTo(-5.4, -2.6);
    g.closePath(); g.fill();
    g.fillRect(-1.3, -11, 2.6, 9);
    g.restore();

    // 自艦（常に上向き）と、今の向きの効き
    const [cx2, cy2] = P(0, radiusOf(effAt(0)));
    g.strokeStyle = 'rgba(255,255,255,.22)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(cx2, cy2); g.stroke();
    g.fillStyle = '#f0d590';
    g.beginPath(); g.arc(cx2, cy2, 2.6, 0, 7); g.fill();
    g.beginPath();
    g.moveTo(0, -7.5); g.lineTo(4.4, 5.2); g.lineTo(0, 3.0); g.lineTo(-4.4, 5.2);
    g.closePath(); g.fill();
    g.restore();

    // 文字
    const eff = wind.efficiency(player.yaw, rig);
    this.windPos.textContent = wind.pointName(player.yaw);
    this.windEff.textContent = `帆の効き ×${eff.toFixed(2)}`;
    this.windEff.classList.toggle('bad', eff < 0.6);
    this.windEff.classList.toggle('good', eff > 1.05);
  }

  drawRadar(player, enemy, wind) {
    const g = this.rctx;
    const W = this.radar.width, H = this.radar.height;
    const cx = W / 2, cy = H / 2;
    g.clearRect(0, 0, W, H);

    const R = W * 0.46;
    const world = 300;                 // 表示半径(m)
    const k = R / world;

    g.save();
    g.translate(cx, cy);
    // 自艦の向きが常に上を向くように地図側を回す
    g.rotate(-player.yaw);

    // 風の流れ（背景）
    if (wind) {
      const b = wind.toDir;
      const dx = Math.sin(b), dy = -Math.cos(b);
      const px = -dy, py = dx;
      g.strokeStyle = 'rgba(159,214,207,.22)';
      g.fillStyle = 'rgba(159,214,207,.30)';
      g.lineWidth = 1;
      for (const o of [-0.58, -0.2, 0.2, 0.58]) {
        const ox = px * R * o, oy = py * R * o;
        const half = Math.sqrt(Math.max(0, 1 - o * o)) * R * 0.84;
        const tx = ox + dx * half, ty = oy + dy * half;
        g.beginPath();
        g.moveTo(ox - dx * half, oy - dy * half);
        g.lineTo(tx, ty);
        g.stroke();
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(tx - dx * 9 + px * 4, ty - dy * 9 + py * 4);
        g.lineTo(tx - dx * 9 - px * 4, ty - dy * 9 - py * 4);
        g.closePath(); g.fill();
      }
    }

    // 距離リング
    g.strokeStyle = 'rgba(217,176,85,0.16)';
    g.lineWidth = 1;
    for (const r of [75, 150, 225]) {
      g.beginPath(); g.arc(0, 0, r * k, 0, 7); g.stroke();
    }
    // 射程リング
    g.strokeStyle = 'rgba(99,201,138,0.34)';
    g.setLineDash([4, 5]);
    g.beginPath(); g.arc(0, 0, player.range * k, 0, 7); g.stroke();
    g.setLineDash([]);

    // 戦域の外周
    g.strokeStyle = 'rgba(224,96,74,0.42)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(-player.pos.x * k, player.pos.z * k, (player.arenaR || 420) * k, 0, 7);
    g.stroke();

    // 敵
    const dx = (enemy.pos.x - player.pos.x) * k;
    const dz = (enemy.pos.z - player.pos.z) * k;
    // 画面座標： x右, y上(=z前方) → yを反転
    const ex = dx, ey = -dz;
    if (Math.hypot(ex, ey) < R) {
      this.drawBlip(g, ex, ey, enemy.yaw, enemy.alive ? '#e0604a' : '#6b7480', 1.15);
    } else {
      const a = Math.atan2(ey, ex);
      g.fillStyle = '#e0604a';
      g.save();
      g.translate(Math.cos(a) * (R - 8), Math.sin(a) * (R - 8));
      g.rotate(a + Math.PI / 2);
      g.beginPath(); g.moveTo(0, -6); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill();
      g.restore();
    }

    // 自艦
    this.drawBlip(g, 0, 0, player.yaw, '#f0d590', 1.3);
    g.restore();

    // 中心の十字
    g.strokeStyle = 'rgba(255,255,255,0.10)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx - 6, cy); g.lineTo(cx + 6, cy);
    g.moveTo(cx, cy - 6); g.lineTo(cx, cy + 6);
    g.stroke();
  }

  drawBlip(g, x, y, yaw, color, scale) {
    g.save();
    g.translate(x, y);
    // 地図座標（上が世界の+Z）での向き
    g.rotate(yaw);
    g.fillStyle = color;
    g.shadowColor = color; g.shadowBlur = 8;
    const s = 9 * scale;
    g.beginPath();
    g.moveTo(0, -s);
    g.lineTo(s * 0.55, s * 0.75);
    g.lineTo(0, s * 0.42);
    g.lineTo(-s * 0.55, s * 0.75);
    g.closePath();
    g.fill();
    g.restore();
  }
}

// ============================================================
export function showResult(win, player, enemy, timeSec, diff) {
  $('#resTitle').textContent = win ? '勝　利' : '敗　北';
  $('#resTitle').classList.toggle('lose', !win);
  $('#resSub').textContent = win
    ? `${enemy.cfg.name} を撃沈した！（${diff.name}）`
    : `${player.cfg.name} は海の底へ…（${diff.name}）`;

  const acc = player.shotsFired ? (player.shotsHit / player.shotsFired) * 100 : 0;
  const mm = Math.floor(timeSec / 60), ss = Math.floor(timeSec % 60);
  const stats = [
    ['交戦時間', `${mm}:${String(ss).padStart(2, '0')}`, ''],
    ['発射数', `${player.shotsFired}`, '発'],
    ['命中数', `${player.shotsHit}`, '発'],
    ['命中率', acc.toFixed(0), '%'],
    ['縦射', `${player.rakeHits}`, '発'],
    ['鎖弾命中', `${player.chainHits}`, '発'],
    ['敵の帆への損害', `${Math.round(player.sailDealt * 100)}`, '%'],
    ['与ダメージ', `${Math.round(player.damageDealt)}`, ''],
    ['残り耐久', `${Math.ceil(player.hp)}`, ''],
  ];
  const box = $('#resStats');
  box.innerHTML = '';
  for (const [k, v, u] of stats) {
    const d = el('div', 'res-stat');
    d.appendChild(el('em', null, k));
    d.appendChild(el('b', null, `${v}<small>${u}</small>`));
    box.appendChild(d);
  }
}
