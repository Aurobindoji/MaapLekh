/**
 * MaapLekh — polyline geometry: length, distance to a point, chaining, chainage (linear referencing).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Geom = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function segLen(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

  function length(pts) {
    let s = 0;
    for (let i = 1; i < pts.length; i++) s += segLen(pts[i - 1], pts[i]);
    return s;
  }

  // Shortest distance from (px,py) to a polyline, and the chainage of the foot point.
  function distToPolyline(px, py, pts) {
    let best = Infinity, bestCh = 0, run = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const L2 = dx * dx + dy * dy;
      let t = L2 > 0 ? ((px - a.x) * dx + (py - a.y) * dy) / L2 : 0;
      t = Math.max(0, Math.min(1, t));
      const fx = a.x + t * dx, fy = a.y + t * dy;
      const d = Math.hypot(px - fx, py - fy);
      const L = Math.sqrt(L2);
      if (d < best) { best = d; bestCh = run + t * L; }
      run += L;
    }
    return { dist: best, chainage: bestCh };
  }

  // Joins polylines end to start (first point of each next one dropped when it repeats the previous end).
  function concat(parts) {
    const out = [];
    for (const p of parts) {
      for (let i = 0; i < p.length; i++) {
        const q = p[i];
        const last = out[out.length - 1];
        if (last && Math.abs(last.x - q.x) < 1e-9 && Math.abs(last.y - q.y) < 1e-9) continue;
        out.push({ x: q.x, y: q.y });
      }
    }
    return out;
  }

  function reversed(pts) { return pts.slice().reverse(); }

  // Point at chainage ch (clamped) along the polyline.
  function pointAt(pts, ch) {
    if (ch <= 0) return { x: pts[0].x, y: pts[0].y };
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const L = segLen(pts[i - 1], pts[i]);
      if (run + L >= ch) {
        const t = L > 0 ? (ch - run) / L : 0;
        return { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y) };
      }
      run += L;
    }
    const e = pts[pts.length - 1];
    return { x: e.x, y: e.y };
  }

  // The piece of the polyline between chainages a and b (a < b), bends kept.
  function substring(pts, a, b) {
    const total = length(pts);
    a = Math.max(0, Math.min(total, a));
    b = Math.max(0, Math.min(total, b));
    if (b < a) { const t = a; a = b; b = t; }
    const out = [pointAt(pts, a)];
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      run += segLen(pts[i - 1], pts[i]);
      if (run > a && run < b) out.push({ x: pts[i].x, y: pts[i].y });
    }
    out.push(pointAt(pts, b));
    return out;
  }

  return { length, distToPolyline, concat, reversed, pointAt, substring };
});
