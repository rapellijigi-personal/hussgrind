// Gesture logic with no browser dependencies, so it can be tested in Node.
//
// Points use "frame units": y runs 0..1 from top to bottom of the camera image and
// x runs 0..aspect (e.g. 0..1.78 for 16:9), so distances are the same in every
// direction. x is already mirrored, so moving your hand right moves it right on screen.

// MediaPipe hand landmark indices.
export const WRIST = 0;
export const THUMB_MCP = 2;
export const THUMB_TIP = 4;
export const INDEX_MCP = 5;
export const INDEX_PIP = 6;
export const INDEX_DIP = 7;
export const INDEX_TIP = 8;
export const MIDDLE_MCP = 9;
const PALM = [0, 5, 9, 13, 17];

export const HAND_BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];
export const FINGERTIPS = [4, 8, 12, 16, 20];

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.hypot(a.x, a.y, a.z);
export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Angle between two vectors in degrees. */
function angleBetween(u, v) {
  const d = len(u) * len(v);
  if (!d) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, dot(u, v) / d))) * 180) / Math.PI;
}

export function palmCenter(lm) {
  let x = 0;
  let y = 0;
  for (const i of PALM) {
    x += lm[i].x;
    y += lm[i].y;
  }
  return { x: x / PALM.length, y: y / PALM.length };
}

/** Wrist to middle-finger knuckle: a stable measure of how big the hand looks. */
export function handSize(lm) {
  return dist2(lm[WRIST], lm[MIDDLE_MCP]);
}

/** Index finger straight: its joints line up and the tip points away from the wrist. */
export function indexExtended(lm) {
  const bend1 = angleBetween(sub(lm[INDEX_PIP], lm[INDEX_MCP]), sub(lm[INDEX_DIP], lm[INDEX_PIP]));
  const bend2 = angleBetween(sub(lm[INDEX_DIP], lm[INDEX_PIP]), sub(lm[INDEX_TIP], lm[INDEX_DIP]));
  const reach = dist2(lm[WRIST], lm[INDEX_TIP]) > dist2(lm[WRIST], lm[INDEX_PIP]) * 1.1;
  return bend1 < 40 && bend2 < 45 && reach;
}

/** Thumb spread away from the index finger, making an L shape. */
export function thumbOut(lm) {
  const spread = angleBetween(sub(lm[THUMB_TIP], lm[THUMB_MCP]), sub(lm[INDEX_TIP], lm[INDEX_MCP]));
  const away = dist2(lm[THUMB_TIP], lm[INDEX_MCP]) > handSize(lm) * 0.55;
  return spread > 25 && away;
}

/** How many of the middle, ring and little fingers are folded toward the palm. */
export function foldedFingers(lm) {
  let n = 0;
  for (const [pip, tip] of [[10, 12], [14, 16], [18, 20]]) {
    if (dist2(lm[WRIST], lm[tip]) < dist2(lm[WRIST], lm[pip])) n++;
  }
  return n;
}

/** The "L" shape: index up, thumb out, the other fingers mostly folded (not an open palm). */
export function framePose(lm) {
  return indexExtended(lm) && thumbOut(lm) && foldedFingers(lm) >= 2;
}

/**
 * Detects fast sideways swipes for each tracked hand.
 *
 * The fastest part of a swipe often blurs so much that the hand tracker loses the
 * hand for a few frames, and it reappears further along. So instead of needing a
 * smooth run of samples, we compare the newest position against every recent one,
 * gaps included: a swipe is a quick, mostly sideways jump that never doubles back.
 * Thresholds scale with the hand's size on screen, so distance from the camera
 * doesn't matter. update() returns 'left' or 'right' the moment a swipe qualifies.
 */
export class SwipeDetector {
  constructor({
    windowMs = 400,
    cooldownMs = 180, // before a swipe back the other way (quick chops)
    sameDirCooldownMs = 500, // before another swipe the same way, so one long sweep pops once
    minTravel = 0.85, // hand sizes
    minAbsTravel = 0.07, // frame units
    minSpeed = 5, // hand sizes per second
    straightness = 0.8, // sideways travel must be at least this share of vertical travel
    backtrack = 0.35, // hand sizes it may wobble backwards along the way
  } = {}) {
    Object.assign(this, { windowMs, cooldownMs, sameDirCooldownMs, minTravel, minAbsTravel, minSpeed, straightness, backtrack });
    this.tracks = new Map();
  }

