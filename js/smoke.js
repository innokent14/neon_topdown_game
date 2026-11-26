'use strict';

/* Headless-приёмка: ?smoke=1 запускает бота, прогоняет симуляцию
   и пишет PASS/FAIL в DOM (для chromium --dump-dom). */
(() => {
  const params = new URLSearchParams(location.search);
  if (params.get('smoke') !== '1') return;

  function run() {
    const out = document.getElementById('smoke-out');
    const errors = [];
    window.addEventListener('error', (e) => errors.push(String(e.message || e)));
    window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

    let payload;
    try {
      const api = window.__NEON__;
      if (!api) throw new Error('window.__NEON__ отсутствует');
      const result = api.smokeRun(320);
      const checks = {
        wave3: result.wave >= 3,
        sentries: result.sentry === true,
        brutes: result.brute === true,
        finite: result.finite === true,
        alive: result.alive === true,
        scored: result.score > 0 && result.kills > 0,
        upgraded: result.upgrades >= 2,
        overheated: result.overheats > 0,
        boss: result.bossSeen === true && result.bossKilled === true,
        codex: result.codex >= 8,
        economy: result.runCoins > 0,
        noErrors: errors.length === 0,
      };
      const pass = Object.values(checks).every(Boolean);
      payload = { pass, checks, stats: result, errors };
    } catch (err) {
      payload = {
        pass: false,
        error: String((err && err.stack) || err),
      };
    }

    const text = JSON.stringify(payload);
    if (out) {
      out.hidden = false;
      out.textContent = text;
    }
    document.title = (payload.pass ? 'SMOKE:PASS ' : 'SMOKE:FAIL ') + text;
    document.documentElement.setAttribute('data-smoke', payload.pass ? 'pass' : 'fail');
    // eslint-disable-next-line no-console
    console.log('SMOKE', text);
  }

  const start = () => setTimeout(run, 120);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();
