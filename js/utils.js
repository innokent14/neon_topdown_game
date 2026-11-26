'use strict';

/* Математика, случайность и коллизии. Всё в мировых координатах 1200×700. */
const U = (() => {
  const TAU = Math.PI * 2;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
  const approach = (v, target, delta) =>
    v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);
  const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];

  const dist2 = (x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return dx * dx + dy * dy;
  };
  const dist = (x1, y1, x2, y2) => Math.sqrt(dist2(x1, y1, x2, y2));
  const angleTo = (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1);

  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const formatInt = (n) =>
    String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');

  const hexA = (hex, alpha) => {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const num = parseInt(h, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const shuffle = (arr, rng = Math.random) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  };

  /* mulberry32 — маленький seeded PRNG */
  const mulberry32 = (seed) => {
    let a = seed >>> 0;
    return function random() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /* ---------- коллизии ---------- */

  /** Пересечение окружности с AABB. Возвращает нормаль выталкивания или null. */
  const circleRect = (cx, cy, r, rect) => {
    const nx = clamp(cx, rect.x, rect.x + rect.w);
    const ny = clamp(cy, rect.y, rect.y + rect.h);
    let dx = cx - nx;
    let dy = cy - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 > r * r) return null;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      return { nx: dx / d, ny: dy / d, depth: r - d };
    }
    // центр внутри прямоугольника — выталкиваем через ближайшую грань
    const left = cx - rect.x;
    const right = rect.x + rect.w - cx;
    const top = cy - rect.y;
    const bottom = rect.y + rect.h - cy;
    const m = Math.min(left, right, top, bottom);
    if (m === left) return { nx: -1, ny: 0, depth: left + r };
    if (m === right) return { nx: 1, ny: 0, depth: right + r };
    if (m === top) return { nx: 0, ny: -1, depth: top + r };
    return { nx: 0, ny: 1, depth: bottom + r };
  };

  /** Выталкивает круг из прямоугольника. Мутирует {x,y,r}. */
  const resolveCircleRect = (circle, rect) => {
    const hit = circleRect(circle.x, circle.y, circle.r, rect);
    if (!hit) return false;
    circle.x += hit.nx * hit.depth;
    circle.y += hit.ny * hit.depth;
    return true;
  };

  /** Параметр t первого пересечения отрезка с окружностью или -1. */
  const segCircleT = (x1, y1, x2, y2, cx, cy, r) => {
    const fx = x1 - cx;
    const fy = y1 - cy;
    const c = fx * fx + fy * fy - r * r;
    if (c <= 0) return 0; // старт внутри окружности
    const dx = x2 - x1;
    const dy = y2 - y1;
    const a = dx * dx + dy * dy;
    if (a < 1e-9) return -1;
    const b = 2 * (fx * dx + fy * dy);
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    const sq = Math.sqrt(disc);
    const t1 = (-b - sq) / (2 * a);
    if (t1 >= 0 && t1 <= 1) return t1;
    const t2 = (-b + sq) / (2 * a);
    if (t2 >= 0 && t2 <= 1) return t2;
    return -1;
  };

  /** Параметр t входа отрезка в AABB (slab-метод) или -1. */
  const segRectT = (x1, y1, x2, y2, rect) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    let tmin = 0;
    let tmax = 1;
    const rx0 = rect.x;
    const rx1 = rect.x + rect.w;
    const ry0 = rect.y;
    const ry1 = rect.y + rect.h;

    if (Math.abs(dx) < 1e-9) {
      if (x1 < rx0 || x1 > rx1) return -1;
    } else {
      let a = (rx0 - x1) / dx;
      let b = (rx1 - x1) / dx;
      if (a > b) { const t = a; a = b; b = t; }
      if (a > tmin) tmin = a;
      if (b < tmax) tmax = b;
      if (tmin > tmax) return -1;
    }

    if (Math.abs(dy) < 1e-9) {
      if (y1 < ry0 || y1 > ry1) return -1;
    } else {
      let a = (ry0 - y1) / dy;
      let b = (ry1 - y1) / dy;
      if (a > b) { const t = a; a = b; b = t; }
      if (a > tmin) tmin = a;
      if (b < tmax) tmax = b;
      if (tmin > tmax) return -1;
    }
    return tmin;
  };

  /** Есть ли прямая видимость между точками (нет стен на отрезке). */
  const lineClear = (x1, y1, x2, y2, walls) => {
    for (let i = 0; i < walls.length; i++) {
      if (segRectT(x1, y1, x2, y2, walls[i]) >= 0) return false;
    }
    return true;
  };

  return {
    TAU,
    clamp,
    lerp,
    damp,
    approach,
    rand,
    randInt,
    pick,
    dist,
    dist2,
    angleTo,
    easeOutCubic,
    easeOutQuad,
    easeInOut,
    formatInt,
    hexA,
    shuffle,
    mulberry32,
    circleRect,
    resolveCircleRect,
    segCircleT,
    segRectT,
    lineClear,
  };
})();
