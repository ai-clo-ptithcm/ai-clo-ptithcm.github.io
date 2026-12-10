/* AI-CLO PTITHCM: seasonal six-arm snowflakes on public pages only. */
(() => {
  'use strict';
  const path = location.pathname.replace(/\/index\.html$/, '/');
  if (!(path === '/' || /^\/tools(?:\/|$)/.test(path)) ||
      /^\/tools\/cong-bo-diem\/(?:login|quan-ly)(?:\/|$)/.test(path)) return;
  if (document.getElementById('aiclo-snow-canvas')) return;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: 'numeric', day: 'numeric'
  }).formatToParts(new Date());
  const part = type => Number(parts.find(p => p.type === type).value);
  const month = part('month'), day = part('day');
  if (!((month === 12 && day >= 10) || (month === 1 && day === 1))) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const button = document.createElement('button');
  const style = document.createElement('link');
  style.rel = 'stylesheet'; style.href = '/css/seasonal-snow.css?v=2';
  document.head.append(style);
  const storageKey = 'ai-clo:landing-snow:' + (part('year') - (month === 1 ? 1 : 0));
  let enabled = true;
  try { enabled = localStorage.getItem(storageKey) !== 'off'; } catch (_) {}
  canvas.id = 'aiclo-snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  button.id = 'aiclo-snow-toggle';
  button.type = 'button'; button.textContent = '❄';
  button.setAttribute('aria-label', 'Hiệu ứng tuyết rơi');
  button.hidden = true;
  document.body.append(canvas, button);
  let w = 0, h = 0, flakes = [], raf = 0, last = 0, mobile = false;
  // A symmetric six-arm crystal, with one or two pairs of branches per arm.
  function crystal(detailed) {
    const p = new Path2D();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const ux = Math.cos(a), uy = Math.sin(a);
      const vx = -uy, vy = ux;
      p.moveTo(0, 0); p.lineTo(ux, uy);
      for (const at of detailed ? [0.48, 0.75] : [0.65]) {
        const reach = at < 0.6 ? 0.22 : 0.19;
        for (const side of [-1, 1]) {
          p.moveTo(at * ux, at * uy);
          p.lineTo((at + reach) * ux + side * reach * vx,
                   (at + reach) * uy + side * reach * vy);
        }
      }
    }
    return p;
  }
  const shapes = [crystal(false), crystal(true)];
  function flake(initial) {
    const depth = Math.random();
    const r = (mobile ? 4 : 5) + depth * (mobile ? 5 : 8);
    return {
      x: Math.random() * w, y: initial ? Math.random() * h : -r - 4,
      r, v: 15 + depth * 30, phase: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.35,
      alpha: 0.35 + depth * 0.35, detailed: depth > 0.33
    };
  }
  function resize() {
    w = window.innerWidth; h = window.innerHeight;
    mobile = w <= 820;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(mobile ? 24 : 55, Math.max(10, Math.round(w * h / 21000)));
    flakes = Array.from({length: count}, () => flake(true));
  }
  function active() { return enabled && !motion.matches && !document.hidden; }
  function frame(t) {
    raf = 0;
    if (!active()) { last = 0; return; }
    // 30 fps maximum, time-based movement on all refresh rates.
    if (last && t - last < 32) { raf = requestAnimationFrame(frame); return; }
    const dt = last ? Math.min((t - last) / 1000, 0.08) : 0;
    last = t;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < flakes.length; i++) {
      const p = flakes[i];
      p.phase += dt * 0.7; p.x += (Math.sin(p.phase) * 13 + 4) * dt;
      p.y += p.v * dt; p.angle += p.spin * dt;
      if (p.y > h + p.r + 4) { flakes[i] = flake(false); continue; }
      if (p.x < -p.r) p.x = w + p.r;
      if (p.x > w + p.r) p.x = -p.r;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle); ctx.scale(p.r, p.r);
      ctx.globalAlpha = p.alpha;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const shape = shapes[Number(p.detailed)];
      // Pale blue outline gives contrast on white; white core stays visible on dark backgrounds.
      ctx.lineWidth = 2.05 / p.r; ctx.strokeStyle = '#91b7d2'; ctx.stroke(shape);
      ctx.lineWidth = 0.95 / p.r; ctx.strokeStyle = '#ffffff'; ctx.stroke(shape);
      ctx.restore();
    }
    raf = requestAnimationFrame(frame);
  }
  function sync() {
    const on = enabled && !motion.matches;
    canvas.hidden = !on; button.hidden = motion.matches;
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Tắt tuyết rơi' : 'Bật tuyết rơi';
    if (!active()) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0; last = 0;
    } else if (!raf) raf = requestAnimationFrame(frame);
  }
  button.addEventListener('click', () => {
    enabled = !enabled;
    try { localStorage.setItem(storageKey, enabled ? 'on' : 'off'); } catch (_) {}
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  if (motion.addEventListener) motion.addEventListener('change', sync);
  else if (motion.addListener) motion.addListener(sync);
  window.addEventListener('resize', resize, {passive:true});
  // Sync the preference if changed in another tab.
  window.addEventListener('storage', e => {
    if (e.key === storageKey) { enabled = e.newValue !== 'off'; sync(); }
  });
  resize(); sync();
})();
