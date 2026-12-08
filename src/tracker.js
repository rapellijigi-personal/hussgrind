// Gives each hand a stable identity across frames and smooths its landmarks.
//
// MediaPipe returns hands in no fixed order and its left/right label can flip,
// so we match hands to the previous frame by position. When a hand blurs out of
// detection mid-swipe, its track coasts briefly, so the swipe still completes when
// the hand is found again further along.

import { PointSmoother } from './filters.js';
import { palmCenter, handSize, dist2, framePose } from './gestures.js';

export class HandTracker {
  constructor({ coastMs = 250, smoothing = {} } = {}) {
    this.coastMs = coastMs;
    this.smoothing = smoothing;
    this.tracks = [];
    this.nextId = 1;
  }

  /**
   * detections: array of landmark arrays (21 points each, frame units).
   * sides: the model's left/right label for each detection, if known.
   * t: time in milliseconds. Returns the hands visible this frame.
   */
  update(detections, t, sides = []) {
    const dets = detections.map((pts, i) => ({ pts, side: sides[i], palm: palmCenter(pts), size: handSize(pts) }));

    // Match by distance, plus a penalty when the left/right label disagrees with the
    // track's usual label. Greedy matching is exact enough for two hands.
    const pairs = [];
    dets.forEach((d, i) => {
      this.tracks.forEach((tr, j) => {
        const gap = dist2(d.palm, tr.palm);
        const reach = tr.lost ? 0.75 : 0.45;
        if (gap >= reach) return;
        const usual = tr.sideVotes ? Math.sign(tr.sideVotes) : 0;
        const label = d.side === 'Left' ? 1 : d.side === 'Right' ? -1 : 0;
        const mismatch = usual && label && usual !== label ? 0.3 : 0;
        pairs.push({ i, j, gap: gap + mismatch });
      });
    });
    pairs.sort((a, b) => a.gap - b.gap);

    const usedDet = new Set();
    const usedTrack = new Set();
    for (const { i, j } of pairs) {
      if (usedDet.has(i) || usedTrack.has(j)) continue;
      usedDet.add(i);
      usedTrack.add(j);
      this.refresh(this.tracks[j], dets[i], t);
    }

    this.tracks.forEach((tr, j) => {
      if (!usedTrack.has(j)) tr.lost = true;
    });
    dets.forEach((d, i) => {
      if (usedDet.has(i)) return;
      const tr = { id: this.nextId++, smoother: new PointSmoother(21, this.smoothing), born: t };
      this.refresh(tr, d, t);
      this.tracks.push(tr);
    });
    this.tracks = this.tracks.filter((tr) => !tr.lost || t - tr.seen <= this.coastMs);

    return this.tracks.filter((tr) => !tr.lost);
  }

  refresh(tr, det, t) {
    tr.raw = det.pts;
    const label = det.side === 'Left' ? 1 : det.side === 'Right' ? -1 : 0;
    tr.sideVotes = Math.max(-10, Math.min(10, (tr.sideVotes ?? 0) + label));
    tr.pts = tr.smoother.apply(det.pts, t / 1000);
    tr.palm = det.palm;
    // Hand size jumps around when the hand blurs or turns edge-on, so use a recent median.
    tr.sizes = [...(tr.sizes ?? []), handSize(det.pts)].slice(-15);
    tr.size = [...tr.sizes].sort((x, y) => x - y)[tr.sizes.length >> 1];
    // Steady the frame pose: a couple of agreeing frames to switch on or off.
    tr.poseLevel = Math.max(0, Math.min(1, (tr.poseLevel ?? 0) + (framePose(tr.pts) ? 0.4 : -0.25)));
    tr.framing = tr.poseLevel >= 0.5;
    tr.seen = t;
    tr.lost = false;
  }

  ids() {
    return this.tracks.map((tr) => tr.id);
  }
}
