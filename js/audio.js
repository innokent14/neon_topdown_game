'use strict';

/* Синтезированные звуки через WebAudio — без единого файла ассетов. */
const SFX = (() => {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  const volume = 0.22;

  try {
    muted = localStorage.getItem('neon.muted') === '1';
  } catch (e) { /* file:// или приватный режим */ }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      master.connect(ctx.destination);

      const len = Math.floor(ctx.sampleRate * 1.2);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return true;
    } catch (e) {
      ctx = null;
      return false;
    }
  }

  function tone(type, f0, f1, dur, gain, delay = 0) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t0);
    if (f1 && f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function noise(dur, gain, filterType, f0, f1, delay = 0, q = 1) {
    if (!ctx || muted || !noiseBuf) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(20, f0), t0);
    if (f1 && f1 !== f0) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    }
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.03);
  }

  const sounds = {
    shoot() {
      tone('square', 760, 300, 0.065, 0.035);
      noise(0.03, 0.018, 'highpass', 1800, 1200);
    },
    hit() {
      noise(0.05, 0.04, 'highpass', 1400, 900);
      tone('sine', 220, 120, 0.06, 0.025);
    },
    kill() {
      noise(0.17, 0.055, 'lowpass', 1500, 180);
      tone('sine', 110, 45, 0.2, 0.045);
    },
    brute() {
      noise(0.34, 0.09, 'lowpass', 900, 80);
      tone('sine', 72, 28, 0.42, 0.08);
    },
    hurt() {
      tone('sawtooth', 200, 60, 0.28, 0.09);
      noise(0.13, 0.045, 'lowpass', 700, 200);
    },
    overheat() {
      noise(0.5, 0.05, 'bandpass', 2400, 500, 0, 0.9);
      tone('sawtooth', 150, 72, 0.38, 0.03);
    },
    ability() {
      tone('triangle', 520, 980, 0.22, 0.035);
      noise(0.1, 0.02, 'bandpass', 1400, 2600, 0, 1.2);
    },
    shield() {
      tone('sine', 330, 660, 0.3, 0.04);
      tone('triangle', 495, 990, 0.28, 0.025, 0.04);
    },
    nova() {
      noise(0.5, 0.08, 'lowpass', 1800, 100, 0, 0.9);
      tone('sine', 120, 38, 0.5, 0.08);
    },
    upgradeOpen() {
      [392, 523, 659].forEach((f, i) => tone('triangle', f, f, 0.2, 0.028, i * 0.07));
    },
    upgrade() {
      [523, 659, 784, 1046].forEach((f, i) => tone('sine', f, f, 0.16, 0.035, i * 0.06));
    },
    dash() {
      noise(0.16, 0.04, 'bandpass', 900, 2200, 0, 1.5);
    },
    enemyShoot() {
      tone('triangle', 420, 180, 0.12, 0.03);
    },
    pickup() {
      tone('sine', 880, 880, 0.08, 0.04);
      tone('sine', 1320, 1320, 0.1, 0.035, 0.07);
    },
    wave() {
      [440, 554.37, 659.25].forEach((f, i) => tone('triangle', f, f, 0.22, 0.03, i * 0.09));
    },
    over() {
      [330, 247, 165, 110].forEach((f, i) => tone('sawtooth', f, f * 0.98, 0.3, 0.04, i * 0.16));
    },
    click() {
      tone('square', 660, 660, 0.04, 0.022);
    },
  };

  function unlock() {
    ensure();
  }

  function play(name) {
    if (!ctx) return; // контекст создаётся только по жесту пользователя
    const fn = sounds[name];
    if (fn) {
      try { fn(); } catch (e) { /* звук не должен ломать игру */ }
    }
  }

  function isMuted() {
    return muted;
  }

  function setMuted(value) {
    muted = !!value;
    try {
      localStorage.setItem('neon.muted', muted ? '1' : '0');
    } catch (e) { /* ignore */ }
    if (ctx && master) {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(muted ? 0 : volume, now, 0.02);
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  return { unlock, play, isMuted, setMuted, toggleMute, ensure };
})();
