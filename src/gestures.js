// Gesture logic with no browser dependencies, so it can be tested in Node.
// Points are in display coordinates: x and y from 0 to 1, already mirrored
// so that moving your hand to your right moves it right on screen.

// MediaPipe hand landmark indices.
export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_MCP = 5;
export const INDEX_PIP = 6;
export const INDEX_TIP = 8;
const PALM = [0, 5, 9, 13, 17];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function palmCenter(lm) {
  let x = 0;
  let y = 0;
  for (const i of PALM) {
    x += lm[i].x;
    y += lm[i].y;
  }
  return { x: x / PALM.length, y: y / PALM.length };
}

/** Index finger straight: its tip is clearly farther from the wrist than its middle joint. */
export function indexExtended(lm) {
  return dist(lm[WRIST], lm[INDEX_TIP]) > dist(lm[WRIST], lm[INDEX_PIP]) * 1.15;
}

/** Thumb held away from the side of the hand. */
export function thumbOut(lm) {
  return dist(lm[THUMB_TIP], lm[INDEX_MCP]) > dist(lm[WRIST], lm[INDEX_MCP]) * 0.5;
}

export function framePose(lm) {
  return indexExtended(lm) && thumbOut(lm);
}

/**
 * Detects a fast sideways swipe for each tracked hand.
 * update() returns 'left' or 'right' when a swipe completes, otherwise null.
 */
export class SwipeDetector {
  constructor({ minDist = 0.15, minSpeed = 1.1, windowMs = 260, cooldownMs = 450 } = {}) {
    Object.assign(this, { minDist, minSpeed, windowMs, cooldownMs });
    this.tracks = new Map();
  }

  update(key, p, t) {
    let tr = this.tracks.get(key);
    if (!tr) {
      tr = { hist: [], last: -Infinity };
      this.tracks.set(key, tr);
    }
    tr.hist.push({ x: p.x, y: p.y, t });
    while (tr.hist.length && t - tr.hist[0].t > this.windowMs) tr.hist.shift();
    if (t - tr.last < this.cooldownMs || tr.hist.length < 3) return null;

    const first = tr.hist[0];
    const dx = p.x - first.x;
    const dy = p.y - first.y;
    const dt = (t - first.t) / 1000;
    if (dt <= 0) return null;

    if (Math.abs(dx) > this.minDist && Math.abs(dx) > Math.abs(dy) * 1.4 && Math.abs(dx) / dt > this.minSpeed) {
      tr.last = t;
      tr.hist.length = 0;
      return dx > 0 ? 'right' : 'left';
    }
    return null;
  }

  /** Forget hands that are no longer visible. */
  keep(keys) {
    for (const k of this.tracks.keys()) if (!keys.includes(k)) this.tracks.delete(k);
  }

  clear() {
    for (const tr of this.tracks.values()) tr.hist.length = 0;
  }
}

function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

export function quadArea(q) {
  let s = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/**
 * Builds the window corners from two hands: each hand gives its thumb tip and index tip.
 * Returns four points in drawing order, or null if the hands are not in the frame pose.
 */
export function frameQuad(handA, handB, minArea = 0.02) {
  if (!framePose(handA) || !framePose(handB)) return null;
  const [l, r] = palmCenter(handA).x <= palmCenter(handB).x ? [handA, handB] : [handB, handA];
  const li = l[INDEX_TIP];
  const lt = l[THUMB_TIP];
  const ri = r[INDEX_TIP];
  const rt = r[THUMB_TIP];
  let quad = [li, ri, rt, lt];
  if (segmentsCross(li, ri, rt, lt) || segmentsCross(ri, rt, lt, li)) quad = [li, rt, ri, lt];
  quad = quad.map((p) => ({ x: p.x, y: p.y }));
  return quadArea(quad) >= minArea ? quad : null;
}

/**
 * Smooths the window corners and adds hysteresis so the window does not flicker
 * when tracking drops out for a frame or two.
 */
export class FrameTracker {
  constructor({ onFrames = 3, offFrames = 8, smoothing = 0.45 } = {}) {
    Object.assign(this, { onFrames, offFrames, smoothing });
    this.corners = null;
    this.active = false;
    this.hits = 0;
    this.misses = 0;
  }

  update(quad) {
    if (quad) {
      this.hits++;
      this.misses = 0;
      if (!this.corners) {
        this.corners = quad;
      } else {
        const k = this.smoothing;
        this.corners = this.corners.map((c, i) => ({
          x: c.x + (quad[i].x - c.x) * k,
          y: c.y + (quad[i].y - c.y) * k,
        }));
      }
      if (this.hits >= this.onFrames) this.active = true;
    } else {
      this.misses++;
      this.hits = 0;
      if (this.misses >= this.offFrames) {
        this.active = false;
        this.corners = null;
      }
    }
    return this.active;
  }
}
