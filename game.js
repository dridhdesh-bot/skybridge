/* Skybridge - hold to build the bridge, release to cross. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const canvas = $('game');
  const ctx = canvas.getContext('2d');

  /* ---------- Logical world ---------- */
  const W = 420;
  const H = 760;
  const TOP = 548; // tower top line
  const GROW = 235; // bridge growth speed, px per second
  const WALK = 195; // hero walk speed, px per second
  const GRAV = 2300;
  const MAXLEN = 380;
  const PERFECT = 7;

  const THEMES = [
    { a: '#231246', b: '#7a4dff', glow: '#ff8fc7', sun: '#ffe27a', tower: '#2a1a5e', tower2: '#170d3a', edge: '#ffd76a', accent: '#ff8fc7' },
    { a: '#37134f', b: '#ff7a59', glow: '#ffd23f', sun: '#fff3b0', tower: '#4a1f3f', tower2: '#2a0f28', edge: '#ffd76a', accent: '#ffe27a' },
    { a: '#052a33', b: '#15b3a2', glow: '#aef7e2', sun: '#f6ffd2', tower: '#0b4046', tower2: '#05252b', edge: '#b9ffe9', accent: '#8ff5dd' },
    { a: '#050818', b: '#2f2c86', glow: '#8fb2ff', sun: '#e8eeff', tower: '#12143c', tower2: '#080a22', edge: '#9fb4ff', accent: '#b9c8ff' },
  ];

  /* ---------- Persistent settings ---------- */
  let best = 0;
  let muted = false;
  try {
    best = Number(localStorage.getItem('skybridge-best-v1')) || 0;
    muted = localStorage.getItem('skybridge-mute-v1') === '1';
  } catch {
    /* storage may be blocked */
  }

  /* ---------- Mutable state ---------- */
  let cw = 0;
  let ch = 0;
  let dpr = 1;
  let scale = 1;
  let offX = 0;
  let offY = 0;

  let state = 'menu'; // menu | ready | growing | walking | falling | celebrate | over
  let cur = { x: 0, w: 96 };
  let next = { x: 200, w: 84, gap: 104 };
  let camX = -70;
  let bridgeLen = 0;
  let score = 0;
  let newBest = false;
  let celebrate = 0;
  let shake = 0;
  let time = 0;
  let hero = { x: 76, y: TOP, vy: 0, rot: 0, phase: 0, squash: 0, target: 0, ok: false, perfect: false };
  let particles = [];
  let floaters = [];

  const stars = [];
  for (let i = 0; i < 48; i++) {
    stars.push({
      x: Math.random() * W,
      y: Math.random() * (TOP - 40),
      r: 0.4 + Math.random() * 1.5,
      ph: Math.random() * 6.28,
      sp: 0.6 + Math.random() * 1.4,
    });
  }

  /* ---------- Helpers ---------- */
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const rgba = (hex, alpha) => {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  };

  const rr = (x, y, w, h, r) => {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rad);
  };

  const theme = () => THEMES[Math.floor(score / 4) % THEMES.length];

  function applyTheme() {
    const t = theme();
    app.style.setProperty('--a', t.a);
    app.style.setProperty('--b', t.b);
  }

  const saveBest = () => {
    try {
      localStorage.setItem('skybridge-best-v1', String(best));
    } catch {
      /* ignore */
    }
  };
  const saveMute = () => {
    try {
      localStorage.setItem('skybridge-mute-v1', muted ? '1' : '0');
    } catch {
      /* ignore */
    }
  };

  /* ---------- Sound ---------- */
  let ac = null;

  function ensureAudio() {
    try {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ac = new AC();
      }
      if (ac && ac.state === 'suspended') ac.resume();
    } catch {
      ac = null;
    }
  }

  function tone(freq, dur = 0.12, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
    if (muted || !ac) return;
    try {
      const t0 = ac.currentTime + delay;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.04);
    } catch {
      /* ignore audio errors */
    }
  }

  const sfx = {
    grow: () => tone(170, 0.5, 'triangle', 0.06, 430),
    release: () => tone(520, 0.09, 'sine', 0.09, 760),
    step: () => tone(300, 0.03, 'square', 0.025),
    good: () => {
      tone(660, 0.1, 'sine', 0.1);
      tone(880, 0.12, 'sine', 0.09, null, 0.07);
      tone(1100, 0.18, 'sine', 0.09, null, 0.14);
    },
    perfect: () => {
      tone(880, 0.1, 'sine', 0.1);
      tone(1175, 0.12, 'sine', 0.09, null, 0.06);
      tone(1568, 0.14, 'sine', 0.09, null, 0.12);
      tone(2093, 0.22, 'sine', 0.08, null, 0.18);
    },
    fail: () => tone(320, 0.45, 'triangle', 0.11, 80),
    thud: () => tone(110, 0.35, 'sine', 0.16, 55),
    ui: () => tone(620, 0.07, 'sine', 0.07, 820),
  };

  /* ---------- HUD ---------- */
  function updateHud() {
    $('scoreEl').textContent = String(score);
    $('bestEl').textContent = String(best);
    $('menuBest').textContent = String(best);
  }

  function refreshMuteIcon() {
    $('volOn').style.display = muted ? 'none' : '';
    $('volOff').style.display = muted ? '' : 'none';
  }

  let hintTimer = 0;
  function showHint(show, text) {
    const el = $('hint');
    if (text) el.textContent = text;
    el.classList.toggle('hidden', !show);
    hintTimer = show ? 3.2 : 0;
  }

  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  /* ---------- Round setup ---------- */
  function makeNext() {
    const gap = rand(Math.min(88, 58 + score * 1.5), Math.min(228, 150 + score * 5));
    const wMax = Math.max(72, 104 - score * 1.2);
    const wMin = Math.max(46, 92 - score * 2);
    const w = rand(wMin, Math.max(wMin + 8, wMax));
    return { x: cur.x + cur.w + gap, w, gap };
  }

  function newGame() {
    score = 0;
    newBest = false;
    applyTheme();
    cur = { x: 0, w: 96 };
    next = makeNext();
    camX = cur.x - 70;
    bridgeLen = 0;
    celebrate = 0;
    shake = 0;
    particles = [];
    floaters = [];
    hero = { x: cur.x + cur.w - 20, y: TOP, vy: 0, rot: 0, phase: 0, squash: 0, target: 0, ok: false, perfect: false };
    state = 'ready';
    updateHud();
    $('startScreen').classList.add('hidden');
    $('overScreen').classList.add('hidden');
    showHint(true, 'Hold to build the bridge');
  }

  /* ---------- Input actions ---------- */
  function startCharge() {
    if (state !== 'ready') return;
    ensureAudio();
    sfx.grow();
    state = 'growing';
    bridgeLen = 0;
    showHint(false);
  }

  function release() {
    if (state !== 'growing') return;
    const endX = cur.x + cur.w + bridgeLen;
    const ok = endX >= next.x && endX <= next.x + next.w;
    const perfect = ok && Math.abs(bridgeLen - next.gap) <= PERFECT;
    hero.ok = ok;
    hero.perfect = perfect;
    hero.target = ok ? next.x + next.w - 20 : endX + 12;
    state = 'walking';
    sfx.release();
  }

  function success() {
    const gain = hero.perfect ? 2 : 1;
    score += gain;
    if (score > best) {
      best = score;
      newBest = true;
      saveBest();
    }
    updateHud();
    applyTheme();
    const fx = next.x + next.w - 20;
    burst(fx, TOP - 24, hero.perfect ? '#ffd23f' : '#ffffff', hero.perfect ? 28 : 14);
    floaters.push({
      x: fx,
      y: TOP - 46,
      text: hero.perfect ? 'PERFECT +2' : '+1',
      color: hero.perfect ? '#ffd23f' : '#ffffff',
      life: 0.9,
      max: 0.9,
    });
    if (hero.perfect) sfx.perfect();
    else sfx.good();
    state = 'celebrate';
    celebrate = hero.perfect ? 0.4 : 0.28;
  }

  function beginFall() {
    sfx.fail();
    state = 'falling';
    hero.vy = -110;
    hero.rot = 0;
    shake = 7;
    showHint(false);
  }

  function endGame() {
    sfx.thud();
    state = 'over';
    $('finalScore').textContent = String(score);
    $('finalBest').textContent = String(best);
    $('newBest').classList.toggle('hidden', !newBest);
    $('overScreen').classList.remove('hidden');
    showHint(false);
  }

  function advance() {
    cur = { x: next.x, w: next.w };
    next = makeNext();
    bridgeLen = 0;
    hero.x = cur.x + cur.w - 20;
    hero.y = TOP;
    hero.rot = 0;
    hero.vy = 0;
    hero.squash = 0;
    hero.ok = false;
    hero.perfect = false;
    state = 'ready';
    if (score < 2) showHint(true, 'Hold to build the bridge');
  }

  /* ---------- Effects ---------- */
  function burst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(60, 300);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 90,
        life: rand(0.4, 0.9),
        max: 0.9,
        size: rand(2, 5),
        color: Math.random() < 0.35 ? theme().accent : color,
      });
    }
  }

  /* ---------- Update ---------- */
  function update(dt) {
    time += dt;
    shake = Math.max(0, shake - dt * 26);

    if (state !== 'falling' && state !== 'over') {
      const target = cur.x - 70;
      camX += (target - camX) * Math.min(1, dt * 8);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += 700 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dt;
      if (f.life <= 0) floaters.splice(i, 1);
    }

    if (hintTimer > 0) {
      hintTimer -= dt;
      if (hintTimer <= 0 && state === 'ready') showHint(false);
    }

    switch (state) {
      case 'growing': {
        bridgeLen = Math.min(MAXLEN, bridgeLen + GROW * dt);
        hero.squash = Math.min(1, hero.squash + dt * 7);
        break;
      }
      case 'walking': {
        hero.squash = Math.max(0, hero.squash - dt * 6);
        const prev = hero.x;
        hero.phase += dt * 14;
        hero.x = Math.min(hero.target, hero.x + WALK * dt);
        if (Math.floor(prev / 26) !== Math.floor(hero.x / 26)) sfx.step();
        if (hero.x >= hero.target) {
          if (hero.ok) success();
          else beginFall();
        }
        break;
      }
      case 'falling': {
        hero.vy += GRAV * dt;
        hero.y += hero.vy * dt;
        hero.rot += dt * 3.4;
        if (hero.y > TOP + 460) endGame();
        break;
      }
      case 'celebrate': {
        celebrate -= dt;
        if (celebrate <= 0) advance();
        break;
      }
      default:
        break;
    }
  }

  /* ---------- Render ---------- */
  function resize() {
    const r = app.getBoundingClientRect();
    cw = r.width;
    ch = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round(cw * dpr));
    canvas.height = Math.max(1, Math.round(ch * dpr));
    scale = Math.min(cw / W, ch / H);
    offX = (cw - W * scale) / 2;
    offY = (ch - H * scale) / 2;
  }

  function drawTower(t, th) {
    const sx = t.x - camX;
    if (sx > W + 120 || sx + t.w < -120) return;

    const bodyH = H - TOP + 90;
    const g = ctx.createLinearGradient(0, TOP, 0, TOP + bodyH);
    g.addColorStop(0, th.tower);
    g.addColorStop(1, th.tower2);
    ctx.fillStyle = g;
    rr(sx, TOP, t.w, bodyH, 14);
    ctx.fill();

    // soft light stripe and dots for a little depth
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    rr(sx + 9, TOP + 18, 6, bodyH - 30, 3);
    ctx.fill();
    for (let y = TOP + 46; y < TOP + 250; y += 54) {
      ctx.beginPath();
      ctx.arc(sx + t.w * 0.58, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // bright cap
    ctx.save();
    ctx.shadowColor = th.edge;
    ctx.shadowBlur = 16;
    ctx.fillStyle = th.edge;
    rr(sx - 2, TOP - 8, t.w + 4, 12, 6);
    ctx.fill();
    ctx.restore();
  }

  function drawHero() {
    const hx = hero.x - camX;
    const hy = hero.y;
    const th = theme();

    ctx.save();
    ctx.translate(hx, hy);
    if (state === 'falling') ctx.rotate(hero.rot);
    const sq = hero.squash || 0;
    ctx.scale(1 + sq * 0.14, 1 - sq * 0.18);

    // feet
    const step = state === 'walking' ? Math.sin(hero.phase) * 3.2 : 0;
    ctx.fillStyle = '#2a1a5e';
    ctx.beginPath();
    ctx.ellipse(-7, -2 + step * 0.6, 5.5, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(7, -2 - step * 0.6, 5.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // scarf tail
    ctx.fillStyle = th.accent;
    ctx.beginPath();
    ctx.moveTo(-13, -17);
    ctx.lineTo(-27, -13 + Math.sin(time * 9) * 4);
    ctx.lineTo(-14, -10);
    ctx.closePath();
    ctx.fill();

    // body
    const bg = ctx.createLinearGradient(0, -40, 0, -4);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(1, '#ffe0d2');
    ctx.fillStyle = bg;
    rr(-15, -38, 30, 34, 12);
    ctx.fill();

    // scarf band
    ctx.fillStyle = th.accent;
    rr(-15.5, -18, 31, 6, 3);
    ctx.fill();

    // eyes (looking right)
    ctx.fillStyle = '#2a1a5e';
    ctx.beginPath();
    ctx.arc(2, -27, 3, 0, Math.PI * 2);
    ctx.arc(10, -27, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(3, -28, 1.1, 0, Math.PI * 2);
    ctx.arc(11, -28, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // cheek
    ctx.fillStyle = 'rgba(255,120,150,0.4)';
    ctx.beginPath();
    ctx.arc(6, -21, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function draw() {
    const th = theme();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const shx = shake > 0 ? (Math.random() * 2 - 1) * shake : 0;
    const shy = shake > 0 ? (Math.random() * 2 - 1) * shake : 0;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (offX + shx * scale), dpr * (offY + shy * scale));

    // sun glow
    const sunX = W * 0.74;
    const sunY = TOP - 250;
    const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
    sg.addColorStop(0, rgba(th.glow, 0.6));
    sg.addColorStop(1, rgba(th.glow, 0));
    ctx.fillStyle = sg;
    ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
    ctx.fillStyle = rgba(th.sun, 0.95);
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fill();

    // stars
    ctx.fillStyle = '#ffffff';
    for (const s of stars) {
      const a = clamp(0.3 + 0.5 * Math.sin(time * s.sp + s.ph), 0, 1);
      if (a <= 0.02) continue;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // far hills with light parallax
    ctx.save();
    ctx.translate(-camX * 0.22, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    const startK = Math.floor((camX * 0.22 - 240) / 330);
    for (let k = 0; k < 5; k++) {
      const cx = (startK + k) * 330 + 80;
      ctx.beginPath();
      ctx.ellipse(cx, TOP + 86, 200, 104, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // towers
    drawTower(cur, th);
    drawTower(next, th);

    // bridge
    const bx = cur.x + cur.w - camX;
    const by = TOP - 9;
    if (state === 'ready') {
      ctx.fillStyle = rgba(th.edge, 0.55);
      rr(bx + 2, by + 1, 8, 7, 3.5);
      ctx.fill();
    }
    if (bridgeLen > 0.5) {
      ctx.save();
      ctx.shadowColor = th.edge;
      ctx.shadowBlur = 14;
      const bg = ctx.createLinearGradient(bx, 0, bx + bridgeLen, 0);
      bg.addColorStop(0, th.edge);
      bg.addColorStop(1, th.accent);
      ctx.fillStyle = bg;
      rr(bx, by, bridgeLen, 9, 4.5);
      ctx.fill();
      ctx.restore();

      if (state === 'growing') {
        const pulse = 5 + Math.sin(time * 22) * 1.5;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx + bridgeLen, by + 4.5, pulse, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // particles
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x - camX, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // hero
    if (state !== 'menu') drawHero();

    // floating score text
    for (const f of floaters) {
      const a = clamp(f.life / f.max, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = '900 22px ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x - camX, f.y - (1 - a) * 44);
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- Main loop ---------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, Math.max(0, (now - last) / 1000));
    last = now;
    if (state === 'menu') time += dt;
    else update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  /* ---------- Events ---------- */
  window.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    if (state === 'ready') {
      e.preventDefault();
      startCharge();
    }
  }, { passive: false });

  const endPointer = () => {
    if (state === 'growing') release();
  };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  window.addEventListener('blur', endPointer);

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' && e.code !== 'ArrowUp') return;
    if (e.target && e.target.closest && e.target.closest('button')) return;
    e.preventDefault();
    if (e.repeat) return;
    if (state === 'ready') startCharge();
  });
  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' && e.code !== 'ArrowUp') return;
    endPointer();
  });

  document.addEventListener('contextmenu', (e) => e.preventDefault());

  $('playBtn').addEventListener('click', () => {
    ensureAudio();
    sfx.ui();
    newGame();
  });
  $('againBtn').addEventListener('click', () => {
    ensureAudio();
    sfx.ui();
    newGame();
  });
  $('muteBtn').addEventListener('click', () => {
    muted = !muted;
    saveMute();
    refreshMuteIcon();
    if (!muted) {
      ensureAudio();
      sfx.ui();
    }
  });

  $('shareBtn').addEventListener('click', async () => {
    const text = `I scored ${score} in Skybridge! Hold, build, cross. Can you beat me?`;
    const shareData = { title: 'Skybridge', text };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
      await navigator.clipboard.writeText(text);
      toast('Score copied');
    } catch {
      toast('Could not share');
    }
  });

  /* ---------- Boot ---------- */
  function boot() {
    resize();
    refreshMuteIcon();
    updateHud();
    applyTheme();
    cur = { x: 0, w: 96 };
    next = makeNext();
    camX = cur.x - 70;
    hero.x = cur.x + cur.w - 20;
    requestAnimationFrame(frame);
  }

  if (window.ResizeObserver) {
    new ResizeObserver(resize).observe(app);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));
  boot();
})();
