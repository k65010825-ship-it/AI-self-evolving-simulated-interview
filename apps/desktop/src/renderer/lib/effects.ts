export function mountAbyssEffects(canvas: HTMLCanvasElement, isHomeActive: () => boolean): () => void {
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!ctx) return () => undefined;

  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const symbols = ['def', 'async', 'await', 'import', 'if', 'for', 'return', 'None', 'True', 'print', 'lambda'];
  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  let w = 0;
  let h = 0;
  let scale = 1;
  let raf = 0;
  let timeoutId: number | undefined;
  let last = 0;
  let elapsed = 0;
  let disposed = false;
  let background: HTMLCanvasElement | null = null;
  let stars: { x: number; y: number; size: number; phase: number }[] = [];
  let flow: { x: number; y: number; speed: number; drift: number; phase: number; symbol: string; pink: boolean }[] = [];
  let resizeTimer: number | undefined;

  const shouldAnimate = () => !disposed && !document.hidden && !media.matches;

  const stop = () => {
    if (raf) window.cancelAnimationFrame(raf);
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    raf = 0;
    timeoutId = undefined;
    last = 0;
  };

  const makeBackground = (): HTMLCanvasElement => {
    const bg = document.createElement('canvas');
    bg.width = canvas.width;
    bg.height = canvas.height;
    const pen = bg.getContext('2d', { alpha: false });
    if (!pen) return bg;
    pen.scale(scale, scale);
    const grad = pen.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#050e20');
    grad.addColorStop(0.46, '#0c3764');
    grad.addColorStop(1, '#071632');
    pen.fillStyle = grad;
    pen.fillRect(0, 0, w, h);
    const halo = pen.createRadialGradient(w * 0.74, h * 0.36, 2, w * 0.74, h * 0.36, w * 0.53);
    halo.addColorStop(0, 'rgba(38,138,175,.25)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    pen.fillStyle = halo;
    pen.fillRect(0, 0, w, h);
    return bg;
  };

  const draw = () => {
    if (!w || !h || !background) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(background, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    for (const p of stars) {
      const flick = 0.45 + 0.25 * Math.sin(elapsed * 0.0016 + p.phase);
      ctx.fillStyle = `rgba(202,246,250,${flick.toFixed(2)})`;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    const t = elapsed * 0.018;
    ctx.font = 'bold 11px Consolas,monospace';
    for (const p of flow) {
      const x = ((p.x + t * p.speed + w * 2) % (w + 80)) - 40;
      const y = p.y + Math.sin(t * 0.018 + p.phase) * p.drift;
      ctx.strokeStyle = p.pink ? 'rgba(239,111,154,.21)' : 'rgba(96,250,219,.19)';
      ctx.beginPath();
      ctx.moveTo(x - 24, y);
      ctx.lineTo(x - 4, y);
      ctx.stroke();
      ctx.fillStyle = p.pink
        ? 'rgba(255,149,181,.72)'
        : p.symbol === 'def' || p.symbol === 'async'
          ? 'rgba(236,134,253,.79)'
          : p.symbol === 'return' || p.symbol === 'import'
            ? 'rgba(119,223,255,.8)'
            : 'rgba(158,255,232,.78)';
      ctx.fillText(p.symbol, x, y + 3);
    }
    ctx.beginPath();
    for (let x = 0; x <= w; x += 28) {
      const y = h * 0.68 + Math.sin(x * 0.006 + t * 0.008) * 17;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(99,233,232,.065)';
    ctx.stroke();
  };

  const frame = (now: number) => {
    raf = 0;
    if (!shouldAnimate()) return;
    const interval = isHomeActive() ? 1000 / 24 : 1000 / 10;
    if (now - last >= interval) {
      const dt = last ? Math.min(80, now - last) : interval;
      elapsed += dt;
      last = now;
      draw();
    }
    timeoutId = window.setTimeout(() => {
      timeoutId = undefined;
      if (shouldAnimate()) raf = window.requestAnimationFrame(frame);
    }, isHomeActive() ? 24 : 80);
  };

  const start = () => {
    stop();
    if (!shouldAnimate()) {
      draw();
      return;
    }
    raf = window.requestAnimationFrame(frame);
  };

  const resize = () => {
    w = Math.max(1, Math.floor(window.innerWidth));
    h = Math.max(1, Math.floor(window.innerHeight));
    scale = w * h > 1600 * 900 ? 0.75 : 0.9;
    canvas.width = Math.max(1, Math.floor(w * scale));
    canvas.height = Math.max(1, Math.floor(h * scale));
    stars = Array.from({ length: Math.min(65, Math.round((w * h) / 24000)) }, () => ({
      x: rand(0, w),
      y: rand(0, h),
      size: rand(0.5, 1.3),
      phase: rand(0, 6),
    }));
    flow = Array.from({ length: Math.min(18, Math.round((w * h) / 75000)) }, (_, i) => ({
      x: rand(-w, w),
      y: rand(0.08 * h, 0.94 * h),
      speed: rand(0.25, 0.72),
      drift: rand(3, 11),
      phase: rand(0, 6),
      symbol: symbols[i % symbols.length] ?? 'def',
      pink: i % 13 === 0,
    }));
    background = makeBackground();
    start();
  };

  const onVisibility = () => {
    if (document.hidden) stop();
    else start();
  };

  const onResize = () => {
    if (resizeTimer !== undefined) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 160);
  };

  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  media.addEventListener('change', onVisibility);
  resize();

  return () => {
    disposed = true;
    stop();
    if (resizeTimer !== undefined) window.clearTimeout(resizeTimer);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
    media.removeEventListener('change', onVisibility);
  };
}
