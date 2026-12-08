import { HAND_BONES, FINGERTIPS } from './gestures.js';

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

export const WINDOW_STYLES = {
  mono: {
    filter: 'grayscale(1) contrast(1.3) brightness(1.05)',
    tint: ['rgba(255, 111, 97, 0.22)', 'rgba(184, 255, 92, 0.16)'],
    edge: '#b8ff5c',
  },
  heat: {
    filter: 'saturate(2.4) hue-rotate(190deg) contrast(1.25)',
    tint: null,
    edge: '#ff6f61',
  },
  frost: {
    filter: 'blur(12px) brightness(1.2) saturate(1.4)',
    tint: ['rgba(255, 255, 255, 0.2)', 'rgba(160, 220, 255, 0.12)'],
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
  const style = WINDOW_STYLES[styleName] ?? WINDOW_STYLES.mono;
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);

  ctx.save();
  quadPath(ctx, quad);
  ctx.clip();
  drawVideo(ctx, video, view, style.filter);

  if (style.tint) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, style.tint[0]);
    g.addColorStop(1, style.tint[1]);
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  // A soft light band that slides across the glass.
  const w = x1 - x0 || 1;
  const pos = (t * 0.25) % 1.6 - 0.3;
  const sheen = ctx.createLinearGradient(x0, y0, x1, y1);
  sheen.addColorStop(Math.max(0, Math.min(1, pos - 0.12)), 'rgba(255,255,255,0)');
  sheen.addColorStop(Math.max(0, Math.min(1, pos)), 'rgba(255,255,255,0.22)');
  sheen.addColorStop(Math.max(0, Math.min(1, pos + 0.12)), 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x0, y0, w, y1 - y0);
  ctx.restore();

  ctx.save();
  quadPath(ctx, quad);
  ctx.strokeStyle = style.edge;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.shadowColor = style.edge;
  ctx.shadowBlur = 18;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = style.edge;
  for (const p of quad) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Glowing skeleton for one tracked hand, with a small label at the wrist. */
export function drawHand(ctx, pts, label, color) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 9;
  bones(ctx, pts);
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  bones(ctx, pts);

  ctx.globalAlpha = 1;
  for (let i = 0; i < pts.length; i++) {
    const tip = FINGERTIPS.includes(i);
    ctx.fillStyle = tip ? color : '#ffffff';
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, tip ? 5 : 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = '700 10px ui-monospace, Menlo, monospace';
  const w = ctx.measureText(label).width + 12;
  const x = pts[0].x - w / 2;
  const y = pts[0].y + 14;
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, 16, 8);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.textAlign = 'center';
  ctx.fillText(label, pts[0].x, y + 11.5);
  ctx.restore();
}

function bones(ctx, pts) {
  ctx.beginPath();
  for (const [a, b] of HAND_BONES) {
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
  }
  ctx.stroke();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fading light trail behind a fingertip. trail: [{x, y}] oldest first, in pixels. */
export function drawTrail(ctx, trail, color) {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (let i = 1; i < trail.length; i++) {
    const k = i / trail.length;
    ctx.globalAlpha = k * 0.75;
    ctx.lineWidth = 1 + k * 7;
    ctx.beginPath();
    ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
    ctx.lineTo(trail[i].x, trail[i].y);
    ctx.stroke();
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

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillText(pop.text, 4, 6);
  ctx.strokeStyle = '#121410';
  ctx.lineWidth = size * 0.16;
  ctx.strokeText(pop.text, 0, 0);
  ctx.fillStyle = pop.color;
  ctx.fillText(pop.text, 0, 0);
  ctx.restore();
  return true;
}
