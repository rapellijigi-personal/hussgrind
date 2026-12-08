// One Euro filter (Casiez et al., CHI 2012): removes jitter when a hand is still,
// but follows quickly when it moves fast, so smoothing never feels laggy.

const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

export class OneEuro {
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.x = null;
    this.dx = 0;
    this.t = null;
  }

  /** v: the new value; t: time in seconds. */
  filter(v, t) {
    if (this.t === null) {
      this.t = t;
      this.x = v;
      return v;
    }
    const dt = Math.max(1e-3, t - this.t);
    this.t = t;
    const d = (v - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (d - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
}

/** Smooths a list of 3D points, one filter per coordinate. */
export class PointSmoother {
  constructor(count, { minCutoff = 1.2, beta = 6, dCutoff = 1 } = {}) {
    this.filters = Array.from({ length: count * 3 }, () => new OneEuro(minCutoff, beta, dCutoff));
  }

  apply(pts, t) {
    const f = this.filters;
    return pts.map((p, i) => ({
      x: f[i * 3].filter(p.x, t),
      y: f[i * 3 + 1].filter(p.y, t),
      z: f[i * 3 + 2].filter(p.z ?? 0, t),
    }));
  }
}
