'use strict';

/* ============================================================
   NEON ARENA — игровое ядро
   ============================================================ */
(() => {
  const W = 1200;
  const H = 700;
  const TAU = Math.PI * 2;
  const STEP = 1 / 60;
  const MAX_ALIVE = 18;
  const DASH_CD = 1.1;
  const DASH_TIME = 0.12;
  const OVERCHARGE_TIME = 8;
  const HEAT_DELAY = 0.35;
  const HEAT_UNLOCK = 0.28;

  const ARENA = { left: 36, top: 36, right: 1164, bottom: 664 };
  const WALLS = [
    { x: 170, y: 140, w: 240, h: 42 },
    { x: 790, y: 140, w: 240, h: 42 },
    { x: 170, y: 518, w: 240, h: 42 },
    { x: 790, y: 518, w: 240, h: 42 },
    { x: 250, y: 320, w: 42, h: 140 },
    { x: 908, y: 320, w: 42, h: 140 },
  ];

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

  const ENEMY_TYPES = {
    drone: {
      r: 12, hp: 12, speed: 150, score: 100, touch: 12,
      color: C.magenta, sides: 4, spin: 1.8,
    },
    sentry: {
      r: 15, hp: 26, speed: 70, score: 150, touch: 10,
      color: C.cyan, sides: 6, spin: -0.9,
    },
    brute: {
      r: 26, hp: 90, speed: 55, score: 300, touch: 25,
      color: C.amber, sides: 8, spin: 0.5,
    },
  };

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
    combo: $('combo'),
    comboMult: $('combo-mult'),
    comboFill: $('combo-fill'),
    hint: $('hint'),
    banner: $('wave-banner'),
    damage: $('damage-flash'),
    titleBest: $('title-best'),
    overWave: $('over-wave'),
    overScore: $('over-score'),
    overBest: $('over-best'),
    overEyebrow: $('over-eyebrow'),
    recordNote: $('record-note'),
    screenTitle: $('screen-title'),
    screenPause: $('screen-pause'),
    screenOver: $('screen-over'),
    screenUpgrade: $('screen-upgrade'),
    upgradeCards: $('upgrade-cards'),
    upgradeWave: $('upgrade-wave'),
    buildList: $('build-list'),
    btnPlay: $('btn-play'),
    btnResume: $('btn-resume'),
    btnRestart: $('btn-restart'),
    btnAgain: $('btn-again'),
    btnMenu: $('btn-menu'),
    mute: $('mute-btn'),
    error: $('error-overlay'),
  };

  /* ---------- состояние ---------- */
  const params = new URLSearchParams(location.search);
  const seedParam = Number.parseInt(params.get('seed'), 10);

  const game = {
    player: null,
    score: 0,
    kills: 0,
    best: 0,
    streak: 0,
    comboTimer: 0,
    comboMult: 1,
    god: false,
    runs: 0,
    rng: Number.isFinite(seedParam) ? U.mulberry32(seedParam) : Math.random,
    spawned: { drone: 0, sentry: 0, brute: 0 },
    upgrades: {},
    overheats: 0,
    bot: { active: false, mx: 0, my: 0, dash: false, fire: false },
  };

  const bullets = [];
  const ebullets = [];
  const enemies = [];
  const pickups = [];
  const dust = [];

  const keys = new Set();
  const mouse = { x: 760, y: 330, down: false, inside: true };

  let state = 'TITLE';
  let time = 0;
  let ambT = 0;
  let timeScale = 1;
  let hitstop = 0;
  let dyingTimer = 0;
  let acc = 0;
  let hintTimer = 0;
  let hudLow = false;
  let bgCanvas = null;
  let lastFrame = performance.now();

  const hudCache = {
    hp: null, score: null, wave: null, left: null, best: null, combo: null, overheated: null,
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

  function toWorld(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left) * (W / r.width),
      y: (clientY - r.top) * (H / r.height),
    };
  }

  /* ---------- фон ---------- */
  function buildBackground() {
    const S = 2;
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = W * S;
    bgCanvas.height = H * S;
    const g = bgCanvas.getContext('2d');
    g.scale(S, S);

    const base = g.createLinearGradient(0, 0, W * 0.35, H);
    base.addColorStop(0, '#070c18');
    base.addColorStop(0.5, '#050912');
    base.addColorStop(1, '#03060d');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);

    const spots = [
      { x: 250, y: 170, r: 420, c: 'rgba(62,233,255,0.11)' },
      { x: 960, y: 540, r: 460, c: 'rgba(255,61,139,0.1)' },
      { x: 600, y: 360, r: 560, c: 'rgba(120,90,255,0.07)' },
    ];
    for (const s of spots) {
      const rg = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      rg.addColorStop(0, s.c);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, W, H);
    }

    for (let x = 40; x < W; x += 40) {
      g.strokeStyle = x % 200 === 0 ? 'rgba(110,170,255,0.09)' : 'rgba(110,170,255,0.038)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x + 0.5, 0);
      g.lineTo(x + 0.5, H);
      g.stroke();
    }
    for (let y = 40; y < H; y += 40) {
      g.strokeStyle = y % 200 === 0 ? 'rgba(110,170,255,0.09)' : 'rgba(110,170,255,0.038)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, y + 0.5);
      g.lineTo(W, y + 0.5);
      g.stroke();
    }

    g.save();
    g.translate(W / 2, H / 2);
    for (const r of [150, 232, 318]) {
      g.strokeStyle = 'rgba(62,233,255,0.04)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.stroke();
    }
    g.setLineDash([3, 12]);
    g.strokeStyle = 'rgba(255,61,139,0.055)';
    g.beginPath();
    g.arc(0, 0, 275, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.restore();

    const pads = [[600, 58], [600, 642], [58, 350], [1142, 350]];
    for (const [px, py] of pads) {
      g.strokeStyle = 'rgba(255,61,139,0.12)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(px, py, 44, 0, TAU);
      g.stroke();
      g.setLineDash([5, 9]);
      g.beginPath();
      g.arc(px, py, 56, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = 'rgba(62,233,255,0.12)';
      g.beginPath();
      g.moveTo(px - 12, py);
      g.lineTo(px + 12, py);
      g.moveTo(px, py - 12);
      g.lineTo(px, py + 12);
      g.stroke();
    }

    for (const w of WALLS) {
      g.save();
      g.shadowColor = 'rgba(62,233,255,0.7)';
      g.shadowBlur = 20;
      g.fillStyle = 'rgba(13,23,42,0.97)';
      g.fillRect(w.x, w.y, w.w, w.h);
      g.restore();

      g.strokeStyle = 'rgba(62,233,255,0.6)';
      g.lineWidth = 1.3;
      g.strokeRect(w.x + 0.7, w.y + 0.7, w.w - 1.4, w.h - 1.4);

      g.strokeStyle = 'rgba(62,233,255,0.14)';
      g.lineWidth = 1;
      g.strokeRect(w.x + 6, w.y + 6, w.w - 12, w.h - 12);

      const edge = g.createLinearGradient(w.x, 0, w.x + w.w, 0);
      edge.addColorStop(0, 'rgba(62,233,255,0)');
      edge.addColorStop(0.5, 'rgba(62,233,255,0.85)');
      edge.addColorStop(1, 'rgba(62,233,255,0)');
      g.fillStyle = edge;
      g.fillRect(w.x, w.y - 0.5, w.w, 1.6);

      g.fillStyle = 'rgba(255,182,72,0.7)';
      g.fillRect(w.x + 8, w.y + w.h - 4, 14, 2);
      g.fillRect(w.x + w.w - 22, w.y + 2, 14, 2);
    }

    g.strokeStyle = 'rgba(62,233,255,0.3)';
    g.lineWidth = 1.5;
    g.strokeRect(18, 18, W - 36, H - 36);
    g.strokeStyle = 'rgba(255,61,139,0.16)';
    g.strokeRect(26, 26, W - 52, H - 52);

    const corners = [
      [18, 18, 1, 1],
      [W - 18, 18, -1, 1],
      [18, H - 18, 1, -1],
      [W - 18, H - 18, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      g.strokeStyle = 'rgba(62,233,255,0.8)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx + sx * 26, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + sy * 26);
      g.stroke();
    }

    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.9);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.42)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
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

  function drawAmbient() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.5 + 0.5 * Math.sin(ambT * 0.55);
    const cyan = FX.glow(C.cyan);
    const magenta = FX.glow(C.magenta);

    ctx.globalAlpha = 0.03 + pulse * 0.02;
    ctx.drawImage(cyan, 60, 30, 560, 560);
    ctx.drawImage(magenta, 680, 200, 600, 600);
    ctx.globalAlpha = 0.025;
    ctx.drawImage(cyan, 460, 250, 420, 420);

    for (const d of dust) {
      const s = d.r * 7;
      ctx.globalAlpha = d.a * (0.65 + 0.35 * Math.sin(ambT * 1.4 + d.p));
      ctx.drawImage(cyan, d.x - s / 2, d.y - s / 2, s, s);
    }
    ctx.restore();
  }

  /* ---------- сущности ---------- */
  class Player {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.r = 13;
      this.maxHp = 100;
      this.hp = 100;
      this.vx = 0;
      this.vy = 0;
      this.speed = 320;
      this.angle = -Math.PI / 2;
      this.fireCd = 0;
      this.fireRate = 7.5;
      this.damage = 12;
      this.bulletSpeed = 900;
      this.bulletR = 3.4;
      this.heat = 0;
      this.heatPerShot = 0.07;
      this.cooling = 0.55;
      this.heatDelay = 0;
      this.overheated = false;
      this.dashTime = 0;
      this.dashCd = 0;
      this.dashCdMax = DASH_CD;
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
    }

    update(dt) {
      if (!this.alive) return;

      const aim = Math.atan2(mouse.y - this.y, mouse.x - this.x);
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
          color: C.cyan,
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
        this.vx += (ix * this.speed - this.vx) * k;
        this.vy += (iy * this.speed - this.vy) * k;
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
              color: Math.random() < 0.25 ? C.white : C.cyan,
              size: U.rand(0.9, 2.1),
              life: U.rand(0.12, 0.3),
              speed: U.rand(20, 85),
              angle: back + U.rand(-0.4, 0.4),
              drag: 3.4,
            }
          );
        }
      }

      const wantDash = keys.has('Space') || (game.bot.active && game.bot.dash);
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
        FX.ring(this.x, this.y, { color: C.cyan, r0: 8, r1: 44, life: 0.28, width: 2 });
        FX.burst(this.x, this.y, C.cyan, 8, { speed: [40, 170], size: [0.8, 2] });
        FX.shake(2.5);
        SFX.play('dash');
      }

      this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
      this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);
      for (const w of WALLS) U.resolveCircleRect(this, w);
      this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
      this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);

      this.fireCd -= dt;
      if (
        (mouse.down || (game.bot.active && game.bot.fire)) &&
        this.fireCd <= 0 &&
        !this.overheated
      ) {
        this.shoot(aim);
      }
    }

    shoot(aim) {
      const over = this.overcharge > 0;
      const hot = this.heat > 0.62;
      const color = over || hot ? C.amber : C.cyan;
      this.fireCd = (1 / this.fireRate) * (over ? 0.78 : 1);
      const mx = this.x + Math.cos(aim) * 20;
      const my = this.y + Math.sin(aim) * 20;
      const offsets = over ? [-0.145, 0, 0.145] : [0];
      for (const off of offsets) {
        const a = aim + off + U.rand(-0.02, 0.02);
        bullets.push(
          new Bullet(mx, my, a, this.bulletSpeed, this.damage, this.bulletR, color, 'player')
        );
      }
      this.recoil = 2.6;
      this.muzzle = 0.07;

      this.heat = Math.min(1, this.heat + this.heatPerShot);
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
      if (!this.alive || game.god || this.invuln > 0) return false;
      this.hp -= dmg;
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
      FX.text(this.x, this.y - 30, '-' + Math.round(dmg), { color: C.danger, size: 16 });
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

      if (this.owner === 'player') {
        let target = null;
        let targetT = 2;
        for (const e of enemies) {
          if (e.dead || !e.active) continue;
          const t = U.segCircleT(px, py, this.x, this.y, e.x, e.y, e.r);
          if (t >= 0 && t < targetT) {
            targetT = t;
            target = e;
          }
        }
        if (target && targetT <= wallT) {
          const hx = px + (this.x - px) * targetT;
          const hy = py + (this.y - py) * targetT;
          this.dead = true;
          target.hit(this.damage, hx, hy);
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

  class Enemy {
    constructor(type, x, y, hpMult, speedMult) {
      const cfg = ENEMY_TYPES[type];
      this.type = type;
      this.cfg = cfg;
      this.x = x;
      this.y = y;
      this.lastX = x;
      this.lastY = y;
      this.vx = 0;
      this.vy = 0;
      this.r = cfg.r;
      this.hp = cfg.hp * hpMult;
      this.maxHp = this.hp;
      this.speed = cfg.speed * speedMult;
      this.dead = false;
      this.active = false;
      this.spawnT = 0.6;
      this.t = 0;
      this.rot = U.rand(0, TAU);
      this.phase = U.rand(0, TAU);
      this.strafe = Math.random() < 0.5 ? -1 : 1;
      this.hitFlash = 0;
      this.fireTimer = U.rand(0.7, 1.8);
      this.charge = 0;
      this.touchCd = 0;
      this.stuckT = 0;
    }

    update(dt) {
      if (this.dead) return;
      this.t += dt;
      this.rot += this.cfg.spin * dt;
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

      if (this.type === 'sentry') {
        this.updateSentry(dt, targetable ? p : null);
      } else {
        this.updateChaser(dt, targetable ? p : null);
      }

      // мягкое расталкивание, чтобы враги не слипались в одну точку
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

      // отталкивание от стен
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

      this.x += this.vx * dt;
      this.y += this.vy * dt;

      for (const w of WALLS) U.resolveCircleRect(this, w);
      this.x = U.clamp(this.x, ARENA.left + this.r, ARENA.right - this.r);
      this.y = U.clamp(this.y, ARENA.top + this.r, ARENA.bottom - this.r);

      // анти-застревание
      this.stuckT += dt;
      if (this.stuckT > 1.15) {
        const moved = U.dist(this.x, this.y, this.lastX, this.lastY);
        if (moved < 10 && (!p || !p.alive || U.dist(this.x, this.y, p.x, p.y) > 100)) {
          const a = U.angleTo(this.x, this.y, p ? p.x : W / 2, p ? p.y : H / 2) +
            (Math.PI / 2) * this.strafe;
          this.vx = Math.cos(a) * this.speed * 1.5;
          this.vy = Math.sin(a) * this.speed * 1.5;
        }
        this.lastX = this.x;
        this.lastY = this.y;
        this.stuckT = 0;
      }

      if (targetable && this.touchCd <= 0) {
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

    updateChaser(dt, p) {
      if (!p) {
        this.vx *= Math.exp(-2 * dt);
        this.vy *= Math.exp(-2 * dt);
        return;
      }
      const a = U.angleTo(this.x, this.y, p.x, p.y);
      let tx = Math.cos(a) * this.speed;
      let ty = Math.sin(a) * this.speed;
      if (this.type === 'drone') {
        const wob = Math.sin(this.t * 2.6 + this.phase) * this.speed * 0.4;
        tx += Math.cos(a + Math.PI / 2) * wob;
        ty += Math.sin(a + Math.PI / 2) * wob;
      } else {
        const pulse = 1 + Math.sin(this.t * 2 + this.phase) * 0.12;
        tx *= pulse;
        ty *= pulse;
      }
      const k = 1 - Math.exp(-3.4 * dt);
      this.vx += (tx - this.vx) * k;
      this.vy += (ty - this.vy) * k;
    }

    updateSentry(dt, p) {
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
      if (d > 410) {
        tx = (dx / d) * this.speed;
        ty = (dy / d) * this.speed;
      } else if (d < 270) {
        tx = (-dx / d) * this.speed;
        ty = (-dy / d) * this.speed;
      } else {
        tx = (-dy / d) * this.speed * this.strafe;
        ty = (dx / d) * this.speed * this.strafe;
      }
      const k = 1 - Math.exp(-3.6 * dt);
      this.vx += (tx - this.vx) * k;
      this.vy += (ty - this.vy) * k;

      this.fireTimer -= dt;
      if (this.charge > 0) {
        this.charge -= dt;
        if (this.charge <= 0) {
          this.charge = 0;
          const a = Math.atan2(p.y - this.y, p.x - this.x);
          const mx = this.x + Math.cos(a) * (this.r + 8);
          const my = this.y + Math.sin(a) * (this.r + 8);
          ebullets.push(new Bullet(mx, my, a, 285, 10, 4.6, C.magenta, 'enemy'));
          FX.burst(mx, my, C.magenta, 6, {
            angle: a,
            spread: 0.5,
            speed: [40, 190],
            life: [0.1, 0.3],
            size: [1, 2.2],
          });
          FX.ring(mx, my, { color: C.magenta, r0: 2, r1: 24, life: 0.28, width: 2 });
          this.fireTimer = 2 + Math.random() * 0.7;
          SFX.play('enemyShoot');
        }
      } else if (this.fireTimer <= 0 && d < 560 && U.lineClear(this.x, this.y, p.x, p.y, WALLS)) {
        this.charge = 0.38;
        SFX.play('click');
      }
    }

    hit(dmg, hx, hy) {
      if (this.dead || !this.active) return;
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

      const big = this.type === 'brute';
      FX.burst(this.x, this.y, cfg.color, big ? 50 : 22, {
        speed: [50, big ? 500 : 320],
        life: [0.25, big ? 0.9 : 0.65],
        size: [1, big ? 4 : 3],
      });
      FX.burst(this.x, this.y, C.white, big ? 12 : 6, {
        speed: [40, 300],
        life: [0.15, 0.5],
        size: [0.8, 2.4],
      });
      FX.ring(this.x, this.y, {
        color: cfg.color,
        r0: 6,
        r1: big ? 150 : 62,
        life: big ? 0.6 : 0.4,
        width: big ? 4 : 2.5,
      });
      FX.text(this.x, this.y - this.r - 12, '+' + U.formatInt(points), {
        color: cfg.color,
        size: big ? 20 : 14,
        life: 1,
      });
      FX.shake(big ? 13 : 3.6);
      if (big) {
        FX.ring(this.x, this.y, { color: C.amber, r0: 10, r1: 210, life: 0.8, width: 3 });
        hitstop = Math.max(hitstop, 0.05);
        SFX.play('brute');
      } else {
        SFX.play('kill');
      }
      maybeDrop(this.x, this.y);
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
    if (WALLS.some((w) => U.circleRect(x, y, 14, w))) return;
    pickups.push(new Pickup(type, x, y));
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

    reset() {
      this.n = 0;
      this.mode = 'idle';
      this.queue.length = 0;
      this.spawnTimer = 0;
      this.intermission = 0;
      this.hpMult = 1;
      this.speedMult = 1;
    },

    buildQueue(n) {
      const total = Math.min(30, 6 + 3 * (n - 1));
      const sentryShare = Math.min(0.26, 0.09 + n * 0.015);
      const bruteShare = Math.min(0.16, 0.03 + n * 0.012);
      let sentries = n >= 2 ? Math.max(1, Math.round(total * sentryShare)) : 0;
      let brutes = n >= 3 ? Math.max(1, Math.round(total * bruteShare)) : 0;
      while (sentries + brutes > Math.max(0, total - 2)) {
        if (brutes > 1) brutes--;
        else if (sentries > 1) sentries--;
        else break;
      }
      const drones = Math.max(0, total - sentries - brutes);
      const queue = [];
      for (let i = 0; i < drones; i++) queue.push('drone');
      for (let i = 0; i < sentries; i++) queue.push('sentry');
      for (let i = 0; i < brutes; i++) queue.push('brute');
      // первые враги волны — почти всегда дроны
      for (let i = 0; i < Math.min(3, queue.length); i++) {
        if (queue[i] !== 'drone') {
          const j = queue.findIndex((t) => t === 'drone');
          if (j > i) {
            const tmp = queue[i];
            queue[i] = queue[j];
            queue[j] = tmp;
          }
        }
      }
      return U.shuffle(queue, game.rng);
    },

    begin(n) {
      this.n = n;
      this.mode = 'spawning';
      this.queue = this.buildQueue(n);
      this.hpMult = 1 + 0.09 * (n - 1);
      this.speedMult = Math.min(1.35, 1 + 0.03 * (n - 1));
      this.spawnTimer = n === 1 ? 1 : 0.8;
      showBanner('ВОЛНА ' + n);
      SFX.play('wave');
    },

    remaining() {
      return this.queue.length + enemies.length;
    },

    update(dt) {
      if (!game.player || !game.player.alive) return;

      if (this.mode === 'spawning') {
        if (this.queue.length > 0 && enemies.length < MAX_ALIVE) {
          this.spawnTimer -= dt;
          if (this.spawnTimer <= 0) {
            this.spawnOne();
            this.spawnTimer = U.rand(0.55, 0.82);
          }
        } else {
          this.spawnTimer = Math.max(this.spawnTimer, 0.2);
        }
        if (this.queue.length === 0) this.mode = 'clearing';
      } else if (this.mode === 'clearing') {
        if (enemies.length === 0) {
          this.mode = 'intermission';
          this.intermission = 1.6;
          const p = game.player;
          if (p && p.alive && p.hp < p.maxHp) {
            const heal = Math.min(12, p.maxHp - p.hp);
            p.hp += heal;
            FX.text(p.x, p.y - 32, '+' + Math.round(heal), { color: C.heal, size: 14 });
          }
          openUpgrades();
        }
      } else if (this.mode === 'intermission') {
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

  function findSpawnPoint() {
    const p = game.player;
    for (let attempt = 0; attempt < 48; attempt++) {
      const side = U.randInt(0, 3);
      let x;
      let y;
      if (side === 0) {
        x = ARENA.left + 24;
        y = U.rand(ARENA.top + 40, ARENA.bottom - 40);
      } else if (side === 1) {
        x = ARENA.right - 24;
        y = U.rand(ARENA.top + 40, ARENA.bottom - 40);
      } else if (side === 2) {
        x = U.rand(ARENA.left + 40, ARENA.right - 40);
        y = ARENA.top + 24;
      } else {
        x = U.rand(ARENA.left + 40, ARENA.right - 40);
        y = ARENA.bottom - 24;
      }
      if (p && U.dist(x, y, p.x, p.y) < 260) continue;
      if (WALLS.some((w) => U.circleRect(x, y, 34, w))) continue;
      if (enemies.some((e) => U.dist(x, y, e.x, e.y) < 50)) continue;
      return { x, y };
    }
    return { x: ARENA.left + 26, y: H / 2 };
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

    if (e.type === 'sentry' && e.charge > 0) {
      const p = game.player;
      if (p && p.alive) {
        const prog = 1 - U.clamp(e.charge / 0.38, 0, 1);
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        ctx.save();
        ctx.globalAlpha = 0.15 + prog * 0.35;
        ctx.strokeStyle = C.magenta;
        ctx.lineWidth = 1 + prog;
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
      ctx.strokeStyle = C.cyan;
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
    const heatColor = p.overheated ? C.danger : p.heat > 0.62 ? C.amber : C.cyan;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.32;
    ctx.drawImage(FX.glow(C.cyan), -38, -38, 76, 76);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(FX.glow(C.cyan), -10 - flame, -7, 18 + flame, 14);
    ctx.globalCompositeOperation = 'source-over';

    const blink = p.invuln > 0 && Math.floor(time * 22) % 2 === 0;
    ctx.globalAlpha = blink ? 0.35 : 1;

    ctx.beginPath();
    ctx.moveTo(-8, -4);
    ctx.lineTo(-8 - flame, 0);
    ctx.lineTo(-8, 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(62,233,255,0.55)';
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
    ctx.strokeStyle = p.hitFlash > 0 ? '#ffffff' : p.overheated ? C.danger : C.cyan;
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
    if (!mouse.inside) return;
    ctx.save();
    ctx.translate(mouse.x, mouse.y);
    ctx.rotate(ambT * 0.9);
    ctx.strokeStyle = 'rgba(62,233,255,0.82)';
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
    const sx = canvas.width / W;
    const sy = canvas.height / H;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.fillStyle = '#03050b';
    ctx.fillRect(0, 0, W, H);

    const shake = FX.getShake();
    ctx.save();
    ctx.translate(shake.x, shake.y);

    if (bgCanvas) ctx.drawImage(bgCanvas, -8, -5, W + 16, H + 10);
    drawAmbient();

    for (const pk of pickups) drawPickup(pk);
    for (const e of enemies) drawEnemy(e);
    if (game.player) drawPlayer(game.player);
    for (const b of bullets) drawBullet(b);
    for (const b of ebullets) drawBullet(b);

    FX.drawRings(ctx);
    FX.drawParticles(ctx);
    FX.drawTexts(ctx);
    ctx.restore();

    if (state === 'PLAYING') drawCrosshair();
  }

  /* ---------- интерфейс ---------- */
  function setScreen(name) {
    const map = {
      title: ui.screenTitle,
      pause: ui.screenPause,
      over: ui.screenOver,
      upgrade: ui.screenUpgrade,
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
    game.player = new Player(W / 2, H / 2 + 30);
    game.score = 0;
    game.kills = 0;
    game.streak = 0;
    game.comboTimer = 0;
    game.comboMult = 1;
    game.god = false;
    game.spawned = { drone: 0, sentry: 0, brute: 0 };
    game.upgrades = {};
    game.overheats = 0;
    game.bot.active = false;
    game.bot.fire = false;
    game.bot.dash = false;
    game.bot.mx = 0;
    game.bot.my = 0;

    bullets.length = 0;
    ebullets.length = 0;
    enemies.length = 0;
    pickups.length = 0;
    upgradeOptions = [];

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
    updateBuildList();
    updateHud(true);
  }

  function startRun() {
    SFX.unlock();
    resetRun();
    state = 'PLAYING';
    timeScale = 1;
    hitstop = 0;
    dyingTimer = 0;
    acc = 0;
    keys.delete('Space');
    mouse.down = false;
    ui.hud.classList.add('visible');
    ui.hint.classList.remove('gone');
    hintTimer = 8;
    setScreen(null);
    waves.begin(1);
    updateHud(true);
    syncMuteUi();
  }

  function pause() {
    if (state !== 'PLAYING') return;
    state = 'PAUSED';
    mouse.down = false;
    keys.clear();
    updateBuildList();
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
    updateHud(true);
  }

  function gameOver() {
    state = 'GAMEOVER';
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

    setScreen('over');
    ui.hud.classList.remove('visible');
    lowHpOff();
    SFX.play('over');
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

    updateBullets(bullets, dt);
    updateBullets(ebullets, dt);
    updateEnemies(dt);
    updatePickups(dt);

    pruneDead(bullets);
    pruneDead(ebullets);
    pruneDead(enemies);
    pruneDead(pickups);

    if (game.comboTimer > 0) {
      game.comboTimer = Math.max(0, game.comboTimer - dt);
      if (game.comboTimer === 0) {
        game.streak = 0;
        game.comboMult = 1;
      }
    }

    updateHud(false);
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
    updateHud(false);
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
        startRun();
      }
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

  function bindEvents() {
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    canvas.addEventListener('pointermove', (e) => {
      const pt = toWorld(e.clientX, e.clientY);
      mouse.x = pt.x;
      mouse.y = pt.y;
      mouse.inside = true;
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      SFX.unlock();
      const pt = toWorld(e.clientX, e.clientY);
      mouse.x = pt.x;
      mouse.y = pt.y;
      mouse.inside = true;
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
      if (state === 'TITLE') startRun();
    });
    ui.btnResume.addEventListener('click', () => {
      if (state === 'PAUSED') resume();
    });
    ui.btnRestart.addEventListener('click', () => {
      if (state === 'PAUSED') startRun();
    });
    ui.btnAgain.addEventListener('click', () => {
      if (state === 'GAMEOVER') startRun();
    });
    ui.btnMenu.addEventListener('click', () => {
      if (state === 'GAMEOVER') toTitle();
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
    const list = [game.player, ...enemies, ...bullets, ...ebullets, ...pickups];
    for (const o of list) {
      if (!o) continue;
      if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) return false;
    }
    return true;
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

    const orbit = time * 0.85 + waves.n * 0.37;
    let tx = 600 + Math.cos(orbit) * 330;
    let ty = 360 + Math.sin(orbit) * 190;
    if (target && td < 160) {
      tx = p.x - (target.x - p.x) * 2.2;
      ty = p.y - (target.y - p.y) * 2.2;
    }
    const dx = tx - p.x;
    const dy = ty - p.y;
    const dl = Math.hypot(dx, dy) || 1;
    game.bot.mx = dx / dl;
    game.bot.my = dy / dl;
    game.bot.fire = true;
    game.bot.dash = !!target && td < 95 && p.dashCd <= 0;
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
      drones: game.spawned.drone,
      enemies: enemies.length,
      finite,
      time: Math.round(time),
      best: game.best,
      upgrades: Object.values(game.upgrades).reduce((a, b) => a + b, 0),
      overheats: game.overheats,
    };
    state = 'PAUSED';
    setScreen(null);
    return result;
  }

  function hideScreensForShot() {
    for (const screen of [ui.screenTitle, ui.screenPause, ui.screenOver, ui.screenUpgrade]) {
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
    pause,
    resume,
    advance: (sec) => {
      const n = Math.max(1, Math.round(sec / STEP));
      for (let i = 0; i < n; i++) tick(STEP);
    },
  };

  /* ---------- запуск ---------- */
  function init() {
    resize();
    buildBackground();
    initDust();
    game.best = loadBest();
    syncMuteUi();
    bindEvents();
    resetRun();
    state = 'TITLE';
    setScreen('title');
    ui.hud.classList.remove('visible');
    updateHud(true);
    lastFrame = performance.now();
    requestAnimationFrame(frame);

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
