// ============================================================
//  船バトル - パーツ定義とステータス計算
// ============================================================

// --- 船体 -----------------------------------------------------
export const HULLS = {
  sloop: {
    id: 'sloop',
    name: 'スループ',
    kana: '小型・快速',
    desc: '軽く小回りが利く快速船。装甲は薄いが逃げ足は一番。',
    length: 15.5, beam: 4.6, draft: 1.9, freeboard: 1.6,
    tonnage: 15,            // 積載余裕（大きいほど重い砲を積んでも遅くならない）
    baseHp: 230,
    baseSpeed: 15.0,        // m/s 相当
    baseTurn: 0.72,         // rad/s
    maxGunsPerSide: 4,
    masts: 2,
    accel: 2.4,
  },
  frigate: {
    id: 'frigate',
    name: 'フリゲート',
    kana: '中型・万能',
    desc: '速度と火力のバランスが良い主力艦。迷ったらこれ。',
    length: 21.5, beam: 6.4, draft: 2.6, freeboard: 2.05,
    tonnage: 32,
    baseHp: 360,
    baseSpeed: 13.0,
    baseTurn: 0.55,
    maxGunsPerSide: 6,
    masts: 3,
    accel: 1.7,
  },
  galleon: {
    id: 'galleon',
    name: 'ガレオン',
    kana: '大型・重装',
    desc: '重厚な浮かぶ要塞。鈍いが撃ち合いでは滅法強い。',
    length: 28.0, beam: 8.4, draft: 3.2, freeboard: 2.6,
    tonnage: 54,
    baseHp: 550,
    baseSpeed: 10.5,
    baseTurn: 0.40,
    maxGunsPerSide: 8,
    masts: 3,
    accel: 1.1,
  },
};

// --- 砲 -------------------------------------------------------
// weight が船を遅くする。大きい砲ほど強いが鈍足になる。
export const CANNONS = {
  light: {
    id: 'light',
    name: '6ポンド砲',
    kana: '軽砲',
    desc: '小さく軽い。連射が速く、動き回りながら削るのに向く。',
    damage: 7, reload: 2.0, range: 118, muzzle: 72,
    weight: 1.0, spread: 0.9, caliber: 0.09, barrelLen: 1.5,
  },
  medium: {
    id: 'medium',
    name: '18ポンド砲',
    kana: '中砲',
    desc: '標準的な艦載砲。射程・威力・連射のバランス型。',
    damage: 14, reload: 3.4, range: 150, muzzle: 78,
    weight: 2.3, spread: 1.2, caliber: 0.13, barrelLen: 2.1,
  },
  heavy: {
    id: 'heavy',
    name: '32ポンド砲',
    kana: '重砲',
    desc: '長射程・高威力。舷を向けた瞬間に勝負が決まる。',
    damage: 25, reload: 5.0, range: 185, muzzle: 86,
    weight: 4.2, spread: 1.7, caliber: 0.17, barrelLen: 2.7,
  },
  carronade: {
    id: 'carronade',
    name: 'カロネード砲',
    kana: '巨砲',
    desc: '短射程の破砕砲。至近距離ならたった一斉射で沈む。',
    damage: 42, reload: 7.0, range: 82, muzzle: 54,
    weight: 6.0, spread: 2.6, caliber: 0.22, barrelLen: 1.4,
  },
};

// --- 帆装 -----------------------------------------------------
// windSens は風の影響の受けやすさ。大きいほど追い風で伸び、風上で止まる。
export const RIGS = {
  light: {
    id: 'light', name: '軽装帆',
    desc: '帆を減らして身軽に。旋回が鋭く、風向きにも振り回されにくい。',
    speed: 0.92, turn: 1.20, sailScale: 0.82, weight: 0, windSens: 0.70,
  },
  standard: {
    id: 'standard', name: '標準帆装',
    desc: '素直な操作感。癖がない。風の読み方をそのまま学べる。',
    speed: 1.00, turn: 1.00, sailScale: 1.00, weight: 1.0, windSens: 1.00,
  },
  tall: {
    id: 'tall', name: '大檣帆装',
    desc: '帆を大きく。追い風なら圧倒的だが、風上にはほとんど上れない。',
    speed: 1.16, turn: 0.84, sailScale: 1.22, weight: 2.4, windSens: 1.32,
  },
};