  update(key, p, size, t) {
    let tr = this.tracks.get(key);
    if (!tr) {
      tr = { hist: [], last: -Infinity, lastDir: 0 };
      this.tracks.set(key, tr);
    }
    const h = tr.hist;
    h.push({ x: p.x, y: p.y, t });
    while (h.length && t - h[0].t > this.windowMs) h.shift();
    if (t - tr.last < this.cooldownMs || h.length < 2) return null;

    const need = Math.max(this.minAbsTravel, this.minTravel * size);
    const slack = this.backtrack * size;
    // Walk back from the newest sample; stop once the path doubles back.
    let extreme = p.x;
    let dirSeen = 0;
    for (let j = h.length - 2; j >= 0; j--) {
      const s = h[j];
      const dx = p.x - s.x;
      const dir = Math.sign(dx);
      if (dirSeen === 0 && Math.abs(dx) > slack) dirSeen = dir;
      if (dirSeen !== 0) {
        // Going back in time the hand should keep moving away from where it is now.
        if (dirSeen > 0 && s.x > extreme + slack) break;
        if (dirSeen < 0 && s.x < extreme - slack) break;
      }
      extreme = dirSeen > 0 ? Math.min(extreme, s.x) : dirSeen < 0 ? Math.max(extreme, s.x) : extreme;

      const travel = Math.abs(dx);
      const dt = (t - s.t) / 1000;
      if (
        dirSeen !== 0 &&
        dir === dirSeen &&
        travel >= need &&
        travel >= Math.abs(p.y - s.y) * this.straightness &&
        travel / dt >= this.minSpeed * size
      ) {
        if (dir === tr.lastDir && t - tr.last < this.sameDirCooldownMs) return null;
        tr.last = t;
        tr.lastDir = dir;
        h.length = 0;
        h.push({ x: p.x, y: p.y, t });
        return dir > 0 ? 'right' : 'left';
      }
    }
    return null;
  }

  /** Forget hands that are gone for good. */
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
export function frameQuad(handA, handB, minArea = 0.03, checkPose = true) {
  if (checkPose && (!framePose(handA) || !framePose(handB))) return null;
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
 * Adds hysteresis to the window so it does not flicker when the pose is lost
 * for a frame or two. Corners arrive already smoothed, so only a light blend here.
 */
export class FrameTracker {
  constructor({ onFrames = 3, offFrames = 8, smoothing = 0.7 } = {}) {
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

/**
 * Decides when the two-hand window is open and where its corners are.
 *
 * hands: [{ id, pts, framing }] where framing is the hand's steadied frame pose.
 * If one hand of an open window drops out of tracking for a moment, its last
 * corners are held so the window doesn't collapse.
 */
export class WindowTracker {
  constructor({ holdMs = 400, minArea = 0.03 } = {}) {
    this.holdMs = holdMs;
    this.minArea = minArea;
    this.frame = new FrameTracker();
    this.pair = null; // ids of the two hands making the window
    this.memory = new Map(); // id -> { pts, t }
  }

  get active() {
    return this.frame.active;
  }

  get corners() {
    return this.frame.corners;
  }

  get hits() {
    return this.frame.hits;
  }

  update(hands, t) {
    const framing = hands.filter((h) => h.framing);
    let a = null;
    let b = null;
    if (framing.length >= 2) {
      [a, b] = framing;
      this.pair = [a.id, b.id];
    } else if (this.frame.active && this.pair && framing.length === 1 && this.pair.includes(framing[0].id)) {
      a = framing[0];
      const otherId = this.pair.find((id) => id !== a.id);
      const held = this.memory.get(otherId);
      if (held && t - held.t <= this.holdMs && !hands.some((h) => h.id === otherId)) b = { id: otherId, pts: held.pts };
    }
    for (const h of framing) this.memory.set(h.id, { pts: h.pts, t });
    for (const [id, m] of this.memory) if (t - m.t > this.holdMs) this.memory.delete(id);

    const quad = a && b ? frameQuad(a.pts, b.pts, this.minArea, false) : null;
    if (!quad && !this.frame.active) this.pair = null;
    return this.frame.update(quad);
  }
}
