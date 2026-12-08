// Canvas drawing: the mirrored camera feed, the glass window, hand markers and word pops.
// All sizes are in CSS pixels; the caller scales the context for the device pixel ratio.

/** Cover-fit the video into the canvas, like CSS object-fit: cover. */
export function layout(cw, ch, vw, vh) {
  const scale = Math.max(cw / vw, ch / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  return { cw, ch, dw, dh, ox: (cw - dw) / 2, oy: (ch - dh) / 2, aspect: vw / vh };
}

/** Frame units (x 0..aspect, y 0..1) to canvas pixels. */
export const toPx = (view, p) => ({ x: view.ox + (p.x / view.aspect) * view.dw, y: view.oy + p.y * view.dh });

export function drawVideo(ctx, video, view, filter = 'none') {
  ctx.save();
  ctx.translate(view.cw, 0);
  ctx.scale(-1, 1);
  ctx.filter = filter;
  ctx.drawImage(video, view.ox, view.oy, view.dw, view.dh);
  ctx.restore();
}

// Pastel glass: lavender into dusty pink, with a mint edge.
export const WINDOW_STYLES = {
  lilac: {
    filter: 'saturate(0.55) brightness(1.06) contrast(0.95)',
    tint: ['rgba(146, 138, 236, 0.52)', 'rgba(236, 148, 200, 0.46)'],
    edge: '#9ff5dc',
  },
  mono: {
    filter: 'grayscale(1) brightness(1.06) contrast(1.08)',
    tint: ['rgba(185, 178, 240, 0.26)', 'rgba(240, 188, 214, 0.22)'],
    edge: '#c9c3ff',
  },
  frost: {
    filter: 'blur(10px) brightness(1.15) saturate(0.7)',
    tint: ['rgba(255, 255, 255, 0.22)', 'rgba(200, 190, 255, 0.22)'],
    edge: '#ffffff',
  },
};

function quadPath(ctx, q) {
  ctx.beginPath();
  ctx.moveTo(q[0].x, q[0].y);
  for (let i = 1; i < q.length; i++) ctx.lineTo(q[i].x, q[i].y);
  ctx.closePath();
}

export function drawWindow(ctx, video, view, quad, styleName, t) {
  const style = WINDOW_STYLES[styleName] ?? WINDOW_STYLES.lilac;
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const w = x1 - x0 || 1;
  const h = y1 - y0 || 1;

  ctx.save();
  quadPath(ctx, quad);
  ctx.clip();
  drawVideo(ctx, video, view, style.filter);

  const tint = ctx.createLinearGradient(x0, y0, x1, y1);
  tint.addColorStop(0, style.tint[0]);
  tint.addColorStop(1, style.tint[1]);
  ctx.fillStyle = tint;
  ctx.fillRect(x0, y0, w, h);

  // A soft light band that drifts across the glass.
  const pos = ((t * 0.2) % 1.6) - 0.3;
  const stop = (v) => Math.max(0, Math.min(1, v));
  const sheen = ctx.createLinearGradient(x0, y0, x1, y1);
  sheen.addColorStop(stop(pos - 0.15), 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(stop(pos), 'rgba(255, 255, 255, 0.16)');
  sheen.addColorStop(stop(pos + 0.15), 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x0, y0, w, h);

  // Bevel: a pale inner rim, clipped so only the inside half of the stroke shows.
  quadPath(ctx, quad);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 14;
  ctx.lineJoin = 'round';
  ctx.stroke();
  quadPath(ctx, quad);
  ctx.strokeStyle = 'rgba(120, 110, 190, 0.25)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.lineJoin = 'round';
  quadPath(ctx, quad);
  ctx.strokeStyle = style.edge;
  ctx.shadowColor = style.edge;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.shadowBlur = 0;
  quadPath(ctx, quad);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = style.edge;
  for (const p of quad) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const BURST_LIFE = 0.45;

/** Speed streaks and sparks thrown out when a swipe fires. Returns false when done. */
export function drawBurst(ctx, burst, now) {
  const age = (now - burst.born) / 1000;
  if (age > BURST_LIFE) return false;
  const k = age / BURST_LIFE;
  ctx.save();
  ctx.globalAlpha = 1 - k;
  ctx.strokeStyle = burst.color;
  ctx.fillStyle = burst.color;
  ctx.lineCap = 'round';
  ctx.lineWidth = 4 * (1 - k) + 1;
  for (const s of burst.streaks) {
    const head = s.speed * (0.25 + k);
    const tail = head - s.length * (1 - k);
    ctx.beginPath();
    ctx.moveTo(burst.x - burst.dir * tail, burst.y + s.dy);
    ctx.lineTo(burst.x - burst.dir * head, burst.y + s.dy);
    ctx.stroke();
  }
  for (const p of burst.sparks) {
    ctx.beginPath();
    ctx.arc(burst.x + p.vx * age, burst.y + p.vy * age + 300 * age * age, p.r * (1 - k), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return true;
}

export function makeBurst(x, y, dir, color, now) {
  const streaks = Array.from({ length: 7 }, () => ({
    dy: (Math.random() - 0.5) * 120,
    speed: 140 + Math.random() * 160,
    length: 60 + Math.random() * 90,
  }));
  const sparks = Array.from({ length: 14 }, () => {
    const a = (Math.random() - 0.5) * 1.6 + (dir > 0 ? 0 : Math.PI);
    const v = 220 + Math.random() * 380;
    return { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, r: 2 + Math.random() * 3 };
  });
  return { x, y, dir, color, born: now, streaks, sparks };
}

const POP_LIFE = 1.15;
const easeOutBack = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

/** Draws one word pop. Returns false once it has finished. */
export function drawPop(ctx, pop, now, ch) {
  const age = (now - pop.born) / 1000;
  if (age > POP_LIFE) return false;

  const grow = Math.min(1, age / 0.2);
  const scale = easeOutBack(grow);
  const alpha = age < 0.8 ? 1 : 1 - (age - 0.8) / (POP_LIFE - 0.8);
  const size = Math.max(36, ch * 0.1);

  ctx.save();
  ctx.translate(pop.x + pop.dir * 60 * age, pop.y - 40 * age);
  ctx.rotate(-pop.dir * 0.12);
  ctx.scale(scale, scale);
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.font = `900 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  ctx.fillStyle = 'rgba(42, 35, 64, 0.35)';
  ctx.fillText(pop.text, 4, 6);
  ctx.strokeStyle = '#2a2340';
  ctx.lineWidth = size * 0.16;
  ctx.strokeText(pop.text, 0, 0);
  ctx.fillStyle = pop.color;
  ctx.fillText(pop.text, 0, 0);
  ctx.restore();
  return true;
}