// 風の影響の強さを言葉にする（UI表示用）
export function windSensLabel(rig) {
  if (rig.windSens < 0.85) return '小';
  if (rig.windSens > 1.15) return '大';
  return '標準';
}

// --- 装甲 -----------------------------------------------------
export const ARMORS = {
  light:    { id: 'light',    name: '軽量船体', desc: '板を薄く。脆いが軽い。',         hp: 0.82, weight: 0 },
  standard: { id: 'standard', name: '標準船体', desc: 'ふつうの装甲。',               hp: 1.00, weight: 1.6 },
  heavy:    { id: 'heavy',    name: '重装甲',   desc: '厚板と鉄帯で補強。硬いが重い。', hp: 1.34, weight: 4.6 },
};

// --- 外見 -----------------------------------------------------
export const HULL_COLORS = [
  { name: 'オーク',     hull: '#6b4a2f', trim: '#c8a03a' },
  { name: 'ブラック',   hull: '#2a2a30', trim: '#d4b455' },
  { name: 'ロイヤル青', hull: '#1f3d6e', trim: '#e0c060' },
  { name: 'ワインレッド', hull: '#6d1f24', trim: '#dcbb5a' },
  { name: 'フォレスト', hull: '#25503a', trim: '#c9a94a' },
  { name: 'アイボリー', hull: '#c9bda2', trim: '#8a6a30' },
  { name: 'パープル',   hull: '#432a63', trim: '#cba24d' },
  { name: 'ゴースト',   hull: '#4a5c60', trim: '#9fd6cf' },
];

export const SAIL_COLORS = [
  { name: '生成り', c: '#e8e0cd' },
  { name: '白',     c: '#f5f2ec' },
  { name: '赤',     c: '#c14a45' },
  { name: '紺',     c: '#33518a' },
  { name: '黒',     c: '#3a3a42' },
  { name: '若草',   c: '#6f9a5c' },
  { name: '黄金',   c: '#d9b455' },
  { name: '桜',     c: '#e6b6be' },
];

export const EMBLEMS = [
  { id: 'none',   name: 'なし' },
  { id: 'cross',  name: '十字' },
  { id: 'stripe', name: '横縞' },
  { id: 'skull',  name: 'どくろ' },
  { id: 'star',   name: '星' },
  { id: 'anchor', name: '錨' },
  { id: 'sun',    name: '太陽' },
  { id: 'wave',   name: '波' },
];

export const FIGUREHEADS = [
  { id: 'none',    name: 'なし' },
  { id: 'dragon',  name: '竜' },
  { id: 'eagle',   name: '鷲' },
  { id: 'mermaid', name: '人魚' },
  { id: 'skull',   name: '髑髏' },
];

