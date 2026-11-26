'use strict';

/* ============================================================
   NEON ARENA — игровое ядро
   ============================================================ */
(() => {
  const W = 1200;
  const H = 700;
  const TAU = Math.PI * 2;
  const STEP = 1 / 60;
  const MAX_ALIVE = 22;
  const DASH_CD = 1.1;
  const DASH_TIME = 0.12;
  const OVERCHARGE_TIME = 8;
  const HEAT_DELAY = 0.35;
  const HEAT_UNLOCK = 0.28;

  /* карта и мир */
  let currentMap = DATA.MAPS[0];
  let currentMission = null;
  let WALLS = currentMap.walls;
  let PILLARS = currentMap.pillars;
  let ARENA = { left: 36, top: 36, right: currentMap.w - 36, bottom: currentMap.h - 36 };
  const camera = { x: 0, y: 0 };

  const C = {
    cyan: '#3ee9ff',
    magenta: '#ff3d8b',
    amber: '#ffb648',
    violet: '#b98cff',
    heal: '#63ffb0',
    danger: '#ff4d5e',
    white: '#eaf6ff',
    steam: '#c9d8ea',
  };

  const ENEMY_TYPES = {};
  for (const def of DATA.ENEMIES) ENEMY_TYPES[def.id] = Object.assign({}, def);
  const BOSS_TYPES = {};
  for (const def of DATA.BOSSES) BOSS_TYPES[def.id] = Object.assign({}, def);

  const UPGRADES = [
    {
      id: 'damage', tag: 'ОРУДИЕ', name: 'ТЯЖЁЛЫЙ КАЛИБР',
      desc: 'Урон пуль +15%', max: 5, color: C.magenta,
      apply: (p) => { p.damage *= 1.15; },
    },
    {
      id: 'rate', tag: 'ОРУДИЕ', name: 'ФОРСАЖ',
      desc: 'Скорострельность +12%', max: 5, color: C.cyan,
      apply: (p) => { p.fireRate *= 1.12; },
    },
    {
      id: 'velocity', tag: 'ОРУДИЕ', name: 'УСКОРИТЕЛЬ',
      desc: 'Скорость и размер пуль +18%', max: 3, color: C.violet,
      apply: (p) => { p.bulletSpeed *= 1.18; p.bulletR += 0.35; },
    },
    {
      id: 'thermal', tag: 'ОРУДИЕ', name: 'ТЕРМОКОНТУР',
      desc: 'Нагрев за выстрел −18%', max: 4, color: C.amber,
      apply: (p) => { p.heatPerShot *= 0.82; },
    },
    {
      id: 'cooling', tag: 'ОРУДИЕ', name: 'КРИО-КОНТУР',
      desc: 'Скорость охлаждения +30%', max: 3, color: C.cyan,
      apply: (p) => { p.cooling *= 1.3; },
    },
    {
      id: 'hp', tag: 'КОРПУС', name: 'БРОНЯ',
      desc: 'Макс. HP +20 и лечение +25', max: 5, color: C.heal,
      apply: (p) => { p.maxHp += 20; p.hp = Math.min(p.maxHp, p.hp + 25); },
    },
    {
      id: 'speed', tag: 'КОРПУС', name: 'ДВИГАТЕЛИ',
      desc: 'Скорость корабля +8%', max: 4, color: C.cyan,
      apply: (p) => { p.speed *= 1.08; },
    },
    {
      id: 'dash', tag: 'КОРПУС', name: 'ФАЗОВЫЙ ПРИВОД',
      desc: 'Перезарядка рывка −15%', max: 3, color: C.violet,
      apply: (p) => { p.dashCdMax *= 0.85; },
    },
    {
      id: 'magnet', tag: 'КОРПУС', name: 'МАГНИТНЫЙ ЗАХВАТ',
      desc: 'Радиус подбора +35%, лечение +4', max: 3, color: C.heal,
      apply: (p) => { p.magnet *= 1.35; p.pickupHeal += 4; },
    },
    {
      id: 'overcharge', tag: 'ОРУДИЕ', name: 'ИМПУЛЬС+',
      desc: 'Длительность импульса +2.5 с', max: 3, color: C.amber,
      apply: (p) => { p.overchargeTime += 2.5; },
    },
  ];
  const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

  /* ---------- карта / коллизии мира ---------- */
  function setCurrentMap(map, mission) {
    currentMap = map;
    currentMission = mission || null;
    WALLS = map.walls;
    PILLARS = map.pillars;
    ARENA = { left: 36, top: 36, right: map.w - 36, bottom: map.h - 36 };
    camera.x = 0;
    camera.y = 0;
  }

  function mapCenter() {
    return { x: currentMap.w / 2, y: currentMap.h / 2 };
  }

  function findPlayerSpawn() {
    const c = mapCenter();
    const offsets = [
      [0, 150], [170, 80], [-170, 80], [0, -170], [230, 0], [-230, 0],
      [0, 280], [300, 160], [-300, 160], [300, -160], [-300, -160], [0, -300],
    ];
    for (const [ox, oy] of offsets) {
      const x = U.clamp(c.x + ox, ARENA.left + 30, ARENA.right - 30);
      const y = U.clamp(c.y + oy, ARENA.top + 30, ARENA.bottom - 30);
      if (circleHitsWorld(x, y, 20)) continue;
      if (crystals.some((cr) => !cr.dead && U.dist(x, y, cr.x, cr.y) < cr.r + 40)) continue;
      return { x, y };
    }
    return { x: U.clamp(c.x + 250, ARENA.left + 30, ARENA.right - 30), y: c.y };
  }

  function circleHitsWorld(x, y, r) {
    for (const w of WALLS) {
      if (U.circleRect(x, y, r, w)) return true;
    }
    for (const p of PILLARS) {
      if (U.dist2(x, y, p.x, p.y) < (r + p.r) * (r + p.r)) return true;
    }
    return false;
  }

  function resolvePillars(ent) {
    for (const p of PILLARS) {
      const dx = ent.x - p.x;
      const dy = ent.y - p.y;
      const d2 = dx * dx + dy * dy;
      const min = ent.r + p.r;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.001;
        const depth = min - d;
        ent.x += (dx / d) * depth;
        ent.y += (dy / d) * depth;
      }
    }
  }

  function segmentHitsPillar(x1, y1, x2, y2, pillar) {
    return U.segCircleT(x1, y1, x2, y2, pillar.x, pillar.y, pillar.r) >= 0;
  }

  function lineClearWorld(x1, y1, x2, y2) {
    for (const w of WALLS) {
      if (U.segRectT(x1, y1, x2, y2, w) >= 0) return false;
    }
    for (const p of PILLARS) {
      if (segmentHitsPillar(x1, y1, x2, y2, p)) return false;
    }
    return true;
  }

  function clampToArena(ent) {
    ent.x = U.clamp(ent.x, ARENA.left + ent.r, ARENA.right - ent.r);
    ent.y = U.clamp(ent.y, ARENA.top + ent.r, ARENA.bottom - ent.r);
  }

  /* ---------- DOM ---------- */
  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const stage = $('stage');

  const ui = {
    stage,
    hud: $('hud'),
    hpFill: $('hp-fill'),
    hpNum: $('hp-num'),
    dashFill: $('dash-fill'),
    heatRow: $('heat-row'),
    heatFill: $('heat-fill'),
    heatLabel: $('heat-label'),
    overRow: $('over-row'),
    overFill: $('over-fill'),
    waveNum: $('wave-num'),
    waveLeft: $('wave-left'),
    score: $('score'),
    best: $('best'),
    hudCoins: $('hud-coins'),
    combo: $('combo'),
    comboMult: $('combo-mult'),
    comboFill: $('combo-fill'),
    hint: $('hint'),
    banner: $('wave-banner'),
    damage: $('damage-flash'),
    toast: $('toast'),
    titleBest: $('title-best'),
    titleMeta: $('title-meta'),
    hudShip: $('hud-ship'),
    hudMap: $('hud-map'),
    waveTotal: $('wave-total'),
    abilityRow: $('ability-row'),
    abilityName: $('ability-name'),
    abilityFill: $('ability-fill'),
    objective: $('objective'),
    bossWrap: $('boss-wrap'),
    bossName: $('boss-name'),
    bossFill: $('boss-fill'),
    minimap: $('minimap'),
    touchUi: $('touch-ui'),
    stickMove: $('stick-move'),
    stickMoveKnob: $('stick-move-knob'),
    stickAim: $('stick-aim'),
    stickAimKnob: $('stick-aim-knob'),
    stickAimCaption: $('stick-aim-caption'),
    touchAbility: $('touch-ability'),
    touchDash: $('touch-dash'),
    touchPause: $('touch-pause'),
    overWave: $('over-wave'),
    overScore: $('over-score'),
    overBest: $('over-best'),
    overEyebrow: $('over-eyebrow'),
    overCoins: $('over-coins'),
    recordNote: $('record-note'),
    screenTitle: $('screen-title'),
    screenMaps: $('screen-maps'),
    screenShips: $('screen-ships'),
    screenCodex: $('screen-codex'),
    screenPause: $('screen-pause'),
    screenOver: $('screen-over'),
    screenUpgrade: $('screen-upgrade'),
    screenVictory: $('screen-victory'),
    upgradeCards: $('upgrade-cards'),
    upgradeWave: $('upgrade-wave'),
    upgradeCoins: $('upgrade-coins'),
    buildList: $('build-list'),
    mapGrid: $('map-grid'),
    mapTabs: $('map-tabs'),
    tabSurvival: $('tab-survival'),
    tabMissions: $('tab-missions'),
    shipGrid: $('ship-grid'),
    shipSector: $('ship-sector'),
    codexList: $('codex-list'),
    codexDetail: $('codex-detail'),
    codexProgress: $('codex-progress'),
    codexTabEnemies: $('codex-tab-enemies'),
    codexTabBosses: $('codex-tab-bosses'),
    pauseMap: $('pause-map'),
    victoryEyebrow: $('victory-eyebrow'),
    victoryTitle: $('victory-title'),
    victorySub: $('victory-sub'),
    victoryWaves: $('victory-waves'),
    victoryScore: $('victory-score'),
    victoryKills: $('victory-kills'),
    victoryRecord: $('victory-record'),
    victoryCoins: $('victory-coins'),
    btnPlay: $('btn-play'),
    btnHangar: $('btn-hangar'),
    btnCodex: $('btn-codex'),
    btnMapsBack: $('maps-back'),
    btnShipBack: $('ship-back'),
    btnShipStart: $('ship-start'),
    btnCodexBack: $('codex-back'),
    btnResume: $('btn-resume'),
    btnRestart: $('btn-restart'),
    btnAgain: $('btn-again'),
    btnMenu: $('btn-menu'),
    btnPauseCodex: $('btn-pause-codex'),
    btnPauseMenu: $('btn-pause-menu'),
    btnVictoryAgain: $('btn-victory-again'),
    btnVictoryMenu: $('btn-victory-menu'),
    mute: $('mute-btn'),
    error: $('error-overlay'),
  };

  /* ---------- состояние ---------- */
  const params = new URLSearchParams(location.search);
  const seedParam = Number.parseInt(params.get('seed'), 10);

  const touchParam = params.get('touch');
  const touchMode = touchParam === '1'
    ? true
    : touchParam === '0'
      ? false
      : (('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0);
  const touch = {
    moveX: 0,
    moveY: 0,
    aimX: 1,
    aimY: 0,
    aimActive: false,
    firing: false,
    aimHeld: false,
    autoAim: false,
    autoFireTimer: 0,
    dash: false,
    ability: false,
  };
  let autoAimTarget = null;

  const game = {
    player: null,
    score: 0,
    kills: 0,
    best: 0,
    coins: 0,
    ownedShips: [DATA.SHIPS[0].id],
    runCoins: 0,
    lastWaveReward: 0,
    lastCompletionReward: 0,
    streak: 0,
    comboTimer: 0,
    comboMult: 1,
    god: false,
    runs: 0,
    rng: Number.isFinite(seedParam) ? U.mulberry32(seedParam) : Math.random,
    spawned: { drone: 0, sentry: 0, brute: 0 },
    upgrades: {},
    overheats: 0,
    bot: { active: false, mx: 0, my: 0, dash: false, fire: false, ability: false },
    mode: 'survival',
    mapId: DATA.MAPS[0].id,
    missionId: null,
    shipId: DATA.SHIPS[0].id,
    mapTab: 'survival',
    codexTab: 'enemies',
    codexReturn: 'title',
    codexSelected: null,
    codex: {},
    objectiveDone: false,
    victoryTimer: 0,
    bossSeen: false,
    bossKilled: false,
    bossesKilled: 0,
  };

  const bullets = [];
  const ebullets = [];
  const enemies = [];
  const pickups = [];
  const crystals = [];
  const turrets = [];
  const mines = [];
  const dust = [];

  const keys = new Set();
  const mouse = { x: 760, y: 330, sx: 760, sy: 330, down: false, inside: true };

  let state = 'TITLE';
  let time = 0;
  let ambT = 0;
  let timeScale = 1;
  let hitstop = 0;
  let dyingTimer = 0;
  let acc = 0;
  let hintTimer = 0;
  let hudLow = false;
  let lastFrame = performance.now();
  let lastHudPaint = 0;

  const hudCache = {
    hp: null, score: null, wave: null, left: null, best: null, coins: null, combo: null, overheated: null, map: null,
  };
  let upgradeOptions = [];

  /* ---------- утилиты ---------- */
  function loadBest() {
    try {
      return Number.parseInt(localStorage.getItem('neon.highscore') || '0', 10) || 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBest(value) {
    try {
      localStorage.setItem('neon.highscore', String(value));
    } catch (e) { /* ignore */ }
  }

  function loadCoins() {
    try {
      return Math.max(0, Number.parseInt(localStorage.getItem('neon.coins') || '0', 10) || 0);
    } catch (e) {
      return 0;
    }
  }

  function saveCoins() {
    try {
      localStorage.setItem('neon.coins', String(Math.max(0, Math.floor(game.coins))));
    } catch (e) { /* ignore */ }
  }

  function loadOwnedShips() {
    const starter = DATA.SHIPS[0].id;
    try {
      const raw = localStorage.getItem('neon.ships');
      const parsed = raw ? JSON.parse(raw) : null;
      const owned = Array.isArray(parsed)
        ? parsed.filter((id) => DATA.SHIPS.some((s) => s.id === id))
        : [];
      if (!owned.includes(starter)) owned.unshift(starter);
      return [...new Set(owned)];
    } catch (e) {
      return [starter];
    }
  }

  function saveOwnedShips() {
    try {
      localStorage.setItem('neon.ships', JSON.stringify(game.ownedShips));
    } catch (e) { /* ignore */ }
  }

  function isShipOwned(id) {
    return id === DATA.SHIPS[0].id || game.ownedShips.includes(id);
  }

  function shipPrice(ship) {
    return Math.max(0, ship.price || 0);
  }

  function grantCoins(amount, label) {
    amount = Math.max(0, Math.round(amount));
    if (!amount) return;
    game.coins += amount;
    game.runCoins += amount;
    saveCoins();
    updateCoinUI();
    if (label) showToast('◆ +' + U.formatInt(amount) + ' МОНЕТ · ' + label);
  }

  function updateCoinUI() {
    if (ui.hudCoins) ui.hudCoins.textContent = U.formatInt(game.coins);
    if (ui.upgradeCoins) {
      ui.upgradeCoins.textContent = '◆ +' + U.formatInt(game.lastWaveReward || 0) +
        ' МОНЕТ · БАЛАНС ' + U.formatInt(game.coins);
    }
    if (ui.victoryCoins) {
      ui.victoryCoins.textContent = '◆ +' + U.formatInt(game.lastCompletionReward || 0) +
        ' МОНЕТ · БАЛАНС ' + U.formatInt(game.coins);
    }
    if (ui.overCoins) {
      ui.overCoins.textContent = '◆ ЗАРАБОТАНО ' + U.formatInt(game.runCoins) +
        ' · БАЛАНС ' + U.formatInt(game.coins);
    }
    if (ui.titleMeta) updateTitleMeta();
  }

  function loadCodex() {
    try {
      const raw = localStorage.getItem('neon.codex');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveCodex() {
    try {
      localStorage.setItem('neon.codex', JSON.stringify(game.codex));
    } catch (e) { /* ignore */ }
  }

  function codexCount() {
    return Object.keys(game.codex).filter((id) => (game.codex[id] || 0) > 0).length;
  }

  function recordStudy(id, name) {
    const first = !(game.codex[id] > 0);
    game.codex[id] = (game.codex[id] || 0) + 1;
    saveCodex();
    if (first) {
      showToast('ЖУРНАЛ · ' + name + ' ИЗУЧЕН');
    }
  }

  function showToast(text) {
    if (!ui.toast) return;
    ui.toast.textContent = text;
    ui.toast.classList.remove('show');
    void ui.toast.offsetWidth;
    ui.toast.classList.add('show');
  }

  function currentShip() {
    return DATA.SHIPS.find((s) => s.id === game.shipId) || DATA.SHIPS[0];
  }

  function showError(message) {
    if (!ui.error) return;
    ui.error.hidden = false;
    ui.error.textContent = 'ОШИБКА: ' + message;
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(1, Math.round(rect.width * dpr));
    const ch = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  function pointerToView(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left) * (W / r.width),
      y: (clientY - r.top) * (H / r.height),
    };
  }

  function syncMouseWorld() {
    mouse.x = mouse.sx + camera.x;
    mouse.y = mouse.sy + camera.y;
  }

  /* ---------- фон и карта ---------- */
  function drawMapLights() {
    const p = currentMap.palette;
    const pulse = 0.5 + 0.5 * Math.sin(ambT * 0.55);
    const points = [
      { x: currentMap.w * 0.28, y: currentMap.h * 0.3, color: p.accent, size: 520, a: 0.05 + pulse * 0.02 },
      { x: currentMap.w * 0.74, y: currentMap.h * 0.7, color: p.accent2, size: 580, a: 0.045 + (1 - pulse) * 0.02 },
      { x: currentMap.w * 0.5, y: currentMap.h * 0.5, color: p.accent, size: 460, a: 0.025 },
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of points) {
      if (s.x + s.size / 2 < camera.x || s.x - s.size / 2 > camera.x + W ||
          s.y + s.size / 2 < camera.y || s.y - s.size / 2 > camera.y + H) continue;
      ctx.globalAlpha = s.a;
      ctx.drawImage(FX.glow(s.color), s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
    }
    ctx.restore();
  }

  function drawGrid() {
    const p = currentMap.palette;
    const step = 40;
    const x0 = Math.floor((camera.x - step) / step) * step;
    const y0 = Math.floor((camera.y - step) / step) * step;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= camera.x + W + step; x += step) {
      ctx.moveTo(x + 0.5, camera.y);
      ctx.lineTo(x + 0.5, camera.y + H);
    }
    for (let y = y0; y <= camera.y + H + step; y += step) {
      ctx.moveTo(camera.x, y + 0.5);
      ctx.lineTo(camera.x + W, y + 0.5);
    }
    ctx.strokeStyle = p.grid;
    ctx.stroke();

    ctx.beginPath();
    for (let x = Math.floor(camera.x / 200) * 200; x <= camera.x + W + 200; x += 200) {
      ctx.moveTo(x + 0.5, camera.y);
      ctx.lineTo(x + 0.5, camera.y + H);
    }
    for (let y = Math.floor(camera.y / 200) * 200; y <= camera.y + H + 200; y += 200) {
      ctx.moveTo(camera.x, y + 0.5);
      ctx.lineTo(camera.x + W, y + 0.5);
    }
    ctx.strokeStyle = p.grid2;
    ctx.stroke();
  }

  function drawMapDecor() {
    const m = currentMap;
    const p = m.palette;
    const cx = m.w / 2;
    const cy = m.h / 2;
    ctx.save();
    ctx.strokeStyle = U.hexA(p.accent, 0.055);
    ctx.lineWidth = 1;

    if (m.style === 'arena') {
      for (const r of [150, 232, 318]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
      }
      ctx.setLineDash([3, 12]);
      ctx.strokeStyle = U.hexA(p.accent2, 0.06);
      ctx.beginPath();
      ctx.arc(cx, cy, 275, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (m.style === 'cross') {
      ctx.strokeStyle = U.hexA(p.accent, 0.06);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(160, 120);
      ctx.lineTo(m.w - 160, m.h - 120);
      ctx.moveTo(m.w - 160, 120);
      ctx.lineTo(160, m.h - 120);
      ctx.stroke();
      ctx.strokeStyle = U.hexA(p.accent2, 0.07);
      ctx.setLineDash([10, 18]);
      ctx.beginPath();
      ctx.arc(cx, cy, 260, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (m.style === 'industrial') {
      ctx.strokeStyle = U.hexA(p.accent, 0.07);
      for (const y of [300, 470, 760, 1040, 1200]) {
        ctx.beginPath();
        ctx.moveTo(80, y);
        ctx.lineTo(m.w - 80, y);
        ctx.stroke();
      }
      ctx.strokeStyle = U.hexA(p.accent2, 0.08);
      for (const x of [380, 870, 1730, 2220]) {
        ctx.beginPath();
        ctx.moveTo(x, 80);
        ctx.lineTo(x, m.h - 80);
        ctx.stroke();
      }
      ctx.setLineDash([16, 10]);
      ctx.strokeStyle = U.hexA(p.accent2, 0.09);
      ctx.beginPath();
      ctx.arc(cx, cy, 340, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (m.style === 'orbit') {
      ctx.strokeStyle = U.hexA(p.accent, 0.07);
      for (const r of [300, 430, 620]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
      }
      ctx.setLineDash([2, 14]);
      ctx.strokeStyle = U.hexA(p.accent2, 0.11);
      ctx.beginPath();
      ctx.arc(cx, cy, 520, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = U.hexA('#cfe9ff', 0.16);
      for (let i = 0; i < 90; i++) {
        const sx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * m.w;
        const sy = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1 * m.h;
        if (sx < camera.x - 20 || sx > camera.x + W + 20 || sy < camera.y - 20 || sy > camera.y + H + 20) continue;
        ctx.fillRect(sx, sy, 1.2, 1.2);
      }
    } else if (m.style === 'core') {
      for (const r of [220, 330, 470]) {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.strokeStyle = U.hexA(p.accent2, 0.06);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
        ctx.lineTo(cx + Math.cos(a) * 760, cy + Math.sin(a) * 760);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawSpawnPads() {
    const p = currentMap.palette;
    for (const [px, py] of currentMap.spawns) {
      if (px < camera.x - 80 || px > camera.x + W + 80 || py < camera.y - 80 || py > camera.y + H + 80) continue;
      ctx.save();
      ctx.strokeStyle = U.hexA(p.accent2, 0.14);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 44, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([5, 9]);
      ctx.beginPath();
      ctx.arc(px, py, 56, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = U.hexA(p.accent, 0.16);
      ctx.beginPath();
      ctx.moveTo(px - 12, py);
      ctx.lineTo(px + 12, py);
      ctx.moveTo(px, py - 12);
      ctx.lineTo(px, py + 12);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawWalls() {
    const p = currentMap.palette;
    for (const w of WALLS) {
      if (w.x + w.w < camera.x - 30 || w.x > camera.x + W + 30 ||
          w.y + w.h < camera.y - 30 || w.y > camera.y + H + 30) continue;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.18;
      ctx.drawImage(FX.glow(p.accent), w.x - 14, w.y - 14, w.w + 28, w.h + 28);
      ctx.restore();

      ctx.fillStyle = 'rgba(10,18,32,0.97)';
      ctx.fillRect(w.x, w.y, w.w, w.h);

      ctx.strokeStyle = U.hexA(p.accent, 0.55);
      ctx.lineWidth = 1.3;
      ctx.strokeRect(w.x + 0.7, w.y + 0.7, w.w - 1.4, w.h - 1.4);

      ctx.strokeStyle = U.hexA(p.accent, 0.12);
      ctx.lineWidth = 1;
      ctx.strokeRect(w.x + 6, w.y + 6, w.w - 12, w.h - 12);

      const edge = ctx.createLinearGradient(w.x, 0, w.x + w.w, 0);
      edge.addColorStop(0, U.hexA(p.accent, 0));
      edge.addColorStop(0.5, U.hexA(p.accent, 0.8));
      edge.addColorStop(1, U.hexA(p.accent, 0));
      ctx.fillStyle = edge;
      ctx.fillRect(w.x, w.y - 0.5, w.w, 1.6);

      ctx.fillStyle = U.hexA(p.accent2, 0.75);
      ctx.fillRect(w.x + 8, w.y + w.h - 4, 14, 2);
      ctx.fillRect(w.x + w.w - 22, w.y + 2, 14, 2);

      if (currentMap.style === 'industrial' && w.w > 80 && w.h > 26) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
        ctx.clip();
        ctx.strokeStyle = 'rgba(255,154,77,0.08)';
        ctx.lineWidth = 4;
        for (let x = w.x - w.h; x < w.x + w.w + w.h; x += 22) {
          ctx.beginPath();
          ctx.moveTo(x, w.y + w.h);
          ctx.lineTo(x + w.h, w.y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function drawPillars() {
    const p = currentMap.palette;
    for (const pl of PILLARS) {
      if (pl.x + pl.r < camera.x - 30 || pl.x - pl.r > camera.x + W + 30 ||
          pl.y + pl.r < camera.y - 30 || pl.y - pl.r > camera.y + H + 30) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.22;
      const gs = pl.r * 4.2;
      ctx.drawImage(FX.glow(p.accent), pl.x - gs / 2, pl.y - gs / 2, gs, gs);
      ctx.restore();

      const g = ctx.createRadialGradient(pl.x - pl.r * 0.3, pl.y - pl.r * 0.3, 2, pl.x, pl.y, pl.r);
      g.addColorStop(0, 'rgba(22,38,62,0.98)');
      g.addColorStop(1, 'rgba(5,10,18,0.98)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, pl.r, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = U.hexA(p.accent, 0.55);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, pl.r, 0, TAU);
      ctx.stroke();

      ctx.strokeStyle = U.hexA(p.accent, 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, pl.r * 0.58, 0, TAU);
      ctx.stroke();
    }
  }

  function drawMapBorder() {
    const m = currentMap;
    const p = m.palette;
    ctx.strokeStyle = U.hexA(p.accent, 0.28);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 18, m.w - 36, m.h - 36);
    ctx.strokeStyle = U.hexA(p.accent2, 0.14);
    ctx.strokeRect(26, 26, m.w - 52, m.h - 52);

    const corners = [
      [18, 18, 1, 1],
      [m.w - 18, 18, -1, 1],
      [18, m.h - 18, 1, -1],
      [m.w - 18, m.h - 18, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      ctx.strokeStyle = U.hexA(p.accent, 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + sx * 26, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * 26);
      ctx.stroke();
    }
  }

  function drawMapBackground() {
    const p = currentMap.palette;
    ctx.fillStyle = p.bg2;
    ctx.fillRect(camera.x - 12, camera.y - 12, W + 24, H + 24);
    const grad = ctx.createLinearGradient(camera.x, camera.y, camera.x + W * 0.8, camera.y + H);
    grad.addColorStop(0, p.bg1);
    grad.addColorStop(1, p.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(camera.x - 12, camera.y - 12, W + 24, H + 24);
    drawMapLights();
    drawGrid();
    drawMapDecor();
    drawSpawnPads();
    drawWalls();
    drawPillars();
    drawMapBorder();
  }

  function initDust() {
    for (let i = 0; i < 42; i++) {
      dust.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: U.rand(-7, 7),
        vy: U.rand(-11, -3),
        r: U.rand(0.5, 1.7),
        a: U.rand(0.05, 0.2),
        p: Math.random() * TAU,
      });
    }
  }

  function updateAmbient(dt) {
    ambT += dt;
    for (const d of dust) {
      d.x += (d.vx + Math.sin(ambT * 0.4 + d.p) * 3) * dt;
      d.y += d.vy * dt;
      if (d.y < -12) {
        d.y = H + 12;
        d.x = Math.random() * W;
      }
      if (d.x < -12) d.x = W + 12;
      if (d.x > W + 12) d.x = -12;
    }
  }

  function drawDust() {
    const color = currentMap.palette.accent;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const d of dust) {
      const s = d.r * 7;
      ctx.globalAlpha = d.a * (0.65 + 0.35 * Math.sin(ambT * 1.4 + d.p));
      ctx.drawImage(FX.glow(color), d.x - s / 2, d.y - s / 2, s, s);
    }
    ctx.restore();
  }

  function drawMinimap() {
    if (!ui.minimap) return;
    if (currentMap.w <= W && currentMap.h <= H) {
      ui.minimap.style.display = 'none';
      return;
    }
    ui.minimap.style.display = 'block';
    const mc = ui.minimap;
    const mctx = mc.getContext('2d');
    const mw = mc.width;
    const mh = mc.height;
    const sx = mw / currentMap.w;
    const sy = mh / currentMap.h;
    mctx.clearRect(0, 0, mw, mh);
    mctx.fillStyle = 'rgba(3,7,14,0.92)';
    mctx.fillRect(0, 0, mw, mh);

    mctx.fillStyle = 'rgba(100,130,170,0.18)';
    for (const w of WALLS) {
      mctx.fillRect(w.x * sx, w.y * sy, Math.max(1, w.w * sx), Math.max(1, w.h * sy));
    }
    mctx.fillStyle = 'rgba(150,190,230,0.22)';
    for (const p of PILLARS) {
      mctx.beginPath();
      mctx.arc(p.x * sx, p.y * sy, Math.max(1.4, p.r * sx), 0, TAU);
      mctx.fill();
    }

    if (currentMission) {
      for (const c of crystals) {
        mctx.fillStyle = c.dead ? 'rgba(100,120,140,0.35)' : c.color;
        mctx.fillRect(c.x * sx - 2, c.y * sy - 2, 4, 4);
      }
    }

    for (const e of enemies) {
      if (e.dead) continue;
      mctx.fillStyle = e.isBoss ? '#ff4d5e' : U.hexA(e.cfg ? e.cfg.color : C.magenta, 0.8);
      const r = e.isBoss ? 3 : 1.4;
      mctx.beginPath();
      mctx.arc(e.x * sx, e.y * sy, r, 0, TAU);
      mctx.fill();
    }

    const p = game.player;
    if (p && p.alive) {
      mctx.fillStyle = '#ffffff';
      mctx.beginPath();
      mctx.arc(p.x * sx, p.y * sy, 2, 0, TAU);
      mctx.fill();
    }

    mctx.strokeStyle = 'rgba(62,233,255,0.22)';
    mctx.lineWidth = 1;
    mctx.strokeRect(0.5, 0.5, mw - 1, mh - 1);
    mctx.strokeStyle = 'rgba(62,233,255,0.18)';
    mctx.strokeRect(camera.x * sx, camera.y * sy, W * sx, H * sy);
  }

  function drawObjectiveArrow(wx, wy, color, label) {
    const sx = wx - camera.x;
    const sy = wy - camera.y;
    const margin = 64;
    if (sx >= 0 && sx <= W && sy >= 0 && sy <= H) return;
    const cx = W / 2;
    const cy = H / 2;
    const ang = Math.atan2(sy - cy, sx - cx);
    const hw = W / 2 - margin;
    const hh = H / 2 - margin;
    const t = Math.min(
      Math.abs(hw / (Math.cos(ang) || 1e-6)),
      Math.abs(hh / (Math.sin(ang) || 1e-6))
    );
    const ax = cx + Math.cos(ang) * t;
    const ay = cy + Math.sin(ang) * t;
    const dist = Math.round(U.dist(game.player ? game.player.x : cx + camera.x,
      game.player ? game.player.y : cy + camera.y, wx, wy));
    ctx.save();
    ctx.translate(ax, ay);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.75;
    ctx.drawImage(FX.glow(color), -26, -26, 52, 52);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-4, -9);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-4, 9);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = U.hexA(C.white, 0.8);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.rotate(-ang);
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = U.hexA(color, 0.95);
    ctx.fillText(label, 0, 24);
    ctx.font = '400 8px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(220,240,255,0.55)';
    ctx.fillText(dist + ' м', 0, 35);
    ctx.restore();
  }

  function drawObjectives() {
    if (game.mode === 'mission') {
      for (const c of crystals) {
        if (!c.dead) drawObjectiveArrow(c.x, c.y, c.color, c.label);
      }
    }
    for (const e of enemies) {
      if (e.isBoss && !e.dead) {
        drawObjectiveArrow(e.x, e.y, C.danger, 'БОСС');
        break;
      }
    }
    if (waves.queue.length === 0 && enemies.length > 0 && enemies.length <= 2) {
      let nearest = null;
      let nd = Infinity;
      for (const e of enemies) {
        if (e.dead) continue;
        const d = game.player ? U.dist(game.player.x, game.player.y, e.x, e.y) : 0;
        if (d < nd) { nd = d; nearest = e; }
      }
      if (nearest) drawObjectiveArrow(nearest.x, nearest.y, C.danger, 'ЦЕЛЬ');
    }
  }

  function updateCamera(dt) {
    const maxX = Math.max(0, currentMap.w - W);
    const maxY = Math.max(0, currentMap.h - H);
    const p = game.player;
    let leadX = 0;
    let leadY = 0;
    if (p) {
      // camera leads the ship toward aim and movement, so the visible area
      // opens up in front of the player instead of sitting dead-centre.
      const aimLead = 64;
      leadX = Math.cos(p.angle) * aimLead + U.clamp(p.vx * 0.11, -58, 58);
      leadY = Math.sin(p.angle) * aimLead + U.clamp(p.vy * 0.11, -58, 58);
    }
    const tx = U.clamp((p ? p.x + leadX : currentMap.w / 2) - W / 2, 0, maxX);
    const ty = U.clamp((p ? p.y + leadY : currentMap.h / 2) - H / 2, 0, maxY);
    const k = 1 - Math.exp(-7.2 * dt);
    camera.x += (tx - camera.x) * k;
    camera.y += (ty - camera.y) * k;
    if (Math.abs(tx - camera.x) < 0.05) camera.x = tx;
    if (Math.abs(ty - camera.y) < 0.05) camera.y = ty;
    syncMouseWorld();
  }

  /* авто-наведение для тапа по правому стику */
  function nearestCombatTarget() {
    const p = game.player;
    if (!p || !p.alive) return null;
    let best = null;
    let bestD = Infinity;
    for (const e of enemies) {
      if (e.dead || e.active === false) continue;
      const d = U.dist2(p.x, p.y, e.x, e.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) {
      for (const c of crystals) {
        if (c.dead) continue;
        const d = U.dist2(p.x, p.y, c.x, c.y);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
    }
    return best;
  }

  function setAimCaption(auto) {
    if (ui.stickAimCaption) ui.stickAimCaption.textContent = auto ? 'АВТО · ОГОНЬ' : 'ОГОНЬ';
    if (ui.stickAim) ui.stickAim.classList.toggle('auto', !!auto);
  }

  /* ---------- сущности ---------- */
  class Player {
    constructor(x, y, ship) {
      this.ship = ship || DATA.SHIPS[0];
      this.x = x;
      this.y = y;
      this.r = 13;
      this.maxHp = this.ship.hull;
      this.hp = this.ship.hull;
      this.vx = 0;
      this.vy = 0;
      this.speed = this.ship.speed;
      this.angle = -Math.PI / 2;
      this.fireCd = 0;
      this.fireRate = this.ship.fireRate;
      this.damage = 12;
      this.bulletSpeed = 900;
      this.bulletR = 3.4;
      this.heat = 0;
      this.heatPerShot = 0.07 * (this.ship.heatMult || 1);
      this.cooling = 0.55 * (this.ship.coolingMult || 1);
      this.heatDelay = 0;
      this.overheated = false;
      this.dashTime = 0;
      this.dashCd = 0;
      this.dashCdMax = this.ship.dashCd || DASH_CD;
      this.dashDirX = 0;
      this.dashDirY = 0;
      this.invuln = 0;
      this.hitFlash = 0;
      this.recoil = 0;
      this.muzzle = 0;
      this.overcharge = 0;
      this.overchargeTime = OVERCHARGE_TIME;
      this.magnet = 120;
      this.pickupHeal = 15;
      this.alive = true;
      this.engineT = 0;
      this.color = this.ship.color;
      this.accent = this.ship.accent || C.white;
      this.damageReduction = this.ship.damageReduction || 0;
      this.ability = this.ship.ability;
      this.abilityCd = 0;
      this.abilityCdMax = this.ship.ability.cooldown;
      this.abilityTimer = 0;
      this.shieldTime = 0;
      this.phaseTime = 0;
      this.overdriveTime = 0;
      this.damageT = 999;
      this.turretSpawnCd = 0;
    }

    update(dt) {
      if (!this.alive) return;

      if (touchMode && touch.autoFireTimer > 0) {
        touch.autoFireTimer = Math.max(0, touch.autoFireTimer - dt);
        if (touch.autoFireTimer === 0 && !touch.aimHeld) {
          touch.autoAim = false;
          touch.firing = false;
          touch.aimActive = false;
          autoAimTarget = null;
          setAimCaption(false);
        }
      }

      let aim;
      let autoAimHasTarget = true;
      if (touchMode && touch.aimActive) {
        if (touch.autoAim) {
          autoAimTarget = nearestCombatTarget();
          if (autoAimTarget) {
            aim = Math.atan2(autoAimTarget.y - this.y, autoAimTarget.x - this.x);
            touch.aimX = Math.cos(aim);
            touch.aimY = Math.sin(aim);
          } else {
            autoAimHasTarget = false;
            aim = this.angle;
          }
        } else {
          autoAimTarget = null;
          aim = Math.atan2(touch.aimY, touch.aimX);
        }
      } else {
        autoAimTarget = null;
        aim = Math.atan2(mouse.y - this.y, mouse.x - this.x);
      }
      this.angle = aim;

      let ix = 0;
      let iy = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;

      if (game.bot.active) {
        ix = game.bot.mx;
        iy = game.bot.my;
      } else if (touchMode && (Math.abs(touch.moveX) > 0.06 || Math.abs(touch.moveY) > 0.06)) {
        ix = touch.moveX;
        iy = touch.moveY;
      }

      const il = Math.hypot(ix, iy);
      if (il > 1) {
        ix /= il;
        iy /= il;
      }

      this.dashCd = Math.max(0, this.dashCd - dt);
      this.invuln = Math.max(0, this.invuln - dt);
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      this.muzzle = Math.max(0, this.muzzle - dt);
      this.recoil = Math.max(0, this.recoil - dt * 42);
      this.overcharge = Math.max(0, this.overcharge - dt);
      this.abilityCd = Math.max(0, this.abilityCd - dt);
      this.abilityTimer = Math.max(0, this.abilityTimer - dt);
      this.shieldTime = Math.max(0, this.shieldTime - dt);
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      this.overdriveTime = Math.max(0, this.overdriveTime - dt);
      this.damageT += dt;
      if (this.ship.id === 'engineer' && this.damageT > 4 && this.hp < this.maxHp) {
        this.hp = Math.min(this.maxHp, this.hp + 1.2 * dt);
      }
      const speedMul = this.phaseTime > 0 ? 1.25 : 1;

      // тепло: после серии выстрелов оружие блокируется до остывания
      this.heatDelay = Math.max(0, this.heatDelay - dt);
      if (this.heatDelay <= 0) {
        this.heat = Math.max(0, this.heat - this.cooling * dt);
        if (this.overheated && this.heat <= HEAT_UNLOCK) {
          this.overheated = false;
          FX.text(this.x, this.y - 34, 'ОХЛАЖДЁН', { color: C.cyan, size: 11, life: 0.55 });
          SFX.play('click');
        }
      }
      if (this.overheated && Math.random() < 0.45) {
        FX.spawn(
          this.x + Math.cos(this.angle) * 9 + U.rand(-4, 4),
          this.y + Math.sin(this.angle) * 9 + U.rand(-4, 4),
          {
            color: C.steam,
            size: U.rand(1.1, 2.6),
            life: U.rand(0.3, 0.75),
            speed: U.rand(8, 28),
            angle: U.rand(0, TAU),
            vx: U.rand(-12, 12),
            vy: U.rand(-55, -18),
            drag: 1.8,
          }
        );
      }

      if (this.dashTime > 0) {
        this.dashTime -= dt;
        const sp = 1120;
        this.x += this.dashDirX * sp * dt;
        this.y += this.dashDirY * sp * dt;
        FX.spawn(this.x - this.dashDirX * 9, this.y - this.dashDirY * 9, {
          color: this.color,
          size: U.rand(1.4, 3.2),
          life: U.rand(0.15, 0.32),
          speed: U.rand(15, 70),
          angle: Math.atan2(-this.dashDirY, -this.dashDirX),
          drag: 4.5,
        });
        if (Math.random() < 0.4) {
          FX.spawn(this.x, this.y, {
            color: C.white,
            size: U.rand(0.8, 1.6),
            life: 0.18,
            speed: 25,
            drag: 5,
          });
        }
      } else {
        const k = 1 - Math.exp(-14 * dt);
        this.vx += (ix * this.speed * speedMul - this.vx) * k;
        this.vy += (iy * this.speed * speedMul - this.vy) * k;
        this.x += this.vx * dt;
        this.y += this.vy * dt;

        const speed = Math.hypot(this.vx, this.vy);
        this.engineT -= dt;
        if (speed > 55 && this.engineT <= 0) {
          this.engineT = 0.028;
          const back = this.angle + Math.PI;
          FX.spawn(
            this.x + Math.cos(back) * 12 + U.rand(-2.5, 2.5),
            this.y + Math.sin(back) * 12 + U.rand(-2.5, 2.5),
            {
              color: Math.random() < 0.25 ? C.white : this.color,
              size: U.rand(0.9, 2.1),
              life: U.rand(0.12, 0.3),
              speed: U.rand(20, 85),
              angle: back + U.rand(-0.4, 0.4),
              drag: 3.4,
            }
          );
        }
      }

      const touchDashRequest = touchMode && touch.dash;
      touch.dash = false;
      const wantDash = keys.has('Space') || (game.bot.active && game.bot.dash) || touchDashRequest;
      if (wantDash && this.dashCd <= 0 && this.dashTime <= 0) {
        let dx = ix;
        let dy = iy;
        if (il < 0.1) {
          dx = Math.cos(aim);
          dy = Math.sin(aim);
        }
        const dl = Math.hypot(dx, dy) || 1;
        this.dashDirX = dx / dl;
        this.dashDirY = dy / dl;
        this.dashTime = DASH_TIME;
        this.dashCd = this.dashCdMax;
        this.invuln = Math.max(this.invuln, 0.18);
        FX.ring(this.x, this.y, { color: this.color, r0: 8, r1: 44, life: 0.28, width: 2 });
        FX.burst(this.x, this.y, this.color, 8, { speed: [40, 170], size: [0.8, 2] });
        FX.shake(2.5);
        SFX.play('dash');
      }

      this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
      this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);
      for (const w of WALLS) U.resolveCircleRect(this, w);
      resolvePillars(this);
      resolveCrystals(this);
      this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
      this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);

      const touchAbilityRequest = touchMode && touch.ability;
      touch.ability = false;
      const wantAbility = keys.has('KeyE') || (game.bot.active && game.bot.ability) || touchAbilityRequest;
      if (wantAbility && this.abilityCd <= 0) this.activateAbility();

      this.fireCd -= dt;
      const touchFireRequest = touchMode && touch.firing &&
        (!touch.autoAim || autoAimHasTarget);
      if (
        (mouse.down || (game.bot.active && game.bot.fire) || touchFireRequest) &&
        this.fireCd <= 0 &&
        !this.overheated
      ) {
        this.shoot(aim);
      }
    }

    activateAbility() {
      if (!this.alive || this.abilityCd > 0) return;
      const ab = this.ability;
      this.abilityCd = ab.cooldown;
      this.abilityTimer = ab.duration || 0;
      if (ab.id === 'overdrive') {
        this.overdriveTime = ab.duration;
        this.heat = 0;
        this.heatDelay = 0;
        FX.ring(this.x, this.y, { color: this.color, r0: 8, r1: 90, life: 0.5, width: 3 });
        FX.text(this.x, this.y - 38, 'ФОРСАЖ', { color: this.color, size: 14, life: 1 });
        SFX.play('ability');
      } else if (ab.id === 'shield') {
        this.shieldTime = ab.duration;
        FX.ring(this.x, this.y, { color: this.color, r0: 10, r1: 120, life: 0.55, width: 4 });
        FX.text(this.x, this.y - 38, 'ЭГИДА', { color: this.color, size: 14, life: 1 });
        SFX.play('shield');
      } else if (ab.id === 'phase') {
        this.phaseTime = ab.duration;
        this.invuln = Math.max(this.invuln, ab.duration);
        FX.ring(this.x, this.y, { color: this.color, r0: 8, r1: 100, life: 0.5, width: 3 });
        FX.text(this.x, this.y - 38, 'ФАЗА', { color: this.color, size: 14, life: 1 });
        SFX.play('ability');
      } else if (ab.id === 'turret') {
        turrets.push(new Turret(
          this.x - Math.cos(this.angle) * 18,
          this.y - Math.sin(this.angle) * 18,
          ab.duration
        ));
        FX.ring(this.x, this.y, { color: this.color, r0: 8, r1: 70, life: 0.45, width: 2 });
        FX.text(this.x, this.y - 38, 'ТУРЕЛЬ', { color: this.color, size: 14, life: 1 });
        SFX.play('ability');
      } else if (ab.id === 'nova') {
        this.nova();
      }
    }

    nova() {
      const radius = 300;
      const damage = 160;
      for (const e of enemies) {
        if (e.dead || !e.active) continue;
        if (U.dist(this.x, this.y, e.x, e.y) <= radius + e.r) {
          const a = U.angleTo(this.x, this.y, e.x, e.y);
          e.vx += Math.cos(a) * 180;
          e.vy += Math.sin(a) * 180;
          e.hit(damage, e.x, e.y);
        }
      }
      for (const c of crystals) {
        if (!c.dead && U.dist(this.x, this.y, c.x, c.y) <= radius + c.r) {
          hitCrystal(c, 60, c.x, c.y);
        }
      }
      ebullets.length = 0;
      FX.shake(12);
      FX.ring(this.x, this.y, { color: C.magenta, r0: 10, r1: radius, life: 0.8, width: 5 });
      FX.ring(this.x, this.y, { color: C.white, r0: 4, r1: radius * 0.7, life: 0.5, width: 2 });
      FX.burst(this.x, this.y, C.magenta, 40, {
        speed: [80, 460],
        life: [0.3, 0.9],
        size: [1.2, 3.8],
      });
      FX.text(this.x, this.y - 42, 'НОВА', { color: C.magenta, size: 16, life: 1.1 });
      SFX.play('nova');
    }

    shoot(aim) {
      const over = this.overcharge > 0;
      const hot = this.heat > 0.62;
      const color = over || hot ? C.amber : this.color;
      const rate = this.fireRate * (this.overdriveTime > 0 ? 1.5 : 1);
      this.fireCd = (1 / rate) * (over ? 0.78 : 1);
      const mx = this.x + Math.cos(aim) * 20;
      const my = this.y + Math.sin(aim) * 20;
      const bx = this.x + Math.cos(aim) * 6;
      const by = this.y + Math.sin(aim) * 6;
      const offsets = over ? [-0.145, 0, 0.145] : [0];
      for (const off of offsets) {
        const a = aim + off + U.rand(-0.02, 0.02);
        bullets.push(
          new Bullet(bx, by, a, this.bulletSpeed, this.damage, this.bulletR, color, 'player')
        );
      }
      this.recoil = 2.6;
      this.muzzle = 0.07;

      const heatAdd = this.heatPerShot * (this.overdriveTime > 0 ? 0.5 : 1);
      this.heat = Math.min(1, this.heat + heatAdd);
      this.heatDelay = HEAT_DELAY;
      if (this.heat >= 1 && !this.overheated) {
        this.overheated = true;
        game.overheats++;
        FX.burst(mx, my, C.steam, 10, {
          angle: aim,
          spread: 1.1,
          speed: [30, 150],
          life: [0.3, 0.8],
          size: [1.1, 2.8],
        });
        FX.text(this.x, this.y - 38, 'ПЕРЕГРЕВ', { color: C.danger, size: 13, life: 1.1 });
        FX.shake(3);
        SFX.play('overheat');
      }

      FX.burst(mx, my, color, 3, {
        angle: aim,
        spread: 0.45,
        speed: [50, 230],
        life: [0.07, 0.2],
        size: [0.9, 2.1],
      });
      FX.spawn(mx, my, {
        color: C.white,
        size: 3.4,
        life: 0.07,
        speed: 8,
      });
      SFX.play('shoot');
    }

    takeDamage(dmg) {
      if (!this.alive || game.god || this.invuln > 0 || this.phaseTime > 0 || game.victoryTimer > 0) return false;
      if (this.shieldTime > 0) {
        FX.ring(this.x, this.y, { color: this.color, r0: this.r + 8, r1: this.r + 34, life: 0.3, width: 2 });
        FX.burst(this.x, this.y, this.color, 6, { speed: [30, 140], life: [0.1, 0.3], size: [0.8, 1.8] });
        return false;
      }
      const applied = dmg * (1 - this.damageReduction);
      this.hp -= applied;
      this.damageT = 0;
      this.invuln = 0.9;
      this.hitFlash = 0.24;
      game.streak = 0;
      game.comboTimer = 0;
      game.comboMult = 1;
      FX.shake(10);
      FX.burst(this.x, this.y, C.danger, 18, {
        speed: [70, 330],
        life: [0.25, 0.7],
        size: [1.2, 3.2],
      });
      FX.ring(this.x, this.y, { color: C.danger, r0: 6, r1: 74, life: 0.38, width: 3 });
      FX.text(this.x, this.y - 30, '-' + Math.round(applied), { color: C.danger, size: 16 });
      SFX.play('hurt');
      flashDamage();
      if (this.hp <= 0) {
        this.hp = 0;
        this.die();
      }
      return true;
    }

    die() {
      if (!this.alive) return;
      this.alive = false;
      FX.shake(17);
      FX.burst(this.x, this.y, C.cyan, 46, {
        speed: [60, 540],
        life: [0.35, 1.05],
        size: [1.4, 4.4],
      });
      FX.burst(this.x, this.y, C.white, 18, {
        speed: [40, 380],
        life: [0.25, 0.8],
        size: [1, 3],
      });
      FX.burst(this.x, this.y, C.magenta, 22, {
        speed: [60, 420],
        life: [0.3, 0.9],
        size: [1.2, 3.6],
      });
      FX.ring(this.x, this.y, { color: C.cyan, r0: 8, r1: 190, life: 0.7, width: 5 });
      FX.ring(this.x, this.y, { color: C.magenta, r0: 4, r1: 120, life: 0.5, width: 3 });
      SFX.play('brute');
      state = 'DYING';
      resetTouchInput();
      timeScale = 0.35;
      dyingTimer = 1.4;
      mouse.down = false;
      game.bot.fire = false;
      lowHpOff();
    }
  }

  class Bullet {
    constructor(x, y, angle, speed, damage, r, color, owner) {
      this.x = x;
      this.y = y;
      this.px = x;
      this.py = y;
      this.vx = Math.cos(angle) * speed;
      this.vy = Math.sin(angle) * speed;
      this.damage = damage;
      this.r = r;
      this.color = color;
      this.owner = owner;
      this.life = 1.4;
      this.dead = false;
    }

    update(dt) {
      const px = this.x;
      const py = this.y;
      this.px = px;
      this.py = py;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.life -= dt;
      if (this.life <= 0) {
        this.dead = true;
        return;
      }

      let wallT = 2;
      for (const w of WALLS) {
        const t = U.segRectT(px, py, this.x, this.y, w);
        if (t >= 0 && t < wallT) wallT = t;
      }
      for (const pl of PILLARS) {
        const t = U.segCircleT(px, py, this.x, this.y, pl.x, pl.y, pl.r + this.r * 0.6);
        if (t >= 0 && t < wallT) wallT = t;
      }

      if (this.owner === 'player') {
        let target = null;
        let targetT = 2;
        let targetKind = 'enemy';
        for (const e of enemies) {
          if (e.dead || !e.active) continue;
          const t = U.segCircleT(px, py, this.x, this.y, e.x, e.y, e.r);
          if (t >= 0 && t < targetT) {
            targetT = t;
            target = e;
            targetKind = 'enemy';
          }
        }
        for (const c of crystals) {
          if (c.dead) continue;
          const t = U.segCircleT(px, py, this.x, this.y, c.x, c.y, c.r);
          if (t >= 0 && t < targetT) {
            targetT = t;
            target = c;
            targetKind = 'crystal';
          }
        }
        if (target && targetT <= wallT) {
          const hx = px + (this.x - px) * targetT;
          const hy = py + (this.y - py) * targetT;
          this.dead = true;
          if (targetKind === 'crystal') hitCrystal(target, this.damage, hx, hy);
          else target.hit(this.damage, hx, hy);
          return;
        }
      } else {
        const p = game.player;
        if (p && p.alive && p.invuln <= 0) {
          const t = U.segCircleT(px, py, this.x, this.y, p.x, p.y, p.r + this.r);
          if (t >= 0 && t <= wallT) {
            this.dead = true;
            FX.burst(p.x, p.y, C.magenta, 7, {
              speed: [50, 220],
              life: [0.15, 0.4],
              size: [1, 2.4],
            });
            p.takeDamage(this.damage);
            return;
          }
        }
      }

      if (wallT <= 1) {
        this.dead = true;
        const hx = px + (this.x - px) * wallT;
        const hy = py + (this.y - py) * wallT;
        FX.burst(hx, hy, this.color, 5, {
          speed: [30, 170],
          life: [0.1, 0.3],
          size: [0.8, 1.8],
        });
        return;
      }

      if (
        this.x < ARENA.left - 60 ||
        this.x > ARENA.right + 60 ||
        this.y < ARENA.top - 60 ||
        this.y > ARENA.bottom + 60
      ) {
        this.dead = true;
      }
    }
  }

  class Turret {
    constructor(x, y, life) {
      this.x = x;
      this.y = y;
      this.r = 12;
      this.life = life;
      this.maxLife = life;
      this.angle = -Math.PI / 2;
      this.fireCd = 0;
      this.t = 0;
      this.dead = false;
    }

    update(dt) {
      this.t += dt;
      this.life -= dt;
      if (this.life <= 0) {
        this.dead = true;
        FX.ring(this.x, this.y, { color: C.heal, r0: 4, r1: 46, life: 0.35, width: 2 });
        return;
      }
      this.fireCd -= dt;
      let target = null;
      let bd = 460;
      for (const e of enemies) {
        if (e.dead || !e.active) continue;
        const d = U.dist(this.x, this.y, e.x, e.y);
        if (d < bd && lineClearWorld(this.x, this.y, e.x, e.y)) {
          bd = d;
          target = e;
        }
      }
      if (target) {
        this.angle = Math.atan2(target.y - this.y, target.x - this.x);
        if (this.fireCd <= 0) {
          this.fireCd = 0.32;
          const a = this.angle + U.rand(-0.03, 0.03);
          const mx = this.x + Math.cos(a) * 16;
          const my = this.y + Math.sin(a) * 16;
          bullets.push(new Bullet(mx, my, a, 820, 8, 2.6, C.heal, 'player'));
          FX.burst(mx, my, C.heal, 2, {
            angle: a,
            spread: 0.35,
            speed: [30, 120],
            life: [0.05, 0.14],
            size: [0.8, 1.6],
          });
        }
      } else {
        this.angle += dt * 1.2;
      }
    }

    draw() {
      const pulse = 0.6 + 0.4 * Math.sin(this.t * 5);
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.28;
      ctx.drawImage(FX.glow(C.heal), -32, -32, 64, 64);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.rotate(this.angle);
      ctx.strokeStyle = C.heal;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const x = Math.cos(a) * 11;
        const y = Math.sin(a) * 11;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(6,18,16,0.9)';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(4, -3);
      ctx.lineTo(18, 0);
      ctx.lineTo(4, 3);
      ctx.closePath();
      ctx.fillStyle = C.white;
      ctx.fill();
      ctx.rotate(-this.angle);
      ctx.globalAlpha = 0.3 + pulse * 0.4;
      ctx.strokeStyle = C.heal;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 17, -Math.PI / 2, -Math.PI / 2 + TAU * (this.life / this.maxLife));
      ctx.stroke();
      ctx.restore();
    }
  }

  class Mine {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.r = 10;
      this.life = 20;
      this.arm = 0.7;
      this.t = U.rand(0, TAU);
      this.dead = false;
      this.vx = U.rand(-14, 14);
      this.vy = U.rand(-14, 14);
    }

    update(dt) {
      this.t += dt;
      this.life -= dt;
      this.arm = Math.max(0, this.arm - dt);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.vx *= Math.exp(-1.6 * dt);
      this.vy *= Math.exp(-1.6 * dt);
      if (this.life <= 0) {
        this.dead = true;
        return;
      }
      if (this.arm <= 0) {
        const p = game.player;
        if (p && p.alive && U.dist(this.x, this.y, p.x, p.y) < 58) {
          this.dead = true;
          FX.shake(7);
          FX.ring(this.x, this.y, { color: C.amber, r0: 4, r1: 110, life: 0.4, width: 3 });
          FX.burst(this.x, this.y, C.amber, 18, {
            speed: [50, 330],
            life: [0.2, 0.7],
            size: [1, 3],
          });
          p.takeDamage(18);
          SFX.play('brute');
        }
      }
    }

    draw() {
      const armed = this.arm <= 0;
      const pulse = 0.5 + 0.5 * Math.sin(this.t * (armed ? 8 : 3));
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.2 + pulse * 0.2;
      ctx.drawImage(FX.glow(C.amber), -30, -30, 60, 60);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.rotate(this.t * 0.7);
      ctx.strokeStyle = armed ? C.amber : 'rgba(200,150,80,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
        ctx.lineTo(Math.cos(a) * 11, Math.sin(a) * 11);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, TAU);
      ctx.globalAlpha = 0.25 + pulse * 0.3;
      ctx.stroke();
      ctx.restore();
    }
  }

  class Enemy {
    constructor(type, x, y, hpMult, speedMult) {
      const cfg = ENEMY_TYPES[type] || ENEMY_TYPES.hound;
      this.type = type;
      this.cfg = cfg;
      this.x = x;
      this.y = y;
      this.lastX = x;
      this.lastY = y;
      this.vx = 0;
      this.vy = 0;
      this.r = cfg.r;
      this.hp = Math.max(1, cfg.hp * (hpMult || 1));
      this.maxHp = this.hp;
      this.speed = cfg.speed * (speedMult || 1);
      this.dead = false;
      this.active = false;
      this.spawnT = 0.6;
      this.t = U.rand(0, 10);
      this.rot = U.rand(0, TAU);
      this.phase = U.rand(0, TAU);
      this.strafe = Math.random() < 0.5 ? -1 : 1;
      this.hitFlash = 0;
      this.fireTimer = U.rand(0.7, 1.8);
      this.charge = 0;
      this.touchCd = 0;
      this.stuckT = 0;
      this.state = 'idle';
      this.stateT = 0;
      this.shieldMax = cfg.behavior === 'shield' ? Math.round(42 * (hpMult || 1)) : 0;
      this.shieldHp = this.shieldMax;
      this.shieldT = 0;
      this.summonT = U.rand(2.4, 4);
      this.mineT = U.rand(2, 3.5);
      this.burstLeft = 0;
      this.burstT = 0;
      this.spiral = U.rand(0, TAU);
      this.healTarget = null;
      this.leapX = 0;
      this.leapY = 0;
      this.exploded = false;
      this.noDrop = false;
      this.isBoss = false;
      this.expireT = cfg.behavior === 'turret' ? 45 : 0;
    }

    seek(dt, p, mult = 1, strafe = 0, accel = 3.4) {
      if (!p) {
        this.vx *= Math.exp(-2 * dt);
        this.vy *= Math.exp(-2 * dt);
        return;
      }
      const a = U.angleTo(this.x, this.y, p.x, p.y);
      let tx = Math.cos(a) * this.speed * mult;
      let ty = Math.sin(a) * this.speed * mult;
      if (strafe) {
        tx += Math.cos(a + Math.PI / 2) * this.speed * strafe;
        ty += Math.sin(a + Math.PI / 2) * this.speed * strafe;
      }
      const k = 1 - Math.exp(-accel * dt);
      this.vx += (tx - this.vx) * k;
      this.vy += (ty - this.vy) * k;
    }

    holdDistance(dt, p, min, max, strafe = 0, accel = 3.4) {
      if (!p) {
        this.vx *= Math.exp(-2 * dt);
        this.vy *= Math.exp(-2 * dt);
        return;
      }
      const dx = p.x - this.x;
      const dy = p.y - this.y;
      const d = Math.hypot(dx, dy) || 1;
      let tx;
      let ty;
      if (d > max) {
        tx = (dx / d) * this.speed;
        ty = (dy / d) * this.speed;
      } else if (d < min) {
        tx = (-dx / d) * this.speed;
        ty = (-dy / d) * this.speed;
      } else {
        tx = (-dy / d) * this.speed * strafe;
        ty = (dx / d) * this.speed * strafe;
      }
      const k = 1 - Math.exp(-accel * dt);
      this.vx += (tx - this.vx) * k;
      this.vy += (ty - this.vy) * k;
    }

    shoot(angle, speed, damage, r) {
      const mx = this.x + Math.cos(angle) * (this.r + 6);
      const my = this.y + Math.sin(angle) * (this.r + 6);
      ebullets.push(new Bullet(mx, my, angle, speed, damage, r, this.cfg.color, 'enemy'));
      FX.burst(mx, my, this.cfg.color, 3, {
        angle,
        spread: 0.35,
        speed: [30, 160],
        life: [0.06, 0.18],
        size: [0.8, 1.8],
      });
    }

    explode() {
      if (this.exploded) return;
      this.exploded = true;
      const p = game.player;
      if (p && p.alive && U.dist(this.x, this.y, p.x, p.y) < 155) {
        p.takeDamage(24);
      }
      FX.shake(7);
      FX.ring(this.x, this.y, { color: C.amber, r0: 6, r1: 150, life: 0.45, width: 3 });
      FX.burst(this.x, this.y, C.amber, 26, {
        speed: [60, 430],
        life: [0.25, 0.8],
        size: [1.2, 3.4],
      });
      SFX.play('brute');
    }

    update(dt) {
      if (this.dead) return;
      this.t += dt;
      this.rot += (this.cfg.spin || 1.2) * dt;
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      this.touchCd = Math.max(0, this.touchCd - dt);

      if (this.spawnT > 0) {
        this.spawnT -= dt;
        if (this.spawnT <= 0) {
          this.spawnT = 0;
          this.active = true;
          FX.ring(this.x, this.y, { color: this.cfg.color, r0: 6, r1: this.r + 34, life: 0.35, width: 2.5 });
          FX.burst(this.x, this.y, this.cfg.color, 10, {
            speed: [30, 180],
            life: [0.15, 0.4],
            size: [1, 2.4],
          });
        }
        return;
      }

      const p = game.player;
      const targetable = p && p.alive;

      if (this.expireT > 0) {
        this.expireT -= dt;
        if (this.expireT <= 0) {
          this.hp = 0;
          this.die();
          return;
        }
      }

      if (this.shieldMax > 0) {
        this.shieldT += dt;
        if (this.shieldT > 2.5 && this.shieldHp < this.shieldMax) {
          this.shieldHp = Math.min(this.shieldMax, this.shieldHp + 10 * dt);
        }
      }

      switch (this.cfg.behavior) {
        case 'hound': {
          if (targetable) {
            const a = U.angleTo(this.x, this.y, p.x, p.y);
            const wob = Math.sin(this.t * 2.6 + this.phase) * this.speed * 0.4;
            const k = 1 - Math.exp(-3.4 * dt);
            const tx = Math.cos(a) * this.speed + Math.cos(a + Math.PI / 2) * wob;
            const ty = Math.sin(a) * this.speed + Math.sin(a + Math.PI / 2) * wob;
            this.vx += (tx - this.vx) * k;
            this.vy += (ty - this.vy) * k;
          } else {
            this.seek(dt, null);
          }
          break;
        }
        case 'brute': {
          if (targetable) {
            const pulse = 1 + Math.sin(this.t * 2 + this.phase) * 0.12;
            this.seek(dt, p, pulse, 0, 2.6);
          } else {
            this.seek(dt, null);
          }
          break;
        }
        case 'sentry': {
          if (!targetable) { this.seek(dt, null); break; }
          if (!lineClearWorld(this.x, this.y, p.x, p.y)) this.seek(dt, p, 1, 0, 3.4);
          else this.holdDistance(dt, p, 270, 410, this.strafe, 3.6);
          const d = U.dist(this.x, this.y, p.x, p.y);
          this.fireTimer -= dt;
          if (this.charge > 0) {
            this.charge -= dt;
            if (this.charge <= 0) {
              this.charge = 0;
              const a = Math.atan2(p.y - this.y, p.x - this.x);
              this.shoot(a, 290, 10, 4.6);
              this.fireTimer = 2 + Math.random() * 0.7;
              FX.ring(this.x, this.y, { color: this.cfg.color, r0: 2, r1: 24, life: 0.28, width: 2 });
              SFX.play('enemyShoot');
            }
          } else if (this.fireTimer <= 0 && d < 560 && lineClearWorld(this.x, this.y, p.x, p.y)) {
            this.charge = 0.38;
            SFX.play('click');
          }
          break;
        }
        case 'darter': {
          if (!targetable) {
            this.seek(dt, null);
            break;
          }
          if (this.state === 'idle') {
            this.seek(dt, p, 0.6, this.strafe * 0.25, 3.2);
            this.fireTimer -= dt;
            if (this.fireTimer <= 0 && U.dist(this.x, this.y, p.x, p.y) < 560) {
              this.state = 'windup';
              this.stateT = 0.38;
              this.vx *= 0.2;
              this.vy *= 0.2;
            }
          } else if (this.state === 'windup') {
            this.stateT -= dt;
            if (this.stateT <= 0) {
              const a = Math.atan2(p.y - this.y, p.x - this.x);
              this.vx = Math.cos(a) * 760;
              this.vy = Math.sin(a) * 760;
              this.state = 'lunge';
              this.stateT = 0.34;
              FX.ring(this.x, this.y, { color: this.cfg.color, r0: 4, r1: 30, life: 0.3, width: 2 });
            }
          } else {
            this.stateT -= dt;
            if (this.stateT <= 0) {
              this.state = 'idle';
              this.fireTimer = U.rand(1.4, 2.4);
            }
          }
          break;
        }
        case 'sniper': {
          if (!targetable) { this.seek(dt, null); break; }
          if (!lineClearWorld(this.x, this.y, p.x, p.y)) this.seek(dt, p, 1, 0, 3);
          else this.holdDistance(dt, p, 430, 620, this.strafe, 2.6);
          const d = U.dist(this.x, this.y, p.x, p.y);
          this.fireTimer -= dt;
          if (this.charge > 0) {
            this.charge -= dt;
            if (this.charge <= 0) {
              this.charge = 0;
              const a = Math.atan2(p.y - this.y, p.x - this.x);
              this.shoot(a, 720, 16, 5);
              this.fireTimer = U.rand(2.4, 3.4);
              FX.shake(2);
            }
          } else if (this.fireTimer <= 0 && d < 850 && lineClearWorld(this.x, this.y, p.x, p.y)) {
            this.charge = 0.85;
          }
          break;
        }
        case 'splitter': {
          this.seek(dt, p, 0.85, Math.sin(this.t * 1.4) * 0.25, 2.8);
          break;
        }
        case 'bomber': {
          if (!targetable) break;
          this.seek(dt, p, 1.05, 0, 3.2);
          if (U.dist(this.x, this.y, p.x, p.y) < 78) {
            this.hp = 0;
            this.die();
          }
          break;
        }
        case 'shield': {
          this.seek(dt, p, 0.9, this.strafe * 0.2, 2.8);
          break;
        }
        case 'summoner': {
          if (!targetable) { this.seek(dt, null); break; }
          if (!lineClearWorld(this.x, this.y, p.x, p.y)) this.seek(dt, p, 1, 0, 3);
          else this.holdDistance(dt, p, 330, 500, this.strafe, 2.6);
          this.summonT -= dt;
          if (this.summonT <= 0 && enemies.length < 20) {
            this.summonT = U.rand(3.6, 5);
            for (const off of [-0.8, 0.8]) {
              const a = this.angleToPlayer() + off;
              const spawn = new Enemy(
                'hound',
                this.x + Math.cos(a) * (this.r + 18),
                this.y + Math.sin(a) * (this.r + 18),
                0.7,
                1.1
              );
              spawn.noDrop = true;
              spawn.spawnT = 0.35;
              enemies.push(spawn);
              game.spawned.hound = (game.spawned.hound || 0) + 1;
            }
            FX.ring(this.x, this.y, { color: this.cfg.color, r0: 6, r1: 58, life: 0.4, width: 2 });
            SFX.play('enemyShoot');
          }
          break;
        }
        case 'healer': {
          if (targetable && !lineClearWorld(this.x, this.y, p.x, p.y)) this.seek(dt, p, 1, 0, 3);
          else this.holdDistance(dt, p, 300, 420, this.strafe, 2.8);
          this.healTarget = null;
          let best = null;
          let bestRatio = 0.98;
          for (const o of enemies) {
            if (o === this || o.dead || !o.active) continue;
            const ratio = o.hp / o.maxHp;
            if (ratio < bestRatio && U.dist(this.x, this.y, o.x, o.y) < 290) {
              bestRatio = ratio;
              best = o;
            }
          }
          this.healTarget = best;
          if (best) {
            best.hp = Math.min(best.maxHp, best.hp + 9 * dt);
            if (Math.random() < 0.1) {
              FX.spawn(best.x, best.y - best.r, {
                color: C.heal,
                size: U.rand(0.8, 1.6),
                life: 0.35,
                speed: 10,
                vy: -30,
                drag: 2,
              });
            }
          }
          break;
        }
        case 'orbiter': {
          if (!targetable) { this.seek(dt, null); break; }
          if (!lineClearWorld(this.x, this.y, p.x, p.y)) this.seek(dt, p, 1, 0, 3.6);
          else this.holdDistance(dt, p, 195, 250, this.strafe, 4.2);
          this.fireTimer -= dt;
          if (this.burstLeft > 0) {
            this.burstT -= dt;
            if (this.burstT <= 0) {
              this.burstT = 0.14;
              this.burstLeft--;
              const a = Math.atan2(p.y - this.y, p.x - this.x) + U.rand(-0.03, 0.03);
              this.shoot(a, 300, 8, 3.8);
            }
          } else if (this.fireTimer <= 0) {
            this.burstLeft = 3;
            this.burstT = 0;
            this.fireTimer = U.rand(2.1, 2.9);
          }
          break;
        }
        case 'minelayer': {
          if (!targetable) { this.seek(dt, null); break; }
          if (!lineClearWorld(this.x, this.y, p.x, p.y)) this.seek(dt, p, 1, 0, 3);
          else this.holdDistance(dt, p, 280, 390, this.strafe, 2.8);
          this.mineT -= dt;
          if (this.mineT <= 0) {
            this.mineT = U.rand(3.2, 4.6);
            mines.push(new Mine(this.x, this.y));
            FX.burst(this.x, this.y, C.amber, 5, {
              speed: [20, 90],
              life: [0.15, 0.35],
              size: [0.8, 1.6],
            });
          }
          break;
        }
        case 'leaper': {
          if (!targetable) {
            this.seek(dt, null);
            break;
          }
          if (this.state === 'idle') {
            this.seek(dt, p, 0.55, this.strafe * 0.2, 2.8);
            this.fireTimer -= dt;
            if (this.fireTimer <= 0 && U.dist(this.x, this.y, p.x, p.y) < 480) {
              this.state = 'windup';
              this.stateT = 0.78;
              this.leapX = p.x;
              this.leapY = p.y;
              this.vx *= 0.15;
              this.vy *= 0.15;
              FX.ring(this.leapX, this.leapY, { color: this.cfg.color, r0: 8, r1: 54, life: 0.7, width: 2 });
            }
          } else if (this.state === 'windup') {
            this.stateT -= dt;
            if (this.stateT <= 0) {
              const a = Math.atan2(this.leapY - this.y, this.leapX - this.x);
              this.vx = Math.cos(a) * 760;
              this.vy = Math.sin(a) * 760;
              this.state = 'leap';
              this.stateT = 0.42;
            }
          } else {
            this.stateT -= dt;
            if (this.stateT <= 0) {
              this.state = 'idle';
              this.fireTimer = U.rand(1.8, 3);
              FX.ring(this.x, this.y, { color: this.cfg.color, r0: 4, r1: 56, life: 0.35, width: 2 });
            }
          }
          break;
        }
        case 'turret': {
          if (targetable) {
            this.vx = 0;
            this.vy = 0;
            this.fireTimer -= dt;
            if (this.fireTimer <= 0) {
              this.fireTimer = 2.4;
              const base = Math.atan2(p.y - this.y, p.x - this.x);
              for (let i = 0; i < 8; i++) {
                this.shoot(base + (i / 8) * TAU, 230, 7, 3.6);
              }
              FX.ring(this.x, this.y, { color: this.cfg.color, r0: 8, r1: 42, life: 0.3, width: 2 });
              SFX.play('enemyShoot');
            }
          }
          break;
        }
        case 'spinner': {
          this.seek(dt, p, 0.5, Math.sin(this.t * 0.7) * 0.3, 2);
          if (!targetable) break;
          this.fireTimer -= dt;
          if (this.fireTimer <= 0) {
            this.fireTimer = 0.16;
            this.spiral += 0.42;
            this.shoot(this.spiral, 235, 8, 4);
          }
          break;
        }
        default: {
          this.seek(dt, p, 1, 0, 3);
          break;
        }
      }

      this.applyPhysics(dt, targetable ? p : null);
    }

    angleToPlayer() {
      const p = game.player;
      if (!p) return 0;
      return Math.atan2(p.y - this.y, p.x - this.x);
    }

    applyPhysics(dt, p) {
      if (this.dead) return;
      const isTurret = this.cfg.behavior === 'turret';

      if (!isTurret) {
        for (const o of enemies) {
          if (o === this || o.dead || !o.active) continue;
          const dx = this.x - o.x;
          const dy = this.y - o.y;
          const minD = this.r + o.r + 6;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD * minD && d2 > 0.0001) {
            const d = Math.sqrt(d2);
            const f = ((minD - d) / minD) * 55 * dt;
            this.x += (dx / d) * f;
            this.y += (dy / d) * f;
          }
        }

        for (const w of WALLS) {
          const nx = U.clamp(this.x, w.x, w.x + w.w);
          const ny = U.clamp(this.y, w.y, w.y + w.h);
          const dx = this.x - nx;
          const dy = this.y - ny;
          const d = Math.hypot(dx, dy);
          const margin = this.r + 30;
          if (d < margin && d > 0.001) {
            const f = (margin - d) / margin;
            this.vx += (dx / d) * f * 900 * dt;
            this.vy += (dy / d) * f * 900 * dt;
          }
        }
        for (const pl of PILLARS) {
          const dx = this.x - pl.x;
          const dy = this.y - pl.y;
          const d = Math.hypot(dx, dy);
          const margin = this.r + pl.r + 26;
          if (d < margin && d > 0.001) {
            const f = (margin - d) / margin;
            this.vx += (dx / d) * f * 900 * dt;
            this.vy += (dy / d) * f * 900 * dt;
          }
        }
      }

      if (!isTurret) {
        this.x += this.vx * dt;
        this.y += this.vy * dt;
      }

      for (const w of WALLS) U.resolveCircleRect(this, w);
      resolvePillars(this);
      resolveCrystals(this);
      this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
      this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);

      this.stuckT += dt;
      if (this.stuckT > 1.15) {
        const moved = U.dist(this.x, this.y, this.lastX, this.lastY);
        if (moved < 10 && (!p || U.dist(this.x, this.y, p.x, p.y) > 100)) {
          const center = mapCenter();
          const a = U.angleTo(this.x, this.y, p ? p.x : center.x, p ? p.y : center.y) +
            (Math.PI / 2) * this.strafe;
          this.vx = Math.cos(a) * this.speed * 1.5;
          this.vy = Math.sin(a) * this.speed * 1.5;
        }
        this.lastX = this.x;
        this.lastY = this.y;
        this.stuckT = 0;
      }

      if (p && this.touchCd <= 0 && this.cfg.touch > 0) {
        const d = U.dist(this.x, this.y, p.x, p.y);
        if (d < this.r + p.r) {
          this.touchCd = 0.55;
          const a = U.angleTo(p.x, p.y, this.x, this.y);
          this.vx += Math.cos(a) * 140;
          this.vy += Math.sin(a) * 140;
          p.takeDamage(this.cfg.touch);
        }
      }
    }

    hit(dmg, hx, hy) {
      if (this.dead || !this.active) return;
      if (this.shieldHp > 0) {
        this.shieldHp -= dmg;
        this.shieldT = 0;
        FX.burst(hx, hy, this.cfg.color, 4, {
          speed: [50, 210],
          life: [0.1, 0.3],
          size: [0.8, 2],
        });
        if (this.shieldHp <= 0) {
          this.shieldHp = 0;
          FX.ring(this.x, this.y, { color: this.cfg.color, r0: 8, r1: 52, life: 0.35, width: 2 });
          SFX.play('hit');
        }
        return;
      }
      this.hp -= dmg;
      this.hitFlash = 0.09;
      FX.burst(hx, hy, this.cfg.color, 4, {
        speed: [60, 260],
        life: [0.1, 0.3],
        size: [0.9, 2.2],
      });
      FX.burst(hx, hy, C.white, 2, {
        speed: [40, 180],
        life: [0.06, 0.18],
        size: [0.7, 1.4],
      });
      SFX.play('hit');
      if (this.hp <= 0) this.die();
    }

    die() {
      if (this.dead) return;
      this.dead = true;
      const cfg = this.cfg;
      const points = Math.round(cfg.score * game.comboMult);
      game.score += points;
      game.kills++;
      game.streak++;
      game.comboTimer = 3;
      game.comboMult = Math.min(4, 1 + 0.25 * Math.floor(game.streak / 4));

      const big = this.type === 'brute' || cfg.behavior === 'shield';
      FX.burst(this.x, this.y, cfg.color, big ? 42 : 22, {
        speed: [50, big ? 460 : 320],
        life: [0.25, big ? 0.9 : 0.65],
        size: [1, big ? 4 : 3],
      });
      FX.burst(this.x, this.y, C.white, big ? 10 : 6, {
        speed: [40, 300],
        life: [0.15, 0.5],
        size: [0.8, 2.4],
      });
      FX.ring(this.x, this.y, {
        color: cfg.color,
        r0: 6,
        r1: big ? 130 : 62,
        life: big ? 0.55 : 0.4,
        width: big ? 4 : 2.5,
      });
      FX.text(this.x, this.y - this.r - 12, '+' + U.formatInt(points), {
        color: cfg.color,
        size: big ? 19 : 14,
        life: 1,
      });
      FX.shake(big ? 10 : 3.6);
      if (big) {
        hitstop = Math.max(hitstop, 0.04);
        SFX.play('brute');
      } else {
        SFX.play('kill');
      }

      if (cfg.behavior === 'bomber') this.explode();
      if (cfg.behavior === 'splitter' && enemies.length < 24) {
        for (const off of [-0.7, 0.7]) {
          const a = U.angleTo(this.x, this.y, game.player.x, game.player.y) + off;
          const mini = new Enemy(
            'hound',
            this.x + Math.cos(a) * 18,
            this.y + Math.sin(a) * 18,
            0.55,
            1.2
          );
          mini.noDrop = true;
          mini.spawnT = 0.3;
          enemies.push(mini);
          game.spawned.hound = (game.spawned.hound || 0) + 1;
        }
      }

      if (!this.noDrop) maybeDrop(this.x, this.y);
      recordStudy(cfg.id, cfg.name);
    }
  }

  class Boss {
    constructor(def, x, y, wave) {
      this.def = def;
      this.cfg = def;
      this.name = def.name;
      this.isBoss = true;
      this.x = x;
      this.y = y;
      this.r = def.r;
      this.hp = def.hp * (1 + 0.045 * Math.max(0, (wave || def.wave) / 10 - 1));
      this.maxHp = this.hp;
      this.speed = def.speed;
      this.score = def.score;
      this.touch = def.touch;
      this.dead = false;
      this.active = false;
      this.spawnT = 1.2;
      this.t = 0;
      this.rot = U.rand(0, TAU);
      this.phase = 0;
      this.attackT = 1.6;
      this.auxT = 4;
      this.aux2T = 3;
      this.spiralA = U.rand(0, TAU);
      this.shieldTime = 0;
      this.shieldCd = 7;
      this.hitFlash = 0;
      this.touchCd = 0;
      this.vx = 0;
      this.vy = 0;
      this.modeIndex = 0;
      this.chargeT = 5;
      this.charging = 0;
    }

    fire(angle, speed, damage, r) {
      const mx = this.x + Math.cos(angle) * (this.r + 8);
      const my = this.y + Math.sin(angle) * (this.r + 8);
      ebullets.push(new Bullet(mx, my, angle, speed, damage, r, this.def.color, 'enemy'));
      FX.burst(mx, my, this.def.color, 3, {
        angle,
        spread: 0.3,
        speed: [40, 180],
        life: [0.08, 0.2],
        size: [1, 2.2],
      });
    }

    fan(count, spread, speed, damage, r, baseAngle) {
      const p = game.player;
      const base = baseAngle !== undefined
        ? baseAngle
        : (p ? Math.atan2(p.y - this.y, p.x - this.x) : this.rot);
      for (let i = 0; i < count; i++) {
        const off = count === 1 ? 0 : (i / (count - 1) - 0.5) * spread;
        this.fire(base + off, speed, damage, r);
      }
    }

    ring(count, speed, damage, r, offset = 0) {
      for (let i = 0; i < count; i++) {
        this.fire(offset + (i / count) * TAU, speed, damage, r);
      }
    }

    summon(type, hpMult, speedMult, count = 1) {
      for (let i = 0; i < count; i++) {
        if (enemies.length >= 24) return;
        const a = U.rand(0, TAU);
        const e = new Enemy(
          type,
          this.x + Math.cos(a) * (this.r + 26),
          this.y + Math.sin(a) * (this.r + 26),
          hpMult,
          speedMult
        );
        e.noDrop = true;
        e.spawnT = 0.45;
        enemies.push(e);
        game.spawned[type] = (game.spawned[type] || 0) + 1;
      }
      FX.ring(this.x, this.y, { color: this.def.color, r0: 10, r1: this.r + 70, life: 0.45, width: 2 });
    }

    update(dt) {
      if (this.dead) return;
      this.t += dt;
      this.rot += dt * (this.phase === 2 ? 2.2 : 1.4);
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      this.touchCd = Math.max(0, this.touchCd - dt);
      this.shieldTime = Math.max(0, this.shieldTime - dt);

      if (this.spawnT > 0) {
        this.spawnT -= dt;
        if (this.spawnT <= 0) {
          this.active = true;
          FX.shake(8);
          FX.ring(this.x, this.y, { color: this.def.color, r0: 10, r1: this.r + 100, life: 0.7, width: 4 });
          FX.burst(this.x, this.y, this.def.color, 30, {
            speed: [50, 300],
            life: [0.3, 0.9],
            size: [1, 3],
          });
          showBanner(this.def.name);
          SFX.play('brute');
        }
        return;
      }

      const p = game.player;
      const targetable = p && p.alive;
      this.phase = this.hp <= this.maxHp * 0.5 ? 2 : 1;
      const speedMul = this.phase === 2 ? 1.25 : 1;

      if (targetable) {
        const dx = p.x - this.x;
        const dy = p.y - this.y;
        const d = Math.hypot(dx, dy) || 1;
        const a = Math.atan2(dy, dx);
        let tx = 0;
        let ty = 0;
        if (d > 390) {
          tx = (dx / d) * this.speed * speedMul;
          ty = (dy / d) * this.speed * speedMul;
        } else if (d < 280) {
          tx = (-dx / d) * this.speed * speedMul;
          ty = (-dy / d) * this.speed * speedMul;
        } else {
          tx = (-dy / d) * this.speed * 0.5 * speedMul;
          ty = (dx / d) * this.speed * 0.5 * speedMul;
        }
        if (this.charging > 0) {
          this.charging -= dt;
        } else {
          const k = 1 - Math.exp(-2.2 * dt);
          this.vx += (tx - this.vx) * k;
          this.vy += (ty - this.vy) * k;
        }
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
        this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);

        if (this.touchCd <= 0 && U.dist(this.x, this.y, p.x, p.y) < this.r + p.r) {
          this.touchCd = 0.8;
          p.takeDamage(this.touch);
        }

        const pattern = this.def.pattern;
        this.attackT -= dt;
        this.auxT -= dt;
        this.aux2T -= dt;
        const fast = this.phase === 2 ? 0.7 : 1;

        if (pattern === 'rift') {
          if (this.attackT <= 0) {
            this.attackT = 2.3 * fast;
            this.ring(this.phase === 2 ? 22 : 16, 235, 12, 6, this.rot);
            FX.ring(this.x, this.y, { color: this.def.color, r0: 20, r1: this.r + 80, life: 0.35, width: 2 });
          }
          if (this.chargeT > 0) {
            this.chargeT -= dt;
            if (this.chargeT <= 0) {
              this.chargeT = 5.5 * fast;
              this.charging = 0.75;
              this.vx = Math.cos(a) * 620;
              this.vy = Math.sin(a) * 620;
              FX.ring(this.x, this.y, { color: '#ff4d5e', r0: 10, r1: 110, life: 0.4, width: 3 });
            }
          }
        } else if (pattern === 'cerberus') {
          if (this.attackT <= 0) {
            this.attackT = 1.8 * fast;
            this.fan(5, 0.52, 310, 12, 5);
            FX.shake(2);
          }
          if (this.auxT <= 0) {
            this.auxT = 6.5 * fast;
            this.summon('darter', 0.9, 1.05, 2);
          }
        } else if (pattern === 'matriarch') {
          if (this.attackT <= 0) {
            this.attackT = 3.1 * fast;
            this.ring(18, 185, 10, 5.5, this.rot);
          }
          if (this.aux2T <= 0) {
            this.aux2T = 4.6 * fast;
            this.summon(Math.random() < 0.5 ? 'hound' : 'spinner', 0.8, 1, 2);
          }
        } else if (pattern === 'obelisk') {
          if (this.attackT <= 0) {
            this.attackT = 0.16;
            this.spiralA += 0.23;
            this.fire(this.spiralA, 220, 10, 5);
            this.fire(this.spiralA + Math.PI, 220, 10, 5);
          }
          if (this.shieldCd > 0) {
            this.shieldCd -= dt;
            if (this.shieldCd <= 0) {
              this.shieldCd = 8.5 * fast;
              this.shieldTime = 2.4;
              FX.ring(this.x, this.y, { color: this.def.color, r0: 12, r1: this.r + 60, life: 0.5, width: 3 });
            }
          }
          if (this.auxT <= 0) {
            this.auxT = 7 * fast;
            this.summon('sentry', 0.8, 1, 1);
          }
        } else {
          // core
          if (this.attackT <= 0) {
            this.attackT = 1.5 * fast;
            this.modeIndex = (this.modeIndex + 1) % 4;
            if (this.modeIndex === 0) this.ring(24, 210, 11, 5, this.rot);
            else if (this.modeIndex === 1) this.fan(7, 0.7, 330, 12, 6);
            else if (this.modeIndex === 2) {
              this.spiralA += 0.2;
              for (let i = 0; i < 4; i++) this.fire(this.spiralA + i * Math.PI / 2, 240, 10, 5);
            } else {
              this.summon('darter', 0.9, 1.05, 2);
            }
            FX.shake(3);
          }
          if (this.auxT <= 0) {
            this.auxT = 5 * fast;
            this.summon('orbiter', 0.9, 1, 1);
          }
        }
      } else {
        this.vx *= Math.exp(-2 * dt);
        this.vy *= Math.exp(-2 * dt);
        this.x += this.vx * dt;
        this.y += this.vy * dt;
      }
    }

    hit(dmg, hx, hy) {
      if (this.dead || !this.active) return;
      let applied = dmg;
      if (this.shieldTime > 0) applied *= 0.25;
      this.hp -= applied;
      this.hitFlash = 0.07;
      FX.burst(hx, hy, this.def.color, 3, {
        speed: [40, 200],
        life: [0.08, 0.25],
        size: [0.9, 2],
      });
      SFX.play('hit');
      if (this.hp <= 0) this.die();
    }

    die() {
      if (this.dead) return;
      this.dead = true;
      const points = Math.round(this.score * game.comboMult);
      game.score += points;
      game.kills++;
      game.streak++;
      game.comboTimer = 4;
      game.comboMult = Math.min(4, 1 + 0.25 * Math.floor(game.streak / 4));
      FX.shake(18);
      hitstop = 0.08;
      FX.burst(this.x, this.y, this.def.color, 90, {
        speed: [60, 560],
        life: [0.4, 1.4],
        size: [1.5, 5],
      });
      FX.burst(this.x, this.y, C.white, 30, {
        speed: [40, 400],
        life: [0.25, 0.9],
        size: [1, 3],
      });
      FX.ring(this.x, this.y, { color: this.def.color, r0: 10, r1: 300, life: 1, width: 5 });
      FX.ring(this.x, this.y, { color: C.white, r0: 4, r1: 190, life: 0.7, width: 2 });
      FX.text(this.x, this.y - 30, '+' + U.formatInt(points), {
        color: this.def.color,
        size: 22,
        life: 1.5,
      });
      showBanner('БОСС ПОВЕРЖЕН');
      SFX.play('brute');
      recordStudy(this.def.id, this.def.name);
      game.bossKilled = true;
      game.bossesKilled++;
      const p = game.player;
      if (p && p.alive) {
        p.hp = Math.min(p.maxHp, p.hp + 20);
        FX.text(p.x, p.y - 30, '+20 HP', { color: C.heal, size: 14 });
      }
    }

    draw() {
      const pending = this.spawnT > 0;
      const color = this.def.color;
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 3 + this.rot);
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = pending ? 0.25 + 0.2 * Math.sin(this.t * 16) : 0.3 + pulse * 0.2;
      const gs = this.r * (pending ? 5 : 6);
      ctx.drawImage(FX.glow(color), -gs / 2, -gs / 2, gs, gs);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      if (pending) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 8]);
        ctx.rotate(this.t * 2);
        ctx.beginPath();
        ctx.arc(0, 0, this.r + 26, 0, TAU);
        ctx.stroke();
        ctx.restore();
        return;
      }

      ctx.rotate(this.rot);
      ctx.beginPath();
      const sides = this.def.sides;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * TAU;
        const x = Math.cos(a) * this.r;
        const y = Math.sin(a) * this.r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(5,10,20,0.9)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = this.hitFlash > 0 ? '#ffffff' : color;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * TAU + Math.PI / sides;
        const x = Math.cos(a) * this.r * 0.55;
        const y = Math.sin(a) * this.r * 0.55;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = U.hexA(color, 0.65);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, this.r * 0.22, 0, TAU);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();

      if (this.shieldTime > 0) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.5 + 0.3 * pulse;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.r + 16, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  class Pickup {
    constructor(type, x, y) {
      this.type = type;
      this.x = x;
      this.y = y;
      this.r = 12;
      this.life = 25;
      this.t = U.rand(0, TAU);
      this.dead = false;
    }

    update(dt) {
      this.t += dt;
      this.life -= dt;
      if (this.life <= 0) {
        this.dead = true;
        return;
      }
      const p = game.player;
      if (!p || !p.alive) return;
      const d = U.dist(this.x, this.y, p.x, p.y);
      if (d < p.magnet) {
        const a = U.angleTo(this.x, this.y, p.x, p.y);
        const sp = 250 + (1 - d / p.magnet) * 280;
        this.x += Math.cos(a) * sp * dt;
        this.y += Math.sin(a) * sp * dt;
      }
      if (d < p.r + this.r) {
        this.collect();
      }
    }

    collect() {
      if (this.dead) return;
      this.dead = true;
      const p = game.player;
      if (!p) return;
      if (this.type === 'heart') {
        const healed = Math.min(p.pickupHeal, p.maxHp - p.hp);
        p.hp = Math.min(p.maxHp, p.hp + p.pickupHeal);
        FX.text(this.x, this.y - 20, '+' + Math.round(healed) + ' HP', {
          color: C.heal,
          size: 14,
        });
      } else {
        p.overcharge = Math.max(p.overcharge, p.overchargeTime);
        FX.text(this.x, this.y - 20, 'ИМПУЛЬС', { color: C.amber, size: 14 });
      }
      FX.ring(this.x, this.y, {
        color: this.type === 'heart' ? C.heal : C.amber,
        r0: 4,
        r1: 44,
        life: 0.4,
        width: 2,
      });
      FX.burst(this.x, this.y, this.type === 'heart' ? C.heal : C.amber, 12, {
        speed: [30, 180],
        life: [0.2, 0.5],
        size: [1, 2.2],
      });
      SFX.play('pickup');
    }
  }

  function maybeDrop(x, y) {
    const r = Math.random();
    let type = null;
    if (r < 0.1) type = 'heart';
    else if (r < 0.15) type = 'overcharge';
    if (!type) return;
    if (circleHitsWorld(x, y, 14)) return;
    pickups.push(new Pickup(type, x, y));
  }

  /* ---------- кристаллы (миссии) ---------- */
  function resolveCrystals(ent) {
    for (const c of crystals) {
      if (c.dead) continue;
      const dx = ent.x - c.x;
      const dy = ent.y - c.y;
      const d2 = dx * dx + dy * dy;
      const min = ent.r + c.r;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.001;
        const depth = min - d;
        ent.x += (dx / d) * depth;
        ent.y += (dy / d) * depth;
      }
    }
  }

  function crystalsRemaining() {
    return crystals.filter((c) => !c.dead).length;
  }

  function hitCrystal(c, dmg, hx, hy) {
    if (c.dead) return;
    c.hp -= dmg;
    c.hitFlash = 0.08;
    FX.burst(hx, hy, c.color, 4, {
      speed: [40, 220],
      life: [0.1, 0.35],
      size: [0.8, 2.2],
    });
    if (c.hp <= 0) {
      c.dead = true;
      game.score += 500;
      FX.shake(14);
      FX.burst(c.x, c.y, c.color, 60, {
        speed: [60, 520],
        life: [0.4, 1.2],
        size: [1.4, 4.5],
      });
      FX.burst(c.x, c.y, C.white, 24, {
        speed: [40, 360],
        life: [0.25, 0.8],
        size: [1, 3],
      });
      FX.ring(c.x, c.y, { color: c.color, r0: 10, r1: 240, life: 0.8, width: 5 });
      FX.text(c.x, c.y - c.r - 20, 'КРИСТАЛЛ УНИЧТОЖЕН', {
        color: c.color,
        size: 16,
        life: 1.4,
      });
      SFX.play('brute');
      if (crystalsRemaining() === 0) {
        game.objectiveDone = true;
        game.victoryTimer = 1.4;
        showBanner('ЦЕЛЬ УНИЧТОЖЕНА');
      } else {
        showBanner('ОСТАЛОСЬ: ' + crystalsRemaining());
      }
    }
  }

  function updateCrystals(dt) {
    for (const c of crystals) {
      if (c.dead) continue;
      c.phase += dt;
      c.hitFlash = Math.max(0, c.hitFlash - dt);
    }
  }

  function drawCrystal(c) {
    if (c.dead) return;
    const pulse = 0.5 + 0.5 * Math.sin(ambT * 2.2 + c.phase);
    const color = c.hitFlash > 0 ? C.white : c.color;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 + pulse * 0.15;
    const gs = c.r * 6;
    ctx.drawImage(FX.glow(color), -gs / 2, -gs / 2, gs, gs);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    ctx.rotate(c.phase * 0.35);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const rr = c.r * (i % 2 === 0 ? 1 : 0.72);
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = U.hexA(color, 0.16);
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.rotate(-c.phase * 0.7);
    ctx.beginPath();
    ctx.arc(0, 0, c.r * 0.42, 0, TAU);
    ctx.strokeStyle = U.hexA(C.white, 0.7);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    if (c.x < camera.x + 20 || c.x > camera.x + W - 20 ||
        c.y < camera.y + 20 || c.y > camera.y + H - 20) return;
    const w = c.r * 2.6;
    const ratio = U.clamp(c.hp / c.maxHp, 0, 1);
    ctx.save();
    ctx.translate(c.x, c.y - c.r - 18);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(-w / 2, 0, w, 4);
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, 0, w * ratio, 4);
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = U.hexA('#eaf6ff', 0.75);
    ctx.fillText(c.label, 0, -6);
    ctx.restore();
  }

  /* ---------- волны ---------- */
  const waves = {
    n: 0,
    mode: 'idle',
    queue: [],
    spawnTimer: 0,
    intermission: 0,
    hpMult: 1,
    speedMult: 1,
    rewarded: 0,

    reset() {
      this.n = 0;
      this.mode = 'idle';
      this.queue.length = 0;
      this.spawnTimer = 0;
      this.intermission = 0;
      this.hpMult = 1;
      this.speedMult = 1;
      this.rewarded = 0;
    },

    buildQueue(n, bossSupport) {
      if (bossSupport) {
        const total = Math.min(10, 3 + Math.floor(n / 10));
        const pool = DATA.ENEMIES.filter((e) => e.unlock <= n);
        const queue = [];
        for (let i = 0; i < total; i++) {
          queue.push(pickWeighted(pool).id);
        }
        return U.shuffle(queue, game.rng);
      }
      const total = Math.min(26, 5 + Math.floor(n * 0.72));
      const pool = DATA.ENEMIES.filter((e) => e.unlock <= n);
      const queue = [];
      const counts = {};
      const cap = 2 + Math.floor(n / 10);
      let guard = 0;
      while (queue.length < total && guard < 400) {
        guard++;
        const def = pickWeighted(pool);
        if (!def) break;
        if ((counts[def.id] || 0) >= cap) continue;
        counts[def.id] = (counts[def.id] || 0) + 1;
        queue.push(def.id);
      }
      while (queue.length < total) queue.push('hound');
      return U.shuffle(queue, game.rng);
    },

    begin(n) {
      this.n = n;
      this.mode = 'spawning';
      this.hpMult = 1 + 0.105 * (n - 1);
      this.speedMult = Math.min(1.42, 1 + 0.03 * (n - 1));
      const bossDef = n % 10 === 0 ? bossForWave(n) : null;
      if (bossDef) {
        this.queue = this.buildQueue(n, true);
        this.spawnTimer = 1.2;
        const pos = findSpawnPoint();
        const boss = new Boss(bossDef, pos.x, pos.y, n);
        const mapScale = 1 + (currentMap.w / 1200 - 1) * 0.12 + (currentMap.h / 700 - 1) * 0.08;
        boss.hp *= mapScale;
        boss.maxHp = boss.hp;
        enemies.push(boss);
        game.bossSeen = true;
        showBanner('БОСС · ' + bossDef.name);
      } else {
        this.queue = this.buildQueue(n, false);
        this.spawnTimer = n === 1 ? 1 : 0.7;
        showBanner('ВОЛНА ' + n);
      }
      SFX.play('wave');
    },

    remaining() {
      return this.queue.length + enemies.length;
    },

    update(dt) {
      if (!game.player || !game.player.alive) return;
      if (game.objectiveDone) return;
      if (this.mode === 'done') return;

      if (this.mode === 'spawning') {
        if (this.queue.length > 0 && enemies.length < MAX_ALIVE) {
          this.spawnTimer -= dt;
          if (this.spawnTimer <= 0) {
            this.spawnOne();
            this.spawnTimer = Math.max(0.32, U.rand(0.55, 0.82) - this.n * 0.006);
          }
        } else {
          this.spawnTimer = Math.max(this.spawnTimer, 0.2);
        }
        if (this.queue.length === 0) this.mode = 'clearing';
      } else if (this.mode === 'clearing') {
        if (enemies.length === 0) {
          if (this.rewarded !== this.n) {
            this.rewarded = this.n;
            const reward = 8 + this.n * 2;
            game.lastWaveReward = reward;
            grantCoins(reward, 'ВОЛНА ' + this.n);
          }
          const p = game.player;
          if (p && p.alive && p.hp < p.maxHp) {
            const heal = Math.min(12, p.maxHp - p.hp);
            p.hp += heal;
            FX.text(p.x, p.y - 32, '+' + Math.round(heal), { color: C.heal, size: 14 });
          }
          if (game.mode === 'survival' && this.n >= currentMap.waves) {
            this.mode = 'done';
            game.victoryTimer = 1.8;
            showBanner('СЕКТОР ЗАЧИЩЕН');
          } else {
            this.mode = 'intermission';
            this.intermission = 1.6;
            openUpgrades();
          }
        }
      } else if (this.mode === 'intermission') {
        if (game.victoryTimer > 0) return;
        this.intermission -= dt;
        if (this.intermission <= 0) this.begin(this.n + 1);
      }
    },

    spawnOne() {
      const type = this.queue.shift();
      if (!type) return;
      const pos = findSpawnPoint();
      const e = new Enemy(type, pos.x, pos.y, this.hpMult, this.speedMult);
      enemies.push(e);
      game.spawned[type] = (game.spawned[type] || 0) + 1;
    },
  };

  function pickWeighted(pool) {
    let total = 0;
    for (const def of pool) total += def.weight || 1;
    let roll = game.rng() * total;
    for (const def of pool) {
      roll -= def.weight || 1;
      if (roll <= 0) return def;
    }
    return pool[pool.length - 1] || null;
  }

  function bossForWave(n) {
    const direct = DATA.BOSSES.find((b) => b.wave === n);
    if (direct) return direct;
    if (n > 50) {
      return DATA.BOSSES[Math.floor(n / 10 - 1) % DATA.BOSSES.length];
    }
    return null;
  }

  function findSpawnPoint() {
    const p = game.player;
    const center = mapCenter();
    for (let attempt = 0; attempt < 64; attempt++) {
      const angle = U.rand(0, TAU);
      const radius = U.rand(430, 800);
      const x = U.clamp((p ? p.x : center.x) + Math.cos(angle) * radius, ARENA.left + 36, ARENA.right - 36);
      const y = U.clamp((p ? p.y : center.y) + Math.sin(angle) * radius, ARENA.top + 36, ARENA.bottom - 36);
      if (p && U.dist(x, y, p.x, p.y) < 300) continue;
      if (circleHitsWorld(x, y, 32)) continue;
      if (crystals.some((c) => !c.dead && U.dist(x, y, c.x, c.y) < c.r + 100)) continue;
      if (enemies.some((e) => U.dist(x, y, e.x, e.y) < 55)) continue;
      return { x, y };
    }
    for (let attempt = 0; attempt < 160; attempt++) {
      const x = U.rand(ARENA.left + 50, ARENA.right - 50);
      const y = U.rand(ARENA.top + 50, ARENA.bottom - 50);
      if ((p && U.dist(x, y, p.x, p.y) < 260) || circleHitsWorld(x, y, 30)) continue;
      return { x, y };
    }
    return { x: center.x, y: center.y };
  }

  /* ---------- отрисовка ---------- */
  function drawSpawn(e) {
    const k = 1 - U.clamp(e.spawnT / 0.6, 0, 1);
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.3 + 0.2 * Math.sin(ambT * 14);
    const s = e.r * 5 * (0.45 + 0.55 * k);
    ctx.drawImage(FX.glow(e.cfg.color), -s / 2, -s / 2, s, s);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = e.cfg.color;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 7]);
    ctx.rotate(ambT * 2.2);
    ctx.beginPath();
    ctx.arc(0, 0, e.r + 22 * (1 - k) + 4, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  function drawEnemy(e) {
    if (e.dead) return;
    if (e.spawnT > 0) {
      drawSpawn(e);
      return;
    }

    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.32;
    const gs = e.r * 4.6;
    ctx.drawImage(FX.glow(e.cfg.color), -gs / 2, -gs / 2, gs, gs);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    ctx.rotate(e.rot);
    const sides = e.cfg.sides;
    const r = e.r;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(6,11,22,0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = e.hitFlash > 0 ? '#ffffff' : e.cfg.color;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU + Math.PI / sides;
      const px = Math.cos(a) * r * 0.5;
      const py = Math.sin(a) * r * 0.5;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = U.hexA(e.cfg.color, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : U.hexA(e.cfg.color, 0.95);
    ctx.beginPath();
    ctx.arc(0, 0, e.type === 'brute' ? 5 : 3, 0, TAU);
    ctx.fill();
    ctx.restore();

    if (e.hp < e.maxHp - 0.01) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.strokeStyle = U.hexA(e.cfg.color, 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(
        0, 0, e.r + 5,
        -Math.PI / 2,
        -Math.PI / 2 + TAU * Math.max(0, e.hp / e.maxHp)
      );
      ctx.stroke();
      ctx.restore();
    }

    if (e.shieldMax > 0 && e.shieldHp > 0) {
      const ratio = U.clamp(e.shieldHp / e.shieldMax, 0, 1);
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.strokeStyle = U.hexA(e.cfg.color, 0.65);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, e.r + 9, -Math.PI / 2, -Math.PI / 2 + TAU * ratio);
      ctx.stroke();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = e.cfg.color;
      ctx.beginPath();
      ctx.arc(0, 0, e.r + 9, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    if (e.cfg.behavior === 'healer' && e.healTarget && !e.healTarget.dead) {
      const t = e.healTarget;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.2 * Math.sin(ambT * 9);
      ctx.strokeStyle = C.heal;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (e.cfg.behavior === 'bomber') {
      const pulse = 0.5 + 0.5 * Math.sin(e.t * 13);
      ctx.save();
      ctx.globalAlpha = 0.18 + pulse * 0.2;
      ctx.fillStyle = C.amber;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 26 + pulse * 8, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    if (e.state === 'windup' && (e.cfg.behavior === 'darter' || e.cfg.behavior === 'leaper')) {
      const p = game.player;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.25 * Math.sin(ambT * 16);
      ctx.strokeStyle = e.cfg.color;
      ctx.lineWidth = 1.4;
      if (e.cfg.behavior === 'darter' && p) {
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.beginPath();
        ctx.arc(e.leapX, e.leapY, 54, 0, TAU);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(e.leapX, e.leapY, 22, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    if ((e.cfg.behavior === 'sentry' && e.charge > 0) || (e.cfg.behavior === 'sniper' && e.charge > 0)) {
      const p = game.player;
      if (p && p.alive) {
        const maxCharge = e.cfg.behavior === 'sniper' ? 0.85 : 0.38;
        const prog = 1 - U.clamp(e.charge / maxCharge, 0, 1);
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        ctx.save();
        ctx.globalAlpha = 0.15 + prog * (e.cfg.behavior === 'sniper' ? 0.55 : 0.35);
        ctx.strokeStyle = e.cfg.behavior === 'sniper' ? '#ffd166' : C.magenta;
        ctx.lineWidth = (e.cfg.behavior === 'sniper' ? 1.4 : 1) + prog;
        ctx.setLineDash([5, 7]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.arc(
          e.x + Math.cos(a) * (e.r + 8),
          e.y + Math.sin(a) * (e.r + 8),
          2.5 + prog * 4,
          0, TAU
        );
        ctx.stroke();
        ctx.restore();
      }
    }

  }

  function drawPlayer(p) {
    if (!p || !p.alive) return;

    if (state === 'PLAYING') {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 9]);
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(p.angle) * 25, p.y + Math.sin(p.angle) * 25);
      ctx.lineTo(p.x + Math.cos(p.angle) * 100, p.y + Math.sin(p.angle) * 100);
      ctx.stroke();
      ctx.restore();
    }

    const speed = Math.hypot(p.vx, p.vy);
    const flame = p.dashTime > 0 ? 24 : speed > 40 ? 8 + Math.random() * 8 : 3;
    const heatColor = p.overheated ? C.danger : p.heat > 0.62 ? C.amber : p.color;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.32;
    ctx.drawImage(FX.glow(p.color), -38, -38, 76, 76);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(FX.glow(p.color), -10 - flame, -7, 18 + flame, 14);
    ctx.globalCompositeOperation = 'source-over';

    const blink = p.invuln > 0 && Math.floor(time * 22) % 2 === 0;
    ctx.globalAlpha = p.phaseTime > 0 ? 0.3 : blink ? 0.35 : 1;

    ctx.beginPath();
    ctx.moveTo(-8, -4);
    ctx.lineTo(-8 - flame, 0);
    ctx.lineTo(-8, 4);
    ctx.closePath();
    ctx.fillStyle = U.hexA(p.color, 0.55);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-10, 11);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-10, -11);
    ctx.closePath();
    ctx.fillStyle = 'rgba(5,14,26,0.92)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = p.hitFlash > 0 ? '#ffffff' : p.overheated ? C.danger : p.color;
    ctx.stroke();

    if (p.heat > 0.3) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (p.heat - 0.3) * 0.8;
      ctx.drawImage(FX.glow(heatColor), -12, -15, 44, 30);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = blink ? 0.35 : 1;
    }

    ctx.beginPath();
    ctx.arc(3, 0, 3.2, 0, TAU);
    ctx.fillStyle = '#eafcff';
    ctx.fill();

    if (p.muzzle > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9;
      ctx.drawImage(FX.glow(heatColor), 10, -12, 24, 24);
      ctx.globalCompositeOperation = 'source-over';
    }

    ctx.restore();

    if (p.shieldTime > 0) {
      const sh = 0.55 + 0.35 * Math.sin(ambT * 12);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = sh;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.r + 15, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = sh * 0.25;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, p.r + 15, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (p.overdriveTime > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.15 + 0.1 * Math.sin(ambT * 8);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 22, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawBullet(b) {
    const s = b.r * 9;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(FX.glow(b.color), b.x - s / 2, b.y - s / 2, s, s);
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.r * 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(b.px, b.py);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawPickup(pk) {
    const color = pk.type === 'heart' ? C.heal : C.amber;
    const bob = Math.sin(ambT * 3 + pk.t) * 3;
    ctx.save();
    ctx.translate(pk.x, pk.y + bob);

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.4 + 0.15 * Math.sin(ambT * 4);
    ctx.drawImage(FX.glow(color), -30, -30, 60, 60);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    if (pk.type === 'heart') {
      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.bezierCurveTo(-13, -2, -8, -12, 0, -5);
      ctx.bezierCurveTo(8, -12, 13, -2, 0, 7);
      ctx.closePath();
      ctx.fillStyle = U.hexA(color, 0.28);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(2, -11);
      ctx.lineTo(-7, 1);
      ctx.lineTo(-1, 1);
      ctx.lineTo(-3, 11);
      ctx.lineTo(7, -2);
      ctx.lineTo(1, -2);
      ctx.closePath();
      ctx.fillStyle = U.hexA(color, 0.3);
      ctx.fill();
      ctx.stroke();
    }

    ctx.globalAlpha = 0.25 + 0.15 * Math.sin(ambT * 3 + pk.t);
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, TAU);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  function drawCrosshair() {
    if (!touchMode && !mouse.inside) return;
    let cx = mouse.sx;
    let cy = mouse.sy;
    let autoLock = false;
    if (touchMode && touch.autoAim && autoAimTarget && !autoAimTarget.dead) {
      cx = autoAimTarget.x - camera.x;
      cy = autoAimTarget.y - camera.y;
      autoLock = true;
    } else if (touchMode && game.player) {
      cx = game.player.x - camera.x + Math.cos(game.player.angle) * 220;
      cy = game.player.y - camera.y + Math.sin(game.player.angle) * 220;
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(autoLock ? 0 : ambT * 0.9);
    ctx.strokeStyle = autoLock ? 'rgba(255,182,72,0.95)' : 'rgba(62,233,255,0.82)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
      ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(234,252,255,0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function render() {
    if (ui.touchUi) {
      const active = touchMode && state === 'PLAYING';
      ui.touchUi.classList.toggle('active', active);
      if (!active) {
        touch.firing = false;
        touch.moveX = 0;
        touch.moveY = 0;
      }
    }
    const sx = canvas.width / W;
    const sy = canvas.height / H;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.fillStyle = currentMap.palette.bg2;
    ctx.fillRect(0, 0, W, H);

    const shake = FX.getShake();
    ctx.save();
    ctx.translate(-camera.x + shake.x, -camera.y + shake.y);

    drawMapBackground();

    for (const pk of pickups) drawPickup(pk);
    for (const c of crystals) drawCrystal(c);
    for (const m of mines) m.draw();
    for (const e of enemies) { if (e.isBoss) e.draw(); else drawEnemy(e); }
    for (const t of turrets) t.draw();
    if (game.player) drawPlayer(game.player);
    for (const b of bullets) drawBullet(b);
    for (const b of ebullets) drawBullet(b);

    FX.drawRings(ctx);
    FX.drawParticles(ctx);
    FX.drawTexts(ctx);
    ctx.restore();

    drawDust();
    if (state === 'PLAYING' || state === 'DYING') drawObjectives();
    if (state === 'PLAYING' || state === 'DYING') drawCrosshair();
    drawMinimap();
  }

  /* ---------- интерфейс ---------- */
  function setScreen(name) {
    const map = {
      title: ui.screenTitle,
      maps: ui.screenMaps,
      ships: ui.screenShips,
      codex: ui.screenCodex,
      pause: ui.screenPause,
      over: ui.screenOver,
      upgrade: ui.screenUpgrade,
      victory: ui.screenVictory,
    };
    for (const key of Object.keys(map)) {
      map[key].classList.toggle('active', key === name);
    }
  }

  function showBanner(text) {
    ui.banner.textContent = text;
    ui.banner.classList.remove('show');
    void ui.banner.offsetWidth;
    ui.banner.classList.add('show');
  }

  function flashDamage() {
    ui.damage.classList.remove('flash');
    void ui.damage.offsetWidth;
    ui.damage.classList.add('flash');
  }

  function lowHpOff() {
    if (hudLow) {
      hudLow = false;
      ui.stage.classList.remove('low-hp');
    }
  }

  function syncMuteUi() {
    const m = SFX.isMuted();
    ui.mute.textContent = m ? '×' : '♪';
    ui.mute.classList.toggle('muted', m);
    ui.mute.setAttribute('aria-pressed', String(m));
    ui.mute.title = m ? 'Включить звук (M)' : 'Выключить звук (M)';
  }

  function toggleMute() {
    SFX.unlock();
    SFX.toggleMute();
    syncMuteUi();
    SFX.play('click');
  }

  function updateHud(force = false) {
    const p = game.player;
    if (!p) return;

    const ship = currentShip();
    if (force || hudCache.map !== currentMap.id) {
      ui.hudMap.textContent = currentMap.name;
      ui.hudShip.textContent = ship.name;
      ui.waveTotal.textContent = '/' + currentMap.waves;
      hudCache.map = currentMap.id;
    }

    const hp = Math.max(0, Math.ceil(p.hp));
    if (force || hudCache.hp !== hp) {
      ui.hpFill.style.width = U.clamp(p.hp / p.maxHp, 0, 1) * 100 + '%';
      ui.hpNum.textContent = String(hp);
      const low = p.alive && p.hp <= p.maxHp * 0.3;
      if (low !== hudLow) {
        hudLow = low;
        ui.stage.classList.toggle('low-hp', low);
      }
      hudCache.hp = hp;
    }

    ui.dashFill.style.width =
      U.clamp(p.dashCd <= 0 ? 1 : 1 - p.dashCd / p.dashCdMax, 0, 1) * 100 + '%';

    ui.heatFill.style.width = U.clamp(p.heat, 0, 1) * 100 + '%';
    if (force || hudCache.overheated !== p.overheated) {
      ui.heatRow.classList.toggle('overheated', p.overheated);
      ui.heatLabel.textContent = p.overheated ? 'ПЕРЕГРЕВ' : 'НАГРЕВ';
      hudCache.overheated = p.overheated;
    }

    ui.overFill.style.width =
      U.clamp(p.overcharge / p.overchargeTime, 0, 1) * 100 + '%';
    ui.overRow.classList.toggle('on', p.overcharge > 0);

    const abilityCdMax = p.abilityCdMax || ship.ability.cooldown || 1;
    const abilityCd = p.abilityCd || 0;
    ui.abilityName.textContent = ship.ability.name;
    ui.abilityFill.style.width =
      U.clamp(abilityCd <= 0 ? 1 : 1 - abilityCd / abilityCdMax, 0, 1) * 100 + '%';
    ui.abilityRow.classList.toggle('ready', abilityCd <= 0);
    if (touchMode && ui.touchAbility) {
      if (abilityCd > 0) {
        ui.touchAbility.textContent = Math.ceil(abilityCd) + ' С';
        ui.touchAbility.classList.add('cooling');
      } else {
        ui.touchAbility.textContent = ship.ability.name;
        ui.touchAbility.classList.remove('cooling');
      }
    }
    if (touchMode && ui.touchDash) {
      const dashCd = p.dashCd > 0 ? Math.ceil(p.dashCd) : 0;
      ui.touchDash.textContent = dashCd > 0 ? dashCd + ' С' : 'РЫВОК';
      ui.touchDash.classList.toggle('cooling', dashCd > 0);
    }

    const score = Math.round(game.score);
    if (force || hudCache.score !== score) {
      ui.score.textContent = U.formatInt(score);
      hudCache.score = score;
    }

    const best = Math.round(game.best);
    if (force || hudCache.best !== best) {
      ui.best.textContent = U.formatInt(best);
      ui.titleBest.textContent = U.formatInt(best);
      ui.overBest.textContent = U.formatInt(best);
      hudCache.best = best;
    }

    const coins = Math.floor(game.coins);
    if (force || hudCache.coins !== coins) {
      if (ui.hudCoins) ui.hudCoins.textContent = U.formatInt(coins);
      hudCache.coins = coins;
    }

    const wave = waves.n || 1;
    if (force || hudCache.wave !== wave) {
      ui.waveNum.textContent = String(wave);
      hudCache.wave = wave;
    }

    const left = waves.remaining();
    if (force || hudCache.left !== left) {
      ui.waveLeft.textContent = String(left);
      hudCache.left = left;
    }

    if (force || hudCache.combo !== game.comboMult) {
      ui.combo.classList.toggle('on', game.comboMult > 1.001);
      ui.comboMult.textContent = '×' + game.comboMult.toFixed(2).replace(/\.?0+$/, '');
      hudCache.combo = game.comboMult;
    }
    ui.comboFill.style.width = U.clamp(game.comboTimer / 3, 0, 1) * 100 + '%';

    if (game.mode === 'mission' && crystals.length > 0) {
      const total = crystals.length;
      const alive = crystalsRemaining();
      let hp = 0;
      let max = 0;
      for (const c of crystals) {
        if (!c.dead) {
          hp += Math.max(0, c.hp);
          max += c.maxHp;
        }
      }
      ui.objective.hidden = false;
      ui.objective.textContent =
        'КРИСТАЛЛЫ ' + alive + '/' + total + ' · ' + U.formatInt(hp) + ' HP';
    } else {
      ui.objective.hidden = true;
    }

    const boss = enemies.find((e) => e.isBoss && !e.dead);
    if (boss) {
      ui.bossWrap.hidden = false;
      ui.bossName.textContent = boss.name;
      ui.bossFill.style.width = U.clamp(boss.hp / boss.maxHp, 0, 1) * 100 + '%';
    } else {
      ui.bossWrap.hidden = true;
    }

    if (force) {
      ui.damage.classList.remove('flash');
    }
  }

  function updateBuildList() {
    const parts = [];
    for (const u of UPGRADES) {
      const level = game.upgrades[u.id] || 0;
      if (level > 0) {
        parts.push(u.name + ' <b>' + (ROMAN[level - 1] || level) + '</b>');
      }
    }
    ui.buildList.innerHTML = 'МОДУЛИ: ' + (parts.length ? parts.join(' · ') : '—');
  }

  /* ---------- меню, выбор карты/корабля, журнал ---------- */
  function updateTitleMeta() {
    const total = DATA.ENEMIES.length + DATA.BOSSES.length;
    ui.titleMeta.textContent =
      'ИЗУЧЕНО ' + codexCount() + ' / ' + total + ' · РЕКОРД ' + U.formatInt(game.best) + ' · ◆ ' + U.formatInt(game.coins);
    ui.titleBest.textContent = U.formatInt(game.best);
    ui.codexProgress.textContent = 'ИЗУЧЕНО ' + codexCount() + ' / ' + total;
  }

  function currentMissionObj() {
    return game.mode === 'mission'
      ? DATA.MISSIONS.find((m) => m.id === game.missionId) || null
      : null;
  }

  function currentMapObj() {
    const mission = currentMissionObj();
    return DATA.MAPS.find((m) => m.id === (mission ? mission.mapId : game.mapId)) || DATA.MAPS[0];
  }

  function openMaps() {
    state = 'MAPS';
    mouse.down = false;
    ui.hud.classList.remove('visible');
    renderMapCards();
    setScreen('maps');
    SFX.play('click');
  }

  function renderMapCards() {
    ui.mapGrid.innerHTML = '';
    ui.tabSurvival.classList.toggle('active', game.mapTab === 'survival');
    ui.tabMissions.classList.toggle('active', game.mapTab === 'mission');
    const list = game.mapTab === 'mission' ? DATA.MISSIONS : DATA.MAPS;
    list.forEach((item, index) => {
      const isMission = game.mapTab === 'mission';
      const map = isMission ? DATA.MAPS.find((m) => m.id === item.mapId) : item;
      if (!map) return;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'map-card';
      card.style.setProperty('--map-a', map.palette.bg1);
      card.style.setProperty('--map-b', map.palette.bg2);
      card.style.setProperty('--map-accent', map.palette.accent);
      card.setAttribute('aria-label', item.name);

      const thumb = document.createElement('div');
      thumb.className = 'map-thumb';
      thumb.dataset.index = String(index + 1).padStart(2, '0');
      const route = document.createElement('span');
      route.className = 'map-route';
      thumb.append(route);

      const body = document.createElement('div');
      body.className = 'map-body';
      const tag = document.createElement('span');
      tag.className = 'map-tag';
      tag.textContent = isMission
        ? 'МИССИЯ ' + String(index + 1).padStart(2, '0') + ' · КРИСТАЛЛ'
        : 'СЕКТОР ' + String(index + 1).padStart(2, '0') + ' · ВЫЖИВАНИЕ';
      const name = document.createElement('span');
      name.className = 'map-name';
      name.textContent = item.name;
      const desc = document.createElement('span');
      desc.className = 'map-desc';
      desc.textContent = item.desc;
      const foot = document.createElement('span');
      foot.className = 'map-foot';
      const dims = document.createElement('span');
      dims.textContent = map.w + '×' + map.h;
      const flag = document.createElement('span');
      if (isMission) flag.className = 'mission-flag';
      flag.textContent = isMission
        ? (item.crystals.length + ' КРИСТАЛЛА · ◆ ' + (item.reward || 0))
        : (map.waves + ' ВОЛН');
      foot.append(dims, flag);
      body.append(tag, name, desc, foot);
      card.append(thumb, body);
      card.addEventListener('click', () => {
        game.mapId = map.id;
        if (isMission) {
          game.mode = 'mission';
          game.missionId = item.id;
        } else {
          game.mode = 'survival';
          game.missionId = null;
        }
        openShips();
      });
      ui.mapGrid.appendChild(card);
    });
  }

  function setMapTab(tab) {
    game.mapTab = tab;
    renderMapCards();
    SFX.play('click');
  }

  function openShips() {
    state = 'SHIPS';
    mouse.down = false;
    ui.hud.classList.remove('visible');
    renderShipCards();
    setScreen('ships');
    SFX.play('click');
  }

  function renderShipCards() {
    ui.shipGrid.innerHTML = '';
    const mission = currentMissionObj();
    const map = currentMapObj();
    ui.shipSector.textContent = 'ПОДГОТОВКА · ' + (mission ? mission.name : map.name) +
      ' · ◆ ' + U.formatInt(game.coins);
    for (const ship of DATA.SHIPS) {
      const owned = isShipOwned(ship.id);
      const selected = ship.id === game.shipId;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'ship-card' + (owned ? ' owned' : ' locked') + (selected ? ' selected' : '');
      card.style.setProperty('--ship-accent', ship.color);
      card.setAttribute('aria-label', owned
        ? ship.name
        : ship.name + ' · купить за ' + shipPrice(ship) + ' монет');

      if (!owned) {
        const price = document.createElement('span');
        price.className = 'ship-price';
        price.textContent = '◆ ' + shipPrice(ship);
        card.append(price);
        card.title = 'Купить за ' + shipPrice(ship) + ' монет';
      }

      const glyph = document.createElement('span');
      glyph.className = 'ship-glyph';
      const role = document.createElement('span');
      role.className = 'ship-role';
      role.textContent = ship.role;
      const name = document.createElement('span');
      name.className = 'ship-name';
      name.textContent = ship.name;
      const stats = document.createElement('span');
      stats.className = 'ship-stats';
      stats.innerHTML =
        'HP <b>' + ship.hull + '</b> · СКОР <b>' + ship.speed +
        '</b> · ТЕМП <b>' + ship.fireRate.toFixed(1) + '</b>';
      const ability = document.createElement('span');
      ability.className = 'ship-ability';
      ability.innerHTML = '<b>' + ship.ability.name + '</b>' + ship.ability.desc +
        ' · КД ' + ship.ability.cooldown + 'с';
      const passive = document.createElement('span');
      passive.className = 'ship-passive';
      passive.textContent = ship.passive;

      card.append(glyph, role, name, stats, ability, passive);
      card.addEventListener('click', () => {
        buyOrSelectShip(ship);
      });
      ui.shipGrid.appendChild(card);
    }
  }

  function buyOrSelectShip(ship) {
    if (state !== 'SHIPS') return;
    if (isShipOwned(ship.id)) {
      game.shipId = ship.id;
      renderShipCards();
      updateCoinUI();
      SFX.play('click');
      return;
    }
    const price = shipPrice(ship);
    if (game.coins < price) {
      showToast('НУЖНО ЕЩЁ ' + U.formatInt(price - game.coins) + ' МОНЕТ');
      SFX.play('click');
      return;
    }
    game.coins -= price;
    game.ownedShips.push(ship.id);
    game.shipId = ship.id;
    saveCoins();
    saveOwnedShips();
    renderShipCards();
    updateCoinUI();
    showToast('КУПЛЕНО · ' + ship.name);
    SFX.play('upgrade');
  }

  function selectShipByIndex(index) {
    const ship = DATA.SHIPS[index];
    if (!ship) return;
    if (isShipOwned(ship.id)) {
      game.shipId = ship.id;
      renderShipCards();
      SFX.play('click');
    } else {
      buyOrSelectShip(ship);
    }
  }

  function startSelectedRun() {
    if (!isShipOwned(game.shipId)) {
      showToast('СНАЧАЛА КУПИТЕ КОРАБЛЬ');
      renderShipCards();
      return;
    }
    startRun(game.mapId, game.mode === 'mission' ? game.missionId : null, game.shipId);
  }

  function codexEntries() {
    return game.codexTab === 'bosses' ? DATA.BOSSES : DATA.ENEMIES;
  }

  function selectedCodexEntry() {
    const list = codexEntries();
    return list.find((e) => e.id === game.codexSelected) || list[0] || null;
  }

  function openCodex(from) {
    game.codexReturn = from === 'pause' ? 'pause' : 'title';
    state = 'CODEX';
    mouse.down = false;
    renderCodex();
    setScreen('codex');
    SFX.play('click');
  }

  function closeCodex() {
    if (game.codexReturn === 'pause') {
      state = 'PAUSED';
      setScreen('pause');
    } else {
      state = 'TITLE';
      setScreen('title');
      updateTitleMeta();
    }
  }

  function renderCodex() {
    const entries = codexEntries();
    if (!entries.some((e) => e.id === game.codexSelected)) {
      game.codexSelected = entries[0] ? entries[0].id : null;
    }
    ui.codexTabEnemies.classList.toggle('active', game.codexTab === 'enemies');
    ui.codexTabBosses.classList.toggle('active', game.codexTab === 'bosses');
    ui.codexList.innerHTML = '';

    for (const entry of entries) {
      const studied = (game.codex[entry.id] || 0) > 0;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'codex-item' + (studied ? '' : ' locked') +
        (entry.id === game.codexSelected ? ' active' : '');
      item.style.setProperty('--dot', entry.color || C.cyan);

      const dot = document.createElement('span');
      dot.className = 'codex-dot';
      const name = document.createElement('span');
      name.className = 'codex-item-name';
      name.textContent = studied ? entry.name : 'НЕИЗВЕСТНЫЙ ОБЪЕКТ';
      const stateEl = document.createElement('span');
      stateEl.className = 'codex-item-state' + (studied ? ' studied' : '');
      stateEl.textContent = studied ? '×' + (game.codex[entry.id] || 0) : '???';
      item.append(dot, name, stateEl);
      item.addEventListener('click', () => {
        game.codexSelected = entry.id;
        renderCodex();
        SFX.play('click');
      });
      ui.codexList.appendChild(item);
    }

    const entry = selectedCodexEntry();
    if (!entry) return;
    const studied = (game.codex[entry.id] || 0) > 0;
    const color = entry.color || C.cyan;
    ui.codexDetail.style.setProperty('--detail-color', color);
    ui.codexDetail.style.setProperty('--detail-glow', U.hexA(color, 0.09));

    if (!studied) {
      ui.codexDetail.innerHTML =
        '<div class="codex-role">СИГНАЛ НЕ РАСШИФРОВАН</div>' +
        '<h3>НЕИЗВЕСТНЫЙ ОБЪЕКТ</h3>' +
        '<p class="codex-desc">Данные повреждены. Уничтожьте объект в бою, и архив восстановит его профиль.</p>' +
        '<div class="codex-locked-note">ЗАПИСЬ ЗАКРЫТА<br>Совет: встречается в волнах этого сектора.</div>';
      ui.codexProgress.textContent = 'ИЗУЧЕНО ' + codexCount() + ' / ' +
        (DATA.ENEMIES.length + DATA.BOSSES.length);
      return;
    }

    const isBoss = game.codexTab === 'bosses';
    const roleLine = isBoss
      ? entry.title + ' · ВОЛНА ' + entry.wave
      : entry.role + ' · СЕКТОР';
    const stats = isBoss
      ? 'HP <b>' + entry.hp + '</b> · УРОН <b>' + entry.touch + '</b> · НАГРАДА <b>' + entry.score + '</b>'
      : 'HP <b>' + entry.hp + '</b> · СКОРОСТЬ <b>' + entry.speed + '</b> · УРОН <b>' + entry.touch + '</b> · НАГРАДА <b>' + entry.score + '</b>';
    ui.codexDetail.innerHTML =
      '<div class="codex-role">' + roleLine + '</div>' +
      '<h3>' + entry.name + '</h3>' +
      '<div class="codex-statline">' + stats + '</div>' +
      '<p class="codex-desc">' + entry.desc + '</p>' +
      '<div class="codex-hint">СОВЕТ: ' + entry.hint + '</div>' +
      '<div class="codex-kills">УБИТО: <b>' + (game.codex[entry.id] || 0) +
      '</b> · ОПАСНОСТЬ: <b>' + entry.danger + '/10</b></div>';
    ui.codexProgress.textContent = 'ИЗУЧЕНО ' + codexCount() + ' / ' +
      (DATA.ENEMIES.length + DATA.BOSSES.length);
  }

  function buildUpgradeCards(list) {
    ui.upgradeCards.innerHTML = '';
    list.forEach((u, index) => {
      const level = (game.upgrades[u.id] || 0) + 1;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.index = '0' + (index + 1);
      card.style.setProperty('--accent', u.color);
      card.setAttribute('aria-label', u.name + ': ' + u.desc);

      const key = document.createElement('span');
      key.className = 'card-key';
      key.textContent = String(index + 1);

      const tag = document.createElement('span');
      tag.className = 'card-tag';
      tag.textContent = u.tag;

      const name = document.createElement('span');
      name.className = 'card-name';
      name.textContent = u.name;

      const desc = document.createElement('span');
      desc.className = 'card-desc';
      desc.textContent = u.desc;

      const lvl = document.createElement('span');
      lvl.className = 'card-level';
      lvl.textContent = 'УР. ' + level + ' / ' + u.max;

      card.append(key, tag, name, desc, lvl);
      card.addEventListener('click', () => chooseUpgrade(index));
      ui.upgradeCards.appendChild(card);
    });
  }

  function openUpgrades() {
    if (state !== 'PLAYING') return;
    const available = UPGRADES.filter((u) => (game.upgrades[u.id] || 0) < u.max);
    if (!available.length) return;
    // после зачистки волны не должно быть «прилетевших» вражеских пуль,
    // пока игрок выбирает модуль
    ebullets.length = 0;
    upgradeOptions = U.shuffle(available.slice(), game.rng).slice(0, 3);
    state = 'UPGRADE';
    mouse.down = false;
    keys.clear();
    game.bot.fire = false;
    game.bot.dash = false;
    ui.upgradeWave.textContent = String(waves.n || 1);
    updateCoinUI();
    buildUpgradeCards(upgradeOptions);
    setScreen('upgrade');
    SFX.play('upgradeOpen');
  }

  function chooseUpgrade(index) {
    if (state !== 'UPGRADE') return;
    const u = upgradeOptions[index];
    if (!u) return;
    game.upgrades[u.id] = (game.upgrades[u.id] || 0) + 1;
    const p = game.player;
    if (p) {
      u.apply(p);
      FX.ring(p.x, p.y, { color: u.color, r0: 8, r1: 86, life: 0.55, width: 3 });
      FX.burst(p.x, p.y, u.color, 22, {
        speed: [40, 280],
        life: [0.3, 0.8],
        size: [1, 3],
      });
      FX.text(p.x, p.y - 36, u.name, { color: u.color, size: 13, life: 1.2 });
    }
    state = 'PLAYING';
    acc = 0;
    mouse.down = false;
    upgradeOptions = [];
    setScreen(null);
    updateBuildList();
    updateHud(true);
    SFX.play('upgrade');
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
  }

  /* ---------- поток игры ---------- */
  function resetRun() {
    const mission = game.mode === 'mission'
      ? DATA.MISSIONS.find((m) => m.id === game.missionId) || null
      : null;
    const map = DATA.MAPS.find((m) => m.id === (mission ? mission.mapId : game.mapId)) || DATA.MAPS[0];
    setCurrentMap(map, mission);
    game.score = 0;
    game.kills = 0;
    game.runCoins = 0;
    game.lastWaveReward = 0;
    game.lastCompletionReward = 0;
    game.streak = 0;
    game.comboTimer = 0;
    game.comboMult = 1;
    game.god = false;
    game.spawned = {};
    game.upgrades = {};
    game.overheats = 0;
    game.objectiveDone = false;
    game.victoryTimer = 0;
    game.bossSeen = false;
    game.bossKilled = false;
    game.bossesKilled = 0;
    game.bot.active = false;
    game.bot.fire = false;
    game.bot.dash = false;
    game.bot.ability = false;
    game.bot.mx = 0;
    game.bot.my = 0;
    game.bot.lastX = 0;
    game.bot.lastY = 0;
    game.bot.stuckT = 0;
    game.bot.path = null;
    game.bot.pathT = 0;
    game.bot.pathIndex = 0;

    bullets.length = 0;
    ebullets.length = 0;
    enemies.length = 0;
    pickups.length = 0;
    crystals.length = 0;
    turrets.length = 0;
    mines.length = 0;
    upgradeOptions = [];

    if (mission) {
      for (const c of mission.crystals) {
        crystals.push({
          x: c.x,
          y: c.y,
          r: c.r,
          hp: c.hp,
          maxHp: c.hp,
          label: c.label,
          color: C.heal,
          dead: false,
          hitFlash: 0,
          phase: U.rand(0, TAU),
        });
      }
    }

    const spawn = findPlayerSpawn();
    game.player = new Player(spawn.x, spawn.y, currentShip());

    waves.reset();
    FX.clear();
    time = 0;
    hintTimer = 8;
    ui.hint.classList.remove('gone');
    ui.recordNote.classList.remove('on');
    ui.upgradeCards.innerHTML = '';
    lowHpOff();
    hudCache.hp = null;
    hudCache.score = null;
    hudCache.wave = null;
    hudCache.left = null;
    hudCache.combo = null;
    hudCache.overheated = null;
    updateCamera(10);
    syncMouseWorld();
    updateBuildList();
    updateHud(true);
  }

  function startRun(mapId, missionId, shipId) {
    if (mapId !== undefined) game.mapId = mapId;
    if (missionId !== undefined) game.missionId = missionId;
    if (shipId !== undefined) game.shipId = shipId;
    if (!isShipOwned(game.shipId)) game.shipId = DATA.SHIPS[0].id;
    game.mode = game.missionId ? 'mission' : 'survival';
    SFX.unlock();
    resetRun();
    state = 'PLAYING';
    timeScale = 1;
    hitstop = 0;
    dyingTimer = 0;
    acc = 0;
    keys.delete('Space');
    mouse.down = false;
    resetTouchInput();
    ui.hud.classList.add('visible');
    ui.hint.classList.remove('gone');
    hintTimer = 8;
    setScreen(null);
    const startWave = Number.parseInt(params.get('startwave') || '1', 10);
    waves.begin(Number.isFinite(startWave) && startWave > 1 ? Math.min(50, startWave) : 1);
    updateHud(true);
    syncMuteUi();
  }

  function pause() {
    if (state !== 'PLAYING') return;
    state = 'PAUSED';
    mouse.down = false;
    keys.clear();
    resetTouchInput();
    updateBuildList();
    const mission = currentMissionObj();
    ui.pauseMap.textContent = currentMap.name + ' · ' +
      (mission ? mission.name : 'ВЫЖИВАНИЕ');
    setScreen('pause');
  }

  function resume() {
    if (state !== 'PAUSED') return;
    state = 'PLAYING';
    acc = 0;
    setScreen(null);
  }

  function toTitle() {
    resetRun();
    state = 'TITLE';
    timeScale = 1;
    hitstop = 0;
    dyingTimer = 0;
    acc = 0;
    mouse.down = false;
    ui.hud.classList.remove('visible');
    setScreen('title');
    updateTitleMeta();
    updateHud(true);
  }

  function winRun() {
    if (state === 'VICTORY' || state === 'GAMEOVER') return;
    state = 'VICTORY';
    resetTouchInput();
    timeScale = 1;
    hitstop = 0;
    acc = 0;
    game.victoryTimer = 0;
    mouse.down = false;
    game.bot.fire = false;

    const rounded = Math.round(game.score);
    let isRecord = false;
    if (rounded > game.best) {
      game.best = rounded;
      saveBest(rounded);
      isRecord = true;
    }

    const mission = currentMissionObj();
    const completionReward = mission ? (mission.reward || 0) : 400;
    game.lastCompletionReward = completionReward;
    grantCoins(completionReward, mission ? 'МИССИЯ' : 'СЕКТОР');
    ui.victoryEyebrow.textContent = mission ? 'МИССИЯ ВЫПОЛНЕНА' : 'СЕКТОР ЗАЧИЩЕН';
    ui.victoryTitle.textContent = mission ? 'ЦЕЛЬ УНИЧТОЖЕНА' : '50 ВОЛН ПОЗАДИ';
    ui.victorySub.textContent = mission
      ? mission.name + ' · ' + currentMap.name
      : currentMap.name + ' · сеть потеряла сектор';
    ui.victoryWaves.textContent = String(waves.n || currentMap.waves);
    ui.victoryScore.textContent = U.formatInt(rounded);
    ui.victoryKills.textContent = String(game.kills);
    ui.victoryRecord.classList.toggle('on', isRecord);
    setScreen('victory');
    ui.hud.classList.remove('visible');
    lowHpOff();
    SFX.play('upgrade');
    updateTitleMeta();
    updateHud(true);
  }

  function gameOver() {
    state = 'GAMEOVER';
    resetTouchInput();
    timeScale = 1;
    hitstop = 0;
    acc = 0;
    mouse.down = false;
    game.bot.fire = false;

    const rounded = Math.round(game.score);
    let isRecord = false;
    if (rounded > game.best) {
      game.best = rounded;
      saveBest(rounded);
      isRecord = true;
    }

    ui.overWave.textContent = String(waves.n || 1);
    ui.overScore.textContent = U.formatInt(rounded);
    ui.overBest.textContent = U.formatInt(game.best);
    ui.titleBest.textContent = U.formatInt(game.best);
    ui.best.textContent = U.formatInt(game.best);
    ui.recordNote.classList.toggle('on', isRecord);
    ui.overEyebrow.textContent = isRecord
      ? 'СИГНАЛ ПОТЕРЯН · НОВЫЙ РЕКОРД'
      : 'СИГНАЛ ПОТЕРЯН';
    updateCoinUI();

    setScreen('over');
    ui.hud.classList.remove('visible');
    lowHpOff();
    SFX.play('over');
    updateTitleMeta();
    updateHud(true);
  }

  /* ---------- обновление ---------- */
  function pruneDead(arr) {
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i].dead) arr.splice(i, 1);
    }
  }

  function updateBullets(arr, dt) {
    for (let i = 0; i < arr.length; i++) {
      if (!arr[i].dead) arr[i].update(dt);
    }
  }

  function updateEnemies(dt) {
    for (let i = 0; i < enemies.length; i++) {
      if (!enemies[i].dead) enemies[i].update(dt);
    }
  }

  function updatePickups(dt) {
    for (let i = 0; i < pickups.length; i++) {
      if (!pickups[i].dead) pickups[i].update(dt);
    }
  }

  function updateTurrets(dt) {
    for (let i = 0; i < turrets.length; i++) {
      if (!turrets[i].dead) turrets[i].update(dt);
    }
  }

  function tick(dt) {
    time += dt;
    updateAmbient(dt);
    FX.update(dt);

    if (state === 'PLAYING' && game.player && game.player.alive) {
      game.player.update(dt);
      waves.update(dt);
      hintTimer -= dt;
      if (hintTimer <= 0) ui.hint.classList.add('gone');
    }

    updateCamera(dt);
    updateBullets(bullets, dt);
    updateBullets(ebullets, dt);
    updateEnemies(dt);
    updatePickups(dt);
    updateTurrets(dt);
    for (const m of mines) if (!m.dead) m.update(dt);
    updateCrystals(dt);

    if (game.victoryTimer > 0) {
      game.victoryTimer -= dt;
      if (game.victoryTimer <= 0 && state !== 'GAMEOVER') winRun();
    }

    pruneDead(bullets);
    pruneDead(ebullets);
    pruneDead(enemies);
    pruneDead(pickups);
    pruneDead(turrets);
    pruneDead(mines);

    if (game.comboTimer > 0) {
      game.comboTimer = Math.max(0, game.comboTimer - dt);
      if (game.comboTimer === 0) {
        game.streak = 0;
        game.comboMult = 1;
      }
    }

  }

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - lastFrame) / 1000;
    lastFrame = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.1) dt = 0.1;

    if (state === 'PLAYING' || state === 'DYING') {
      if (hitstop > 0) {
        hitstop = Math.max(0, hitstop - dt);
      } else {
        acc += dt * timeScale;
        let steps = 0;
        while (acc >= STEP && steps < 5) {
          tick(STEP);
          acc -= STEP;
          steps++;
        }
        if (steps === 5) acc = 0;
      }
      if (state === 'DYING') {
        dyingTimer -= dt;
        if (dyingTimer <= 0) gameOver();
      }
    } else if (state === 'TITLE') {
      updateAmbient(dt);
    } else if (state === 'UPGRADE') {
      updateAmbient(dt);
      FX.update(dt);
    }

    render();
    if (now - lastHudPaint > 50) {
      lastHudPaint = now;
      updateHud(false);
    }
  }

  /* ---------- ввод ---------- */
  function handleKeyDown(e) {
    const code = e.code;
    if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();

    if (e.repeat) {
      keys.add(code);
      return;
    }
    keys.add(code);
    SFX.unlock();

    if (code === 'KeyM') {
      toggleMute();
      return;
    }

    if (state === 'TITLE') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        openMaps();
      }
      return;
    }
    if (state === 'MAPS') {
      if (code === 'Escape') toTitle();
      return;
    }
    if (state === 'SHIPS') {
      if (code === 'Escape') openMaps();
      else if (code === 'Enter') startSelectedRun();
      else if (code === 'Digit1') selectShipByIndex(0);
      else if (code === 'Digit2') selectShipByIndex(1);
      else if (code === 'Digit3') selectShipByIndex(2);
      else if (code === 'Digit4') selectShipByIndex(3);
      else if (code === 'Digit5') selectShipByIndex(4);
      return;
    }
    if (state === 'CODEX') {
      if (code === 'Escape') closeCodex();
      return;
    }
    if (state === 'PLAYING') {
      if (code === 'KeyP' || code === 'Escape') pause();
      return;
    }
    if (state === 'UPGRADE') {
      if (code === 'Digit1' || code === 'Numpad1') chooseUpgrade(0);
      else if (code === 'Digit2' || code === 'Numpad2') chooseUpgrade(1);
      else if (code === 'Digit3' || code === 'Numpad3') chooseUpgrade(2);
      return;
    }
    if (state === 'PAUSED') {
      if (code === 'KeyP' || code === 'Escape' || code === 'Enter') resume();
      else if (code === 'KeyR') startRun();
      else if (code === 'KeyC') openCodex('pause');
      return;
    }
    if (state === 'VICTORY') {
      if (code === 'Enter' || code === 'KeyR') startRun();
      else if (code === 'Escape') toTitle();
      return;
    }
    if (state === 'GAMEOVER') {
      if (code === 'Enter' || code === 'KeyR' || code === 'Space') {
        e.preventDefault();
        startRun();
      } else if (code === 'Escape') {
        toTitle();
      }
    }
  }

  function handleKeyUp(e) {
    keys.delete(e.code);
  }

  function resetTouchInput() {
    touch.moveX = 0;
    touch.moveY = 0;
    touch.firing = false;
    touch.aimActive = false;
    touch.aimHeld = false;
    touch.autoAim = false;
    touch.autoFireTimer = 0;
    autoAimTarget = null;
    touch.dash = false;
    touch.ability = false;
    if (ui.stickMoveKnob) ui.stickMoveKnob.style.transform = 'translate(-50%, -50%)';
    if (ui.stickAimKnob) ui.stickAimKnob.style.transform = 'translate(-50%, -50%)';
    setAimCaption(false);
  }

  function bindTouchControls() {
    if (!ui.touchUi) return;
    for (const cfg of [
      { el: ui.stickMove, knob: ui.stickMoveKnob, isAim: false },
      { el: ui.stickAim, knob: ui.stickAimKnob, isAim: true },
    ]) {
      if (!cfg.el) continue;
      let pointerId = null;
      const update = (e, fromDown = false) => {
        const rect = cfg.el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const maxR = rect.width * 0.34;
        let dx = e.clientX - cx;
        let dy = e.clientY - cy;
        const d = Math.hypot(dx, dy);
        if (d > maxR) {
          dx = (dx / d) * maxR;
          dy = (dy / d) * maxR;
        }
        const nx = dx / maxR;
        const ny = dy / maxR;
        cfg.knob.style.transform =
          'translate(-50%, -50%) translate(' + dx * 0.62 + 'px, ' + dy * 0.62 + 'px)';
        if (cfg.isAim) {
          touch.aimHeld = true;
          const mag = Math.hypot(nx, ny);
          if (fromDown) {
            // A tap anywhere on the aim stick means: pick the nearest target.
            touch.autoAim = true;
            touch.autoFireTimer = 0;
            touch.firing = true;
            touch.aimActive = true;
            setAimCaption(true);
          } else if (mag > 0.16) {
            // A deliberate drag switches back to manual aim.
            const a = Math.atan2(ny, nx);
            touch.autoAim = false;
            touch.autoFireTimer = 0;
            touch.aimX = Math.cos(a);
            touch.aimY = Math.sin(a);
            touch.aimActive = true;
            touch.firing = true;
            autoAimTarget = null;
            setAimCaption(false);
          } else {
            touch.autoAim = true;
            touch.firing = true;
            touch.aimActive = true;
            setAimCaption(true);
          }
        } else {
          touch.moveX = nx;
          touch.moveY = ny;
        }
      };
      const release = () => {
        pointerId = null;
        cfg.knob.style.transform = 'translate(-50%, -50%)';
        if (cfg.isAim) {
          touch.aimHeld = false;
          if (touch.autoAim) {
            // Tap/hold ended: keep a short aim-assisted burst, then stop.
            touch.autoFireTimer = 0.45;
            touch.firing = true;
            touch.aimActive = true;
          } else {
            touch.firing = false;
            touch.aimActive = false;
            autoAimTarget = null;
            setAimCaption(false);
          }
        } else {
          touch.moveX = 0;
          touch.moveY = 0;
        }
      };
      cfg.el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        SFX.unlock();
        pointerId = e.pointerId;
        cfg.el.setPointerCapture(e.pointerId);
        update(e, true);
      });
      cfg.el.addEventListener('pointermove', (e) => {
        if (e.pointerId !== pointerId) return;
        e.preventDefault();
        update(e);
      });
      cfg.el.addEventListener('pointerup', (e) => {
        if (e.pointerId === pointerId) release();
      });
      cfg.el.addEventListener('pointercancel', (e) => {
        if (e.pointerId === pointerId) release();
      });
    }

    if (ui.touchDash) {
      ui.touchDash.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        SFX.unlock();
        touch.dash = true;
        ui.touchDash.classList.add('pressed');
        setTimeout(() => ui.touchDash.classList.remove('pressed'), 120);
      });
    }
    if (ui.touchAbility) {
      ui.touchAbility.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        SFX.unlock();
        touch.ability = true;
        ui.touchAbility.classList.add('pressed');
        setTimeout(() => ui.touchAbility.classList.remove('pressed'), 120);
      });
    }
    if (ui.touchPause) {
      ui.touchPause.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        SFX.unlock();
        if (state === 'PLAYING') pause();
      });
    }
  }

  function bindEvents() {
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    canvas.addEventListener('pointermove', (e) => {
      const pt = pointerToView(e.clientX, e.clientY);
      mouse.sx = pt.x;
      mouse.sy = pt.y;
      mouse.inside = true;
      syncMouseWorld();
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      SFX.unlock();
      const pt = pointerToView(e.clientX, e.clientY);
      mouse.sx = pt.x;
      mouse.sy = pt.y;
      mouse.inside = true;
      syncMouseWorld();
      if (state === 'PLAYING') mouse.down = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) mouse.down = false;
    });
    canvas.addEventListener('pointerleave', () => {
      mouse.inside = false;
      mouse.down = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('blur', () => {
      keys.clear();
      mouse.down = false;
      if (state === 'PLAYING') pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        keys.clear();
        mouse.down = false;
        if (state === 'PLAYING') pause();
      }
    });

    ui.btnPlay.addEventListener('click', () => {
      SFX.unlock();
      if (state === 'TITLE') openMaps();
    });
    ui.btnHangar.addEventListener('click', () => {
      if (state === 'TITLE') openShips();
    });
    ui.btnCodex.addEventListener('click', () => {
      if (state === 'TITLE') openCodex('title');
    });
    ui.tabSurvival.addEventListener('click', () => {
      if (state === 'MAPS') setMapTab('survival');
    });
    ui.tabMissions.addEventListener('click', () => {
      if (state === 'MAPS') setMapTab('mission');
    });
    ui.btnMapsBack.addEventListener('click', () => {
      if (state === 'MAPS') toTitle();
    });
    ui.btnShipBack.addEventListener('click', () => {
      if (state === 'SHIPS') openMaps();
    });
    ui.btnShipStart.addEventListener('click', () => {
      if (state === 'SHIPS') startSelectedRun();
    });
    ui.btnCodexBack.addEventListener('click', () => {
      if (state === 'CODEX') closeCodex();
    });
    ui.codexTabEnemies.addEventListener('click', () => {
      game.codexTab = 'enemies';
      game.codexSelected = null;
      renderCodex();
    });
    ui.codexTabBosses.addEventListener('click', () => {
      game.codexTab = 'bosses';
      game.codexSelected = null;
      renderCodex();
    });
    ui.btnResume.addEventListener('click', () => {
      if (state === 'PAUSED') resume();
    });
    ui.btnRestart.addEventListener('click', () => {
      if (state === 'PAUSED') startRun();
    });
    ui.btnPauseCodex.addEventListener('click', () => {
      if (state === 'PAUSED') openCodex('pause');
    });
    ui.btnPauseMenu.addEventListener('click', () => {
      if (state === 'PAUSED') toTitle();
    });
    ui.btnAgain.addEventListener('click', () => {
      if (state === 'GAMEOVER') startRun();
    });
    ui.btnMenu.addEventListener('click', () => {
      if (state === 'GAMEOVER') toTitle();
    });
    ui.btnVictoryAgain.addEventListener('click', () => {
      if (state === 'VICTORY') startRun();
    });
    ui.btnVictoryMenu.addEventListener('click', () => {
      if (state === 'VICTORY') toTitle();
    });
    ui.mute.addEventListener('click', toggleMute);

    window.addEventListener('error', (e) => {
      showError(
        (e.message || 'unknown error') +
        (e.filename ? ' — ' + e.filename + ':' + e.lineno : '')
      );
    });
    window.addEventListener('unhandledrejection', (e) => {
      showError(String(e.reason));
    });

    // разблокировка WebAudio по первому жесту
    window.addEventListener('pointerdown', () => SFX.unlock());
    window.addEventListener('keydown', () => SFX.unlock());
  }

  /* ---------- smoke / debug API ---------- */
  function allFinite() {
    const list = [game.player, ...enemies, ...bullets, ...ebullets, ...pickups, ...turrets, ...crystals, ...mines];
    for (const o of list) {
      if (!o) continue;
      if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) return false;
    }
    return true;
  }

  function botNavigate(p, tx, ty) {
    const base = Math.atan2(ty - p.y, tx - p.x);
    const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.9, -1.9, 2.5, -2.5];
    for (const dist of [80, 150, 240]) {
      for (const off of offsets) {
        const a = base + off;
        const nx = p.x + Math.cos(a) * dist;
        const ny = p.y + Math.sin(a) * dist;
        if (nx < ARENA.left + 24 || nx > ARENA.right - 24 ||
            ny < ARENA.top + 24 || ny > ARENA.bottom - 24) continue;
        if (circleHitsWorld(nx, ny, 22)) continue;
        return a;
      }
    }
    return base;
  }

  function computeBotPath(sx, sy, tx, ty) {
    const CS = 55;
    const cols = Math.ceil(currentMap.w / CS);
    const rows = Math.ceil(currentMap.h / CS);
    const total = cols * rows;
    const free = new Uint8Array(total);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * CS + CS / 2;
        const y = r * CS + CS / 2;
        if (x < ARENA.left + 20 || x > ARENA.right - 20 || y < ARENA.top + 20 || y > ARENA.bottom - 20) continue;
        if (circleHitsWorld(x, y, 24)) continue;
        let blocked = false;
        for (const cr of crystals) {
          if (!cr.dead && U.dist(x, y, cr.x, cr.y) < cr.r + 26) { blocked = true; break; }
        }
        if (!blocked) free[r * cols + c] = 1;
      }
    }
    const nearest = (x, y) => {
      let c0 = U.clamp(Math.floor(x / CS), 0, cols - 1);
      let r0 = U.clamp(Math.floor(y / CS), 0, rows - 1);
      for (let rad = 0; rad < 8; rad++) {
        for (let r = r0 - rad; r <= r0 + rad; r++) {
          for (let c = c0 - rad; c <= c0 + rad; c++) {
            if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
            if (free[r * cols + c]) return r * cols + c;
          }
        }
      }
      return -1;
    };
    const start = nearest(sx, sy);
    const goal = nearest(tx, ty);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [{ x: tx, y: ty }];
    const prev = new Int32Array(total).fill(-1);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    prev[start] = start;
    let found = false;
    while (head < tail) {
      const cur = queue[head++];
      if (cur === goal) { found = true; break; }
      const c = cur % cols;
      const r = (cur - c) / cols;
      const neighbors = [
        r > 0 ? cur - cols : -1,
        r < rows - 1 ? cur + cols : -1,
        c > 0 ? cur - 1 : -1,
        c < cols - 1 ? cur + 1 : -1,
      ];
      for (const n of neighbors) {
        if (n < 0 || prev[n] !== -1 || !free[n]) continue;
        prev[n] = cur;
        queue[tail++] = n;
      }
    }
    if (!found) return null;
    const cells = [];
    let cur = goal;
    let guard = 0;
    while (cur !== start && guard++ < total) {
      const c = cur % cols;
      const r = (cur - c) / cols;
      cells.push({ x: c * CS + CS / 2, y: r * CS + CS / 2 });
      cur = prev[cur];
    }
    cells.reverse();
    if (cells.length && lineClearWorld(cells[cells.length - 1].x, cells[cells.length - 1].y, tx, ty)) {
      cells.push({ x: tx, y: ty });
    }
    return cells;
  }

  function botStep() {
    const p = game.player;
    let target = null;
    let td = Infinity;
    for (const e of enemies) {
      if (e.dead || !e.active) continue;
      const d = U.dist(p.x, p.y, e.x, e.y);
      if (d < td) {
        td = d;
        target = e;
      }
    }

    if (target) {
      mouse.x = target.x;
      mouse.y = target.y;
    }

    const center = mapCenter();
    const orbit = time * 0.85 + waves.n * 0.37;
    let tx = center.x + Math.cos(orbit) * 330;
    let ty = center.y + Math.sin(orbit) * 190;
    let blocked = false;
    if (target && !lineClearWorld(p.x, p.y, target.x, target.y)) {
      tx = target.x;
      ty = target.y;
      blocked = true;
    } else if (target && td < 160) {
      const away = Math.atan2(p.y - target.y, p.x - target.x);
      const side = Math.floor(time * 1.5) % 2 === 0 ? 1 : -1;
      const dodge = td < 26 ? away + side * Math.PI * 0.5 : away;
      tx = U.clamp(p.x + Math.cos(dodge) * 180, ARENA.left + 30, ARENA.right - 30);
      ty = U.clamp(p.y + Math.sin(dodge) * 180, ARENA.top + 30, ARENA.bottom - 30);
    }
    let angle = Math.atan2(ty - p.y, tx - p.x);
    if (blocked) {
      if (!game.bot.path || time - game.bot.pathT > 0.6) {
        game.bot.path = computeBotPath(p.x, p.y, target.x, target.y);
        game.bot.pathT = time;
        game.bot.pathIndex = 0;
      }
      if (game.bot.path && game.bot.path.length) {
        let wp = game.bot.path[game.bot.pathIndex] || game.bot.path[game.bot.path.length - 1];
        if (U.dist(p.x, p.y, wp.x, wp.y) < 38 && game.bot.pathIndex < game.bot.path.length - 1) {
          game.bot.pathIndex++;
          wp = game.bot.path[game.bot.pathIndex];
        }
        angle = Math.atan2(wp.y - p.y, wp.x - p.x);
      } else {
        angle = botNavigate(p, tx, ty);
      }
    } else {
      game.bot.path = null;
    }
    let mx = Math.cos(angle);
    let my = Math.sin(angle);
    if (p.x < ARENA.left + 30 && mx < -0.2) mx = 0;
    if (p.x > ARENA.right - 30 && mx > 0.2) mx = 0;
    if (p.y < ARENA.top + 30 && my < -0.2) my = 0;
    if (p.y > ARENA.bottom - 30 && my > 0.2) my = 0;
    if (Math.abs(mx) + Math.abs(my) < 0.1) {
      mx = Math.sin(time * 2) > 0 ? 1 : -1;
      my = Math.cos(time * 2) > 0 ? 1 : -1;
    }
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;

    if (game.bot.lastX || game.bot.lastY) {
      const moved = U.dist(p.x, p.y, game.bot.lastX, game.bot.lastY);
      if (moved < 1.5) game.bot.stuckT += 1 / 60;
      else game.bot.stuckT = 0;
    }
    game.bot.lastX = p.x;
    game.bot.lastY = p.y;
    if (game.bot.stuckT > 1.4) {
      const side = Math.floor(time * 0.9) % 2 === 0 ? 1 : -1;
      const a2 = Math.atan2(p.y - center.y, p.x - center.x) + side * Math.PI * 0.5;
      mx = Math.cos(a2);
      my = Math.sin(a2);
      game.bot.stuckT = 0;
    }
    game.bot.mx = mx;
    game.bot.my = my;
    game.bot.fire = true;
    game.bot.dash = !!target && td < 95 && p.dashCd <= 0;
    game.bot.ability = !!target && td < 300 && p.abilityCd <= 0;
  }

  function smokeRun(seconds = 75) {
    resetRun();
    state = 'PLAYING';
    game.god = true;
    timeScale = 1;
    hitstop = 0;
    acc = 0;
    dyingTimer = 0;
    setScreen(null);
    ui.hud.classList.add('visible');
    game.bot.active = true;
    mouse.down = true;
    waves.begin(1);

    const steps = Math.max(1, Math.round(seconds / STEP));
    for (let i = 0; i < steps; i++) {
      if (state === 'UPGRADE') chooseUpgrade(0);
      botStep();
      tick(STEP);
      if (state === 'GAMEOVER') break;
    }
    if (state === 'UPGRADE') chooseUpgrade(0);

    game.bot.active = false;
    game.bot.fire = false;
    game.bot.dash = false;
    mouse.down = false;
    const victory = state === 'VICTORY';
    const alive = game.player.alive && state !== 'GAMEOVER';
    const finite = allFinite();
    const result = {
      wave: waves.n,
      score: Math.round(game.score),
      kills: game.kills,
      hp: Math.round(game.player.hp),
      alive,
      sentry: game.spawned.sentry > 0,
      brute: game.spawned.brute > 0,
      drones: game.spawned.hound || 0,
      enemies: enemies.length,
      finite,
      victory,
      time: Math.round(time),
      best: game.best,
      upgrades: Object.values(game.upgrades).reduce((a, b) => a + b, 0),
      overheats: game.overheats,
      bossSeen: game.bossSeen,
      bossKilled: game.bossKilled,
      bossesKilled: game.bossesKilled,
      codex: codexCount(),
      coins: game.coins,
      runCoins: game.runCoins,
    };
    state = 'PAUSED';
    setScreen(null);
    return result;
  }

  function hideScreensForShot() {
    for (const screen of [
      ui.screenTitle, ui.screenMaps, ui.screenShips, ui.screenCodex,
      ui.screenPause, ui.screenOver, ui.screenUpgrade, ui.screenVictory,
    ]) {
      screen.classList.remove('active');
      screen.style.display = 'none';
    }
    ui.hud.classList.add('visible');
  }

  function demoRun(seconds = 18) {
    game.god = true;
    game.bot.active = true;
    mouse.down = true;
    const steps = Math.max(1, Math.round(seconds / STEP));
    for (let i = 0; i < steps; i++) {
      if (state === 'UPGRADE') chooseUpgrade(0);
      botStep();
      tick(STEP);
      if (state === 'GAMEOVER') break;
    }
    if (state === 'UPGRADE') chooseUpgrade(0);
    // оставляем бота играть, чтобы на кадре были пули, вспышки и движение
    game.bot.active = true;
    game.bot.fire = true;
    game.bot.dash = false;
    mouse.down = true;
    ui.banner.textContent = 'ВОЛНА ' + (waves.n || 1);
    ui.banner.classList.remove('show');
    void ui.banner.offsetWidth;
    ui.banner.classList.add('show');
    hideScreensForShot();
    updateHud(true);
  }

  window.__NEON__ = {
    start: startRun,
    smokeRun,
    stats: () => ({
      state,
      wave: waves.n,
      score: Math.round(game.score),
      kills: game.kills,
      hp: game.player ? Math.round(game.player.hp) : 0,
      heat: game.player ? Math.round(game.player.heat * 100) / 100 : 0,
      overheated: game.player ? game.player.overheated : false,
      upgrades: Object.values(game.upgrades).reduce((a, b) => a + b, 0),
      overheats: game.overheats,
      codex: codexCount(),
      turrets: turrets.length,
      abilityCd: game.player ? Math.round((game.player.abilityCd || 0) * 10) / 10 : 0,
      shieldTime: game.player ? Math.round((game.player.shieldTime || 0) * 10) / 10 : 0,
      phaseTime: game.player ? Math.round((game.player.phaseTime || 0) * 10) / 10 : 0,
      overdriveTime: game.player ? Math.round((game.player.overdriveTime || 0) * 10) / 10 : 0,
      touchMode,
      touchFire: touch.firing,
      touchAutoAim: touch.autoAim,
      autoTarget: autoAimTarget && !autoAimTarget.dead
        ? { x: Math.round(autoAimTarget.x), y: Math.round(autoAimTarget.y) } : null,
      touchMove: [Math.round(touch.moveX * 100) / 100, Math.round(touch.moveY * 100) / 100],
      coins: game.coins,
      runCoins: game.runCoins,
      ownedShips: [...game.ownedShips],
      camera: { x: Math.round(camera.x), y: Math.round(camera.y) },
      enemies: enemies.length,
      particles: FX.count(),
      best: game.best,
    }),
    setGod: (v) => { game.god = !!v; },
    hurt: (n = 10) => {
      if (!game.player) return;
      game.god = false;
      game.player.invuln = 0;
      game.player.takeDamage(n);
    },
    killPlayer: () => {
      if (!game.player) return;
      game.god = false;
      game.player.invuln = 0;
      game.player.takeDamage(9999);
    },
    openUpgrades,
    chooseUpgrade,
    openCodex,
    closeCodex,
    pause,
    resume,
    teleport: (x, y) => {
      if (!game.player) return;
      game.player.x = U.clamp(x, ARENA.left + 20, ARENA.right - 20);
      game.player.y = U.clamp(y, ARENA.top + 20, ARENA.bottom - 20);
      updateCamera(10);
    },
    damageCrystals: (dmg = 99999) => {
      for (const c of crystals) {
        if (!c.dead) hitCrystal(c, dmg, c.x, c.y);
      }
    },
    startWave: (n) => {
      waves.begin(Math.max(1, Math.min(50, n | 0)));
    },
    enemyInfo: () => ({
      player: game.player ? { x: Math.round(game.player.x), y: Math.round(game.player.y), vx: Math.round(game.player.vx || 0), vy: Math.round(game.player.vy || 0), angle: Math.round((game.player.angle || 0) * 100) / 100 } : null,
      camera: { x: Math.round(camera.x), y: Math.round(camera.y) },
      waveMode: waves.mode,
      queue: waves.queue.length,
      enemies: enemies.map((e) => ({
        t: e.type || (e.def ? e.def.id : '?'),
        x: Math.round(e.x),
        y: Math.round(e.y),
        hp: Math.round(e.hp),
        max: Math.round(e.maxHp),
        active: !!e.active,
        spawnT: Math.round((e.spawnT || 0) * 10) / 10,
        state: e.state || '',
        boss: !!e.isBoss,
        dist: game.player ? Math.round(U.dist(e.x, e.y, game.player.x, game.player.y)) : 0,
      })),
    }),
    spawnEnemy: (type, dx = 220, dy = 0) => {
      if (!game.player || !ENEMY_TYPES[type]) return null;
      const e = new Enemy(type, game.player.x + dx, game.player.y + dy, 1, 1);
      e.spawnT = 0.1;
      enemies.push(e);
      return type;
    },
    spawnBoss: (id) => {
      const def = DATA.BOSSES.find((b) => b.id === id) || DATA.BOSSES[0];
      if (!game.player) return null;
      const b = new Boss(def, game.player.x + 350, game.player.y, def.wave);
      b.spawnT = 0.2;
      enemies.push(b);
      return def.id;
    },
    advance: (sec) => {
      const n = Math.max(1, Math.round(sec / STEP));
      for (let i = 0; i < n; i++) tick(STEP);
    },
  };

  window.__ANDROID_BACK__ = () => {
    if (state === 'PLAYING') {
      pause();
      return 'handled';
    }
    if (state === 'CODEX') {
      closeCodex();
      return 'handled';
    }
    if (state === 'MAPS') {
      toTitle();
      return 'handled';
    }
    if (state === 'SHIPS') {
      openMaps();
      return 'handled';
    }
    if (state === 'PAUSED' || state === 'GAMEOVER' || state === 'VICTORY') {
      toTitle();
      return 'handled';
    }
    if (state === 'UPGRADE') return 'handled';
    return 'exit';
  };

  /* ---------- запуск ---------- */
  function init() {
    resize();
    setCurrentMap(DATA.MAPS[0], null);
    initDust();
    game.best = loadBest();
    game.codex = loadCodex();
    game.coins = loadCoins();
    game.ownedShips = loadOwnedShips();
    const mapParam = params.get('map');
    if (mapParam && DATA.MAPS.some((m) => m.id === mapParam)) game.mapId = mapParam;
    const missionParam = params.get('mission');
    if (missionParam) {
      const m = DATA.MISSIONS.find((x) => x.id === missionParam);
      if (m) {
        game.mode = 'mission';
        game.missionId = m.id;
        game.mapId = m.mapId;
      }
    }
    const shipParam = params.get('ship');
    if (shipParam && DATA.SHIPS.some((x) => x.id === shipParam)) game.shipId = shipParam;
    if (!isShipOwned(game.shipId)) game.shipId = DATA.SHIPS[0].id;
    syncMuteUi();
    bindEvents();
    bindTouchControls();
    stage.classList.toggle('touch-mode', touchMode);
    if (ui.hint) {
      ui.hint.textContent = touchMode
        ? 'ЛЕВЫЙ СТИК — ДВИЖЕНИЕ · ПРАВЫЙ — ПРИЦЕЛ · ТАП — АВТО-ОГОНЬ · РЫВОК/СПОСОБНОСТЬ — КНОПКИ'
        : 'WASD — движение · мышь — прицел · ЛКМ — огонь · Space — рывок · E — способность · P — пауза';
    }
    resetRun();
    state = 'TITLE';
    setScreen('title');
    ui.hud.classList.remove('visible');
    updateTitleMeta();
    updateCoinUI();
    updateHud(true);
    lastFrame = performance.now();
    requestAnimationFrame(frame);
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    if (params.get('smoke') === '1') {
      // прогон запускает js/smoke.js
    } else if (params.get('shot') === '1') {
      setTimeout(() => {
        startRun();
        hideScreensForShot();
        demoRun(18);
      }, 60);
    } else if (params.get('autoplay') === '1') {
      setTimeout(startRun, 120);
    }
  }

  init();
})();
