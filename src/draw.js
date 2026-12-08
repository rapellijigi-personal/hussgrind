// Canvas drawing: the mirrored camera feed, the glass window, hand markers and word pops.
// All sizes are in CSS pixels; the caller scales the context for the device pixel ratio.

/** Cover-fit the video into the canvas, like CSS object-fit: cover. */
export function layout(cw, ch, vw, vh) {
  const scale = Math.max(cw / vw, ch / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  return { cw, ch, dw, dh, ox: (cw - dw) / 2, oy: (ch - dh) / 2 };
}

export const toPx = (view, p) => ({ x: view.ox + p.x * view.dw, y: view.oy + p.y * view.dh });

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

/** Corner brackets around a tracked hand, with a small side label. */
export function drawHand(ctx, pts, label) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const pad = 14;
  x0 -= pad;
  y0 -= pad;
  x1 += pad;
  y1 += pad;
  const arm = Math.min(18, (x1 - x0) / 3, (y1 - y0) / 3);

  ctx.save();
  ctx.strokeStyle = 'rgba(243, 245, 239, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    ctx.moveTo(cx + arm * sx, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + arm * sy);
  }
  ctx.stroke();

  ctx.font = '600 10px ui-monospace, Menlo, monospace';
  const text = `${label} hand`;
  const tw = ctx.measureText(text).width + 10;
  ctx.fillStyle = 'rgba(184, 255, 92, 0.9)';
  ctx.fillRect(x0, y0 - 18, tw, 15);
  ctx.fillStyle = '#111';
  ctx.fillText(text, x0 + 5, y0 - 7);

  ctx.fillStyle = '#b8ff5c';
  for (const i of [4, 8, 12, 16, 20]) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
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