// --- 難易度 ---------------------------------------------------
export const DIFFICULTIES = {
  easy: {
    id: 'easy', name: 'よわい', sub: 'EASY',
    desc: '狙いが甘く、動きもぎこちない。操作を覚えるならここから。',
    aimError: 5.2,        // 度
    rangeError: 0.20,     // 距離の誤差率
    reactTime: 1.1,       // 判断の遅さ(秒)
    reloadScale: 1.35,    // 装填が遅い
    damageScale: 0.75,
    hpScale: 0.8,
    speedScale: 0.72,
    lead: 0.35,           // 未来位置の読み(0..1)
    fireDiscipline: 0.55, // 撃つべき時に撃てる確率
    color: '#5bbf72',
  },
  normal: {
    id: 'normal', name: 'ふつう', sub: 'NORMAL',
    desc: 'そこそこ狙ってくる。舷を向け合う正統派の撃ち合いになる。',
    aimError: 2.4, rangeError: 0.09, reactTime: 0.5,
    reloadScale: 1.0, damageScale: 1.0, hpScale: 1.0, speedScale: 1.0,
    lead: 0.8, fireDiscipline: 0.85,
    color: '#e0b040',
  },
  hard: {
    id: 'hard', name: 'つよい', sub: 'HARD',
    desc: '巨大な浮かぶ要塞。至近距離の一斉射は即死級だが、砲の射程は短い。距離を取れ。',
    aimError: 0.9, rangeError: 0.035, reactTime: 0.18,
    reloadScale: 0.82, damageScale: 1.0, hpScale: 1.05, speedScale: 1.08,
    lead: 1.0, fireDiscipline: 0.98,
    color: '#e05a4a',
  },
};

// --- 天候 -----------------------------------------------------
export const WEATHERS = {
  clear: {
    id: 'clear', name: '快晴', desc: '穏やかな昼の海。視界良好。',
    sunDir: [0.42, 0.62, -0.66],
    sunColor: 0xfff3dd, sunIntensity: 3.1,
    skyTop: [0.04, 0.22, 0.88], skyHorizon: [0.46, 0.70, 1.00],
    fogColor: 0xa2c8de, fogDensity: 0.0011,
    waveScale: 1.0, windSpeed: 1.0, cloud: 0.35,
    ambient: 0.85, exposure: 1.05,
  },
  sunset: {
    id: 'sunset', name: '夕焼け', desc: '茜色の海。逆光で敵影が見えにくい。',
    sunDir: [-0.86, 0.15, -0.48],
    sunColor: 0xffb066, sunIntensity: 2.7,
    skyTop: [0.10, 0.14, 0.40], skyHorizon: [1.00, 0.48, 0.24],
    fogColor: 0xd08a63, fogDensity: 0.0018,
    waveScale: 1.15, windSpeed: 1.1, cloud: 0.55,
    ambient: 0.42, exposure: 1.02,
  },
  storm: {
    id: 'storm', name: '荒天', desc: '高波と鉛色の空。船が揺れて狙いが定まらない。',
    sunDir: [0.25, 0.45, -0.85],
    sunColor: 0xb9c4d2, sunIntensity: 1.5,
    skyTop: [0.16, 0.19, 0.24], skyHorizon: [0.44, 0.48, 0.52],
    fogColor: 0x6c757e, fogDensity: 0.0034,
    waveScale: 2.3, windSpeed: 1.9, cloud: 0.95,
    ambient: 0.5, exposure: 1.06,
  },
};

// --- 風 -------------------------------------------------------
// ポイント・オブ・セイル：風上（船首を風に立てた状態）からの角度[度]と速度倍率。
// 90°（真横から風を受ける）を 1.00 の基準にしてある。
export const POINT_OF_SAIL = [
  [0, 0.16], [25, 0.23], [45, 0.55], [70, 0.84], [90, 1.00],
  [115, 1.15], [140, 1.20], [165, 1.13], [180, 1.05],
];

export const WIND = {
  minEff: 0.14,        // どれだけ風上を向いても、これ以下には落ちない
  maxEff: 1.60,
  // 天候の windSpeed（快晴1.0／夕焼け1.1／荒天1.9）から「風の効きの鋭さ」を作る
  strengthBase: 0.80,
  strengthGain: 0.50,
  // 風向のゆらぎ（振幅[rad]と角速度[rad/s]）。合計で ±25°ほど振れる
  shift: [{ amp: 0.28, w: 0.055, ph: 0.0 }, { amp: 0.15, w: 0.021, ph: 1.3 }],
};

