'use strict';

/* Частицы, кольца, всплывающий текст, тряска и кэш glow-спрайтов. */
const FX = (() => {
  const TAU = Math.PI * 2;
  const glowCache = new Map();
  const particles = [];
  const rings = [];
  const texts = [];
  const MAX_PARTICLES = ((navigator.maxTouchPoints || 0) > 0 || window.innerWidth < 900) ? 320 : 440;

  let shakeAmount = 0;
  let shakeX = 0;
  let shakeY = 0;

  /** Мягкий радиальный спрайт нужного цвета (кэшируется). */
  function glow(color) {
    let sprite = glowCache.get(color);
    if (sprite) return sprite;
    sprite = document.createElement('canvas');
    sprite.width = 64;
    sprite.height = 64;
    const g = sprite.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, U.hexA(color, 0.95));
    grad.addColorStop(0.22, U.hexA(color, 0.55));
    grad.addColorStop(0.55, U.hexA(color, 0.14));
    grad.addColorStop(1, U.hexA(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowCache.set(color, sprite);
    return sprite;
  }

  function spawn(x, y, opts = {}) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    const angle = opts.angle !== undefined ? opts.angle : Math.random() * TAU;
    const spread = opts.spread || 0;
    const a = angle + (spread ? (Math.random() * 2 - 1) * spread : 0);
    const speed = opts.speed !== undefined ? opts.speed : U.rand(40, 220);
    const life = opts.life !== undefined ? opts.life : U.rand(0.25, 0.6);
    const size = opts.size !== undefined ? opts.size : U.rand(1.5, 3.5);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * speed + (opts.vx || 0),
      vy: Math.sin(a) * speed + (opts.vy || 0),
      life,
      maxLife: life,
      size,
      color: opts.color || '#3ee9ff',
      drag: opts.drag !== undefined ? opts.drag : 2.4,
      shrink: opts.shrink !== false,
      additive: opts.additive !== false,
    });
  }

  function burst(x, y, color, count = 14, opts = {}) {
    for (let i = 0; i < count; i++) {
      spawn(x, y, {
        color: opts.color2 && Math.random() < 0.3 ? opts.color2 : color,
        angle: opts.angle,
        spread: opts.spread,
        speed: opts.speed !== undefined ? opts.speed * U.rand(0.45, 1.15) : U.rand(40, 260),
        life: opts.life !== undefined ? opts.life * U.rand(0.6, 1.2) : U.rand(0.25, 0.7),
        size: opts.size !== undefined ? opts.size * U.rand(0.7, 1.3) : U.rand(1.4, 3.6),
        drag: opts.drag,
        vx: opts.vx,
        vy: opts.vy,
      });
    }
  }

  function ring(x, y, opts = {}) {
    const life = opts.life !== undefined ? opts.life : 0.42;
    rings.push({
      x,
      y,
      r0: opts.r0 !== undefined ? opts.r0 : 4,
      r1: opts.r1 !== undefined ? opts.r1 : 58,
      life,
      maxLife: life,
      color: opts.color || '#ffffff',
      width: opts.width !== undefined ? opts.width : 2.5,
    });
  }

  function text(x, y, str, opts = {}) {
    const life = opts.life !== undefined ? opts.life : 0.9;
    texts.push({
      x,
      y,
      text: str,
      life,
      maxLife: life,
      vy: opts.vy !== undefined ? opts.vy : -42,
      color: opts.color || '#eaf6ff',
      size: opts.size || 15,
      weight: opts.weight || 700,
    });
  }

  function shake(amount) {
    shakeAmount = Math.min(20, shakeAmount + amount);
  }

  function update(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dt;
      if (r.life <= 0) rings.splice(i, 1);
    }

    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.y += t.vy * dt;
      t.vy = U.damp(t.vy, -6, 3, dt);
      t.life -= dt;
      if (t.life <= 0) texts.splice(i, 1);
    }

    if (shakeAmount > 0.05) {
      shakeX = (Math.random() * 2 - 1) * shakeAmount;
      shakeY = (Math.random() * 2 - 1) * shakeAmount;
      shakeAmount *= Math.exp(-7.5 * dt);
      if (shakeAmount < 0.05) {
        shakeAmount = 0;
        shakeX = 0;
        shakeY = 0;
      }
    } else {
      shakeX = 0;
      shakeY = 0;
    }
  }

  function drawParticles(ctx) {
    if (!particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const k = U.clamp(p.life / p.maxLife, 0, 1);
      const size = p.size * (p.shrink ? 0.35 + 0.65 * k : 1) * 6;
      ctx.globalAlpha = k * 0.85;
      ctx.drawImage(glow(p.color), p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.restore();
  }

  function drawRings(ctx) {
    if (!rings.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      const k = 1 - r.life / r.maxLife;
      const radius = r.r0 + (r.r1 - r.r0) * U.easeOutCubic(k);
      const alpha = Math.pow(1 - k, 1.35);
      if (radius < 1) continue;
      ctx.globalAlpha = alpha * 0.18;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * 4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = Math.max(0.5, r.width * (1 - k * 0.6));
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTexts(ctx) {
    if (!texts.length) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      const k = U.clamp(t.life / t.maxLife, 0, 1);
      const alpha = Math.min(1, k * 1.5);
      ctx.globalAlpha = alpha;
      ctx.font = `${t.weight} ${t.size}px ui-monospace, monospace`;
      ctx.fillStyle = t.color;
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 10;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  }

  function getShake() {
    return { x: shakeX, y: shakeY };
  }

  function clear() {
    particles.length = 0;
    rings.length = 0;
    texts.length = 0;
    shakeAmount = 0;
    shakeX = 0;
    shakeY = 0;
  }

  function count() {
    return particles.length + rings.length + texts.length;
  }

  return {
    glow,
    spawn,
    burst,
    ring,
    text,
    shake,
    update,
    drawParticles,
    drawRings,
    drawTexts,
    getShake,
    clear,
    count,
  };
})();