// 風上からの角度[rad] → 基準の速度倍率
export function pointOfSail(angleRad) {
  const deg = Math.abs(angleRad) * (180 / Math.PI);
  const T = POINT_OF_SAIL;
  if (deg <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) {
    if (deg <= T[i][0]) {
      const [a0, v0] = T[i - 1], [a1, v1] = T[i];
      return v0 + (v1 - v0) * ((deg - a0) / (a1 - a0));
    }
  }
  return T[T.length - 1][1];
}

// --- レイキング（縦射）-----------------------------------------
// 砲弾の進行方向が相手の船体軸に沿っているほど、貫いた距離が長くなる＝威力が上がる。
export const RAKE = {
  cosMin: Math.cos(35 * Math.PI / 180), // これより船体軸に近ければ縦射扱い
  stern: 2.5,   // 船尾から縦に貫いたときの最大倍率
  bow: 1.8,     // 船首から。舵と船尾楼を抜けない分だけ控えめ
  notify: 1.25, // これ以上で「縦射！」と表示する
};

// --- 弾種 -----------------------------------------------------
// hull / sail / rudder は、砲の威力に対して船体・帆・舵へどれだけ効くかの倍率。
// range と reload は砲本来の射程・装填時間に掛かる。
export const AMMO = {
  round: {
    id: 'round', name: '実弾', key: '1',
    desc: 'ふつうの砲弾。船体を砕いて沈める。',
    hull: 1.0, sail: 0.25, rudder: 1.0,
    range: 1.0, reload: 1.0, pellets: 1, spread: 0, size: 1.0, aimHigh: false,
  },
  chain: {
    id: 'chain', name: '鎖弾', key: '2',
    desc: '2つの弾を鎖でつないだ弾。帆の高さを狙って裂き、船足を奪う。船体にはあまり効かない。',
    hull: 0.25, sail: 1.0, rudder: 0.3,
    range: 0.75, reload: 1.1, pellets: 1, spread: 0.8, size: 1.2, aimHigh: true,
  },
  grape: {
    id: 'grape', name: '散弾', key: '3',
    desc: '小さな鉄球を5つまとめて撃つ。射程は半分だが、至近距離ではいちばん痛い。',
    hull: 0.30, sail: 0.15, rudder: 0.6,
    range: 0.5, reload: 0.9, pellets: 5, spread: 3.0, size: 0.45, aimHigh: false,
  },
};
export const AMMO_ORDER = ['round', 'chain', 'grape'];

// --- 損傷の部位（船体・帆・舵）---------------------------------
// 帆と舵は 0..1 の健全度で持つ。弾の威力 ÷（船体の基本耐久 × pool）だけ減る。
// 帆と舵は乗組員が戦闘中に少しずつ直す（応急修理）。船体は直らない。
export const DAMAGE = {
  sailPool: 0.33,
  rudderPool: 0.22,
  sternZone: 0.28,      // 船尾から船体長のこの割合に当たると舵が傷む
  sailSpeedMin: 0.35,   // 帆が全損しても出せる速度の割合
  rudderTurnMin: 0.30,  // 舵が全損しても残る旋回の割合
  repairSail: 0.010,    // 毎秒の応急修理（帆）
  repairRudder: 0.025,  // 毎秒の応急修理（舵）
  swapReload: 0.5,      // 弾種を替えると、装填時間のこの割合だけ装填しなおしになる
  warn: 0.5,            // 健全度がこれを下回ったら画面で知らせる
};

// --- 既定の船 -------------------------------------------------
export function defaultShip() {
  return {
    name: 'かいぞく丸',
    hull: 'frigate',
    cannon: 'medium',
    gunsPerSide: 4,
    rig: 'standard',
    armor: 'standard',
    colorIdx: 0,
    sailIdx: 0,
    emblem: 'cross',
    emblemColor: '#b33a34',
    figurehead: 'dragon',
    flagIdx: 3,
  };
}

// CPUの艦隊（難易度ごとに見た目と構成を変える）
export function cpuShip(difficulty) {
  if (difficulty === 'easy') {
    return { name: '密輸船 ハイエナ号', hull: 'sloop', cannon: 'light', gunsPerSide: 3,
      rig: 'standard', armor: 'light', colorIdx: 5, sailIdx: 0, emblem: 'stripe',
      emblemColor: '#8a6a30', figurehead: 'none', flagIdx: 2 };
  }
  if (difficulty === 'hard') {
    // 鈍重だが至近距離は即死級。射程82mの外から削るのが攻略法。
    return { name: '黒鮫 レヴィアタン', hull: 'galleon', cannon: 'carronade', gunsPerSide: 4,
      rig: 'standard', armor: 'heavy', colorIdx: 1, sailIdx: 4, emblem: 'skull',
      emblemColor: '#d8d2c4', figurehead: 'skull', flagIdx: 4 };
  }
  return { name: '海賊船 レッドクロウ', hull: 'frigate', cannon: 'medium', gunsPerSide: 4,
    rig: 'standard', armor: 'standard', colorIdx: 3, sailIdx: 2, emblem: 'skull',
    emblemColor: '#efe6d2', figurehead: 'eagle', flagIdx: 2 };
}

// ============================================================
//  ステータス計算
// ============================================================
export function computeStats(cfg) {
  const hull = HULLS[cfg.hull];
  const gun = CANNONS[cfg.cannon];
  const rig = RIGS[cfg.rig];
  const armor = ARMORS[cfg.armor];

  const guns = Math.min(cfg.gunsPerSide, hull.maxGunsPerSide);
  const gunWeight = gun.weight * guns * 2;
  const totalWeight = gunWeight + rig.weight + armor.weight;

  // 積載率。1.0を超えると急激に鈍る
  const load = totalWeight / hull.tonnage;
  const speedPenalty = 1 / (1 + load * 0.60);
  const turnPenalty = 1 / (1 + load * 1.00);

  const speed = hull.baseSpeed * rig.speed * speedPenalty;
  const turn = hull.baseTurn * rig.turn * turnPenalty;
  const hp = Math.round(hull.baseHp * armor.hp);
  const broadside = gun.damage * guns;
  const accel = hull.accel * speedPenalty;

  return {
    hull, gun, rig, armor, guns,
    load,
    speed, turn, hp, accel,
    maxHp: hp,
    broadside,
    reload: gun.reload,
    range: gun.range,
    dps: broadside / gun.reload,
    // 表示用 0..1 正規化
    bars: {
      speed: clamp01((speed - 4) / 12),
      turn: clamp01((turn - 0.05) / 0.55),
      power: clamp01(broadside / 340),
      armorB: clamp01((hp - 150) / 620),
      rate: clamp01(1 - (gun.reload - 1.8) / 5.6),
      rangeB: clamp01((gun.range - 60) / 140),
    },
  };
}

function clamp01(v) { return Math.max(0.02, Math.min(1, v)); }

export function sanitize(cfg) {
  const hull = HULLS[cfg.hull] || HULLS.frigate;
  cfg.gunsPerSide = Math.max(1, Math.min(hull.maxGunsPerSide, cfg.gunsPerSide | 0));
  if (!CANNONS[cfg.cannon]) cfg.cannon = 'medium';
  if (!RIGS[cfg.rig]) cfg.rig = 'standard';
  if (!ARMORS[cfg.armor]) cfg.armor = 'standard';
  cfg.colorIdx = ((cfg.colorIdx | 0) % HULL_COLORS.length + HULL_COLORS.length) % HULL_COLORS.length;
  cfg.sailIdx = ((cfg.sailIdx | 0) % SAIL_COLORS.length + SAIL_COLORS.length) % SAIL_COLORS.length;
  cfg.flagIdx = ((cfg.flagIdx | 0) % SAIL_COLORS.length + SAIL_COLORS.length) % SAIL_COLORS.length;
  return cfg;
}
