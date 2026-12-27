/**
 * MaapLekh — Road-edge detection & filtering, survey road-to-centerline extraction,
 * and automatic Ground Level (GL) elevation extraction from drawing texts.
 */
(function (root, factory) {
  const Geom = (root.ML && root.ML.Geom) || (typeof require === 'function' ? require('./geom.js') : null);
  const api = factory(Geom);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Road = api;
})(typeof self !== 'undefined' ? self : this, function (Geom) {
  'use strict';

  const cellKey = (ix, iy) => `${ix},${iy}`;

  function buildSegGrid(lines, cellSize = 15, minSegLen = 0.05, maxSegLen = Infinity) {
    const segs = [];
    const grid = new Map();
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li];
      if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
      const pts = l.pts;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < minSegLen || len > maxSegLen) continue;
        const ux = dx / len, uy = dy / len;
        const id = segs.length;
        const s = {
          id, lineIdx: li, layer: l.layer || '',
          x1: a.x, y1: a.y, x2: b.x, y2: b.y,
          mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
          len, ux, uy, nx: -uy, ny: ux
        };
        segs.push(s);
        const i0 = Math.floor(Math.min(a.x, b.x) / cellSize);
        const i1 = Math.floor(Math.max(a.x, b.x) / cellSize);
        const j0 = Math.floor(Math.min(a.y, b.y) / cellSize);
        const j1 = Math.floor(Math.max(a.y, b.y) / cellSize);
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) continue;
        for (let ix = i0; ix <= i1; ix++) {
          for (let iy = j0; iy <= j1; iy++) {
            const k = cellKey(ix, iy);
            let arr = grid.get(k);
            if (!arr) { arr = []; grid.set(k, arr); }
            arr.push(id);
          }
        }
      }
    }

    const seenStamp = new Int32Array(segs.length);
    let stamp = 0;
    function query(minX, minY, maxX, maxY) {
      const i0 = Math.floor(minX / cellSize), i1 = Math.floor(maxX / cellSize);
      const j0 = Math.floor(minY / cellSize), j1 = Math.floor(maxY / cellSize);
      stamp++;
      if (stamp >= 0x7fffffff) { seenStamp.fill(0); stamp = 1; }
      const out = [];
      for (let ix = i0; ix <= i1; ix++) {
        for (let iy = j0; iy <= j1; iy++) {
          const arr = grid.get(cellKey(ix, iy));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const id = arr[k];
            if (seenStamp[id] !== stamp) { seenStamp[id] = stamp; out.push(segs[id]); }
          }
        }
      }
      return out;
    }

    return { segs, query, cellSize };
  }

  function parallelRelation(a, b, minDist = 0.4, maxDist = 15, cosTol = 0.94) {
    const dot = a.ux * b.ux + a.uy * b.uy;
    if (Math.abs(dot) < cosTol) return null;

    const dx1 = b.x1 - a.x1, dy1 = b.y1 - a.y1;
    const dx2 = b.x2 - a.x1, dy2 = b.y2 - a.y1;
    const u1 = dx1 * a.ux + dy1 * a.uy;
    const u2 = dx2 * a.ux + dy2 * a.uy;
    const ov0 = Math.max(0, Math.min(u1, u2));
    const ov1 = Math.min(a.len, Math.max(u1, u2));
    const ovLen = ov1 - ov0;
    if (ovLen <= 0.3) return null;

    const d1 = dx1 * a.nx + dy1 * a.ny;
    const d2 = dx2 * a.nx + dy2 * a.ny;
    const d = (d1 + d2) / 2;
    const ad = Math.abs(d);
    if (ad < minDist || ad > maxDist) return null;
    if (Math.abs(d1 - d2) > Math.max(1.5, ad * 0.45)) return null;

    const ovRatio = ovLen / Math.max(Math.min(a.len, b.len), 1e-6);
    return { d, absD: ad, ov0, ov1, ovLen, ovRatio, dot };
  }

  function buildPointGrid(rawPoints, cellSize = 4) {
    const pts = (rawPoints || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && (!p.block || p.block === 'CIRCLE_NODE'));
    const grid = new Map();
    for (const p of pts) {
      const k = cellKey(Math.floor(p.x / cellSize), Math.floor(p.y / cellSize));
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(p);
    }
    function hasNear(x, y, tol) {
      const r = Math.ceil(tol / cellSize);
      const ix = Math.floor(x / cellSize), iy = Math.floor(y / cellSize);
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          const arr = grid.get(cellKey(ix + dx, iy + dy));
          if (!arr) continue;
          for (const p of arr) if (Math.hypot(p.x - x, p.y - y) <= tol) return true;
        }
      }
      return false;
    }
    return { pts, hasNear };
  }

  function analyzeLayers(rawLines, rawPoints, opts = {}) {
    const minDist = opts.minDist ?? 0.4;
    const maxDist = opts.maxDist ?? 15;
    const circleTol = opts.circleTol ?? 0.7;

    const lines = (rawLines || []).filter((l) => l && Array.isArray(l.pts) && l.pts.length >= 2);
    const pGrid = buildPointGrid(rawPoints, 4);
    const stats = new Map();
    const getStat = (name) => {
      let s = stats.get(name);
      if (!s) {
        s = { total: 0, circleHits: 0, segCount: 0, twinCount: 0, flankCount: 0, centerCount: 0 };
        stats.set(name, s);
      }
      return s;
    };

    for (const l of lines) {
      const st = getStat(l.layer || '');
      st.total++;
      if (pGrid.pts.length) {
        const p0 = l.pts[0], p1 = l.pts[l.pts.length - 1];
        if (pGrid.hasNear(p0.x, p0.y, circleTol) || pGrid.hasNear(p1.x, p1.y, circleTol)) st.circleHits++;
      }
    }

    const sg = buildSegGrid(lines, Math.max(8, maxDist), 1.0);
    const centerSeen = new Set();
    for (const s of sg.segs) {
      const st = getStat(s.layer);
      st.segCount++;
      const pad = maxDist + 1;
      const near = sg.query(
        Math.min(s.x1, s.x2) - pad, Math.min(s.y1, s.y2) - pad,
        Math.max(s.x1, s.x2) + pad, Math.max(s.y1, s.y2) + pad
      );
      const twins = [];
      const allRel = [];
      for (const b of near) {
        if (b.lineIdx === s.lineIdx) continue;
        const rel = parallelRelation(s, b, minDist, maxDist, 0.94);
        if (!rel || rel.ovRatio < 0.45) continue;
        allRel.push({ seg: b, rel });
        if (b.layer === s.layer) twins.push({ seg: b, rel });
      }
      if (twins.length) st.twinCount++;
      let flanked = false;
      for (const tw of twins) {
        const td = tw.rel.d;
        const sign = Math.sign(td);
        for (const cand of allRel) {
          if (cand.seg.id === tw.seg.id) continue;
          const cd = cand.rel.d;
          if (Math.sign(cd) !== sign) continue;
          const ratio = Math.abs(cd) / Math.abs(td);
          if (ratio >= 0.2 && ratio <= 0.8 && cand.rel.ovRatio >= 0.4) {
            flanked = true;
            if (!centerSeen.has(cand.seg.id)) {
              centerSeen.add(cand.seg.id);
              getStat(cand.seg.layer).centerCount++;
            }
            break;
          }
        }
        if (!flanked && pGrid.pts.length) {
          const midU = (tw.rel.ov0 + tw.rel.ov1) / 2;
          const cx = s.x1 + s.ux * midU + s.nx * (td / 2);
          const cy = s.y1 + s.uy * midU + s.ny * (td / 2);
          if (pGrid.hasNear(cx, cy, Math.max(2.0, Math.abs(td) * 0.35))) flanked = true;
        }
        if (flanked) break;
      }
      if (flanked) st.flankCount++;
    }

    const anyStrongCircles = [...stats.values()].some((s) => s.total >= 5 && s.circleHits / s.total >= 0.5);
    const out = new Map();
    for (const [name, s] of stats) {
      const circleHitRatio = s.total ? s.circleHits / s.total : 0;
      const flankRatio = s.segCount ? s.flankCount / s.segCount : 0;
      const centerRatio = s.segCount ? s.centerCount / s.segCount : 0;
      const twinRatio = s.segCount ? s.twinCount / s.segCount : 0;
      const isRoadEdge =
        (s.segCount >= 6 && flankRatio >= 0.22 && centerRatio < flankRatio * 0.5 && circleHitRatio < 0.15) ||
        (s.segCount >= 10 && anyStrongCircles && twinRatio >= 0.4 && circleHitRatio < 0.08 && /(?:^|_)W0\b|road|edge|kerb|curb|boundary/i.test(name));
      out.set(name, {
        total: s.total,
        circleHits: s.circleHits,
        circleHitRatio,
        flankRatio,
        centerRatio,
        twinRatio,
        isRoadEdge
      });
    }
    return out;
  }

  // A layer the drawing itself calls a pipe is never road edge, whatever runs beside it
  function isPipeLayerName(name) {
    return /pipe/i.test(name || '') && !/road|edge|kerb|curb/i.test(name);
  }

  // Road edges come in pairs of one layer, one on each side of the pipe. A line that runs beside a pipe on one side
  // only (rising main, lane pipe) is kept: a wrongly dropped pipe is worse than a left-over road edge.
  function stripFlankingRoadEdges(rawLines, rawPoints, opts = {}) {
    const minDist = opts.minDist ?? 0.4;
    const maxDist = opts.maxDist ?? 8;
    const snapTol = opts.snapTol ?? 0.6;
    const circleTol = opts.circleTol ?? 0.7;

    const lines = rawLines || [];
    const pGrid = buildPointGrid(rawPoints, 4);

    // Endpoint degree map across chosen lines
    const degMap = new Map();
    const ptKey = (p) => `${Math.round(p.x / snapTol)},${Math.round(p.y / snapTol)}`;
    for (const l of lines) {
      if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
      for (const p of [l.pts[0], l.pts[l.pts.length - 1]]) {
        const k = ptKey(p);
        degMap.set(k, (degMap.get(k) || 0) + 1);
      }
    }

    const hitsCircle = new Uint8Array(lines.length);
    const isAnchor = new Uint8Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
      const p0 = l.pts[0], p1 = l.pts[l.pts.length - 1];
      const cHit = pGrid.pts.length > 0 && (pGrid.hasNear(p0.x, p0.y, circleTol) || pGrid.hasNear(p1.x, p1.y, circleTol));
      if (cHit) hitsCircle[i] = 1;
      const d0 = degMap.get(ptKey(p0)) || 0;
      const d1 = degMap.get(ptKey(p1)) || 0;
      if (cHit || d0 >= 3 || d1 >= 3) isAnchor[i] = 1;
    }

    const sg = buildSegGrid(lines, Math.max(8, maxDist), 0.5);
    const totalLen = new Float64Array(lines.length);
    const flankLen = new Float64Array(lines.length);

    for (const s of sg.segs) {
      totalLen[s.lineIdx] += s.len;
      if (isPipeLayerName(s.layer)) continue;
      const pad = maxDist + 1;
      const near = sg.query(
        Math.min(s.x1, s.x2) - pad, Math.min(s.y1, s.y2) - pad,
        Math.max(s.x1, s.x2) + pad, Math.max(s.y1, s.y2) + pad
      );

      let isFlank = false;
      for (const c of near) {
        if (c.lineIdx === s.lineIdx) continue;
        const rel = parallelRelation(c, s, minDist, maxDist, 0.94);
        if (!rel || rel.ovRatio < 0.45) continue;

        // c is the pipe when the partner edge e2 of s lies on its other side
        const wantSign = -Math.sign(rel.d);
        for (const e2 of near) {
          if (e2.lineIdx === c.lineIdx || e2.lineIdx === s.lineIdx) continue;
          if (e2.layer !== s.layer || hitsCircle[e2.lineIdx]) continue;
          const r2 = parallelRelation(c, e2, minDist, maxDist, 0.94);
          if (!r2 || r2.ovRatio < 0.4) continue;
          if (Math.sign(r2.d) !== wantSign) continue;
          const ratio = r2.absD / rel.absD;
          if (ratio >= 0.45 && ratio <= 2.2 && !(isAnchor[s.lineIdx] && !isAnchor[c.lineIdx])) {
            isFlank = true;
            break;
          }
        }
        if (isFlank) break;
      }
      if (isFlank) flankLen[s.lineIdx] += s.len;
    }

    const kept = [];
    const removed = [];
    let removedLen = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const tot = totalLen[i];
      const ratio = tot > 0 ? flankLen[i] / tot : 0;
      const drop = (ratio >= 0.55 && !isAnchor[i]) || (ratio >= 0.85 && !hitsCircle[i]);
      if (drop) {
        removed.push(l);
        removedLen += tot;
      } else {
        kept.push(l);
      }
    }

    return {
      kept,
      removed,
      stats: { total: lines.length, kept: kept.length, removed: removed.length, removedLen }
    };
  }

  // ---------------- Survey road-only centerline extraction ----------------
  function detectRoadTypeText(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    if (/\bC\.?\s*C\.?\b|cement|concrete|सीसी|कंक्रीट/i.test(s)) return 'CC';
    if (/\bB\.?\s*T\.?\b|bitu|asphalt|\btar\b|डामर/i.test(s)) return 'BT';
    if (/interlock|\bilr\b|paver|इंटरलॉक/i.test(s)) return 'Interlocking';
    if (/\bwbm\b|water\s*bound|गिट्टी/i.test(s)) return 'WBM';
    if (/kharanja|brick|\bboe\b|खड़ंजा|ईंट/i.test(s)) return 'Kharanja';
    if (/\bearth\b|\ber\b|kaccha|कच्ची|मिट्टी/i.test(s)) return 'Earth';
    return null;
  }

  function inferLegendRoadTypes(rawLines, rawTexts, unitScale = 1) {
    const byLayer = new Map();
    const seenLayers = new Set();
    for (const l of rawLines || []) {
      const ly = l && l.layer;
      if (!ly || seenLayers.has(ly)) continue;
      seenLayers.add(ly);
      const rt = detectRoadTypeText(ly);
      if (rt) byLayer.set(ly, rt);
    }

    const texts = rawTexts || [];
    const legHeader = texts.find((t) => /\blegend\b/i.test(String(t.text || '')));
    if (!legHeader) return byLayer;

    const hx = legHeader.x * unitScale, hy = legHeader.y * unitScale;
    const roadLeg = [];
    for (const t of texts) {
      const s = String(t.text || '').trim();
      if (!s || /electric|pole|highway|drain|canal|building|pond|well|pump|culvert|masjid|temple/i.test(s)) continue;
      const rt = detectRoadTypeText(s);
      if (!rt) continue;
      const tx = t.x * unitScale, ty = t.y * unitScale;
      if (Math.abs(tx - hx) <= 1300 && Math.abs(ty - hy) <= 1700) {
        roadLeg.push({ text: s, rt, x: tx, y: ty, isShort: s.length <= 6 });
      }
    }
    if (!roadLeg.length) return byLayer;

    // Index only lines inside/near the legend box
    const legLines = [];
    for (const l of rawLines || []) {
      if (!l || !Array.isArray(l.pts) || !l.pts.length) continue;
      let near = false;
      for (const p of l.pts) {
        const px = p.x * unitScale, py = p.y * unitScale;
        if (Math.abs(px - hx) <= 1800 && Math.abs(py - hy) <= 1800) { near = true; break; }
      }
      if (near) legLines.push(l);
    }

    const familyHits = new Map(); // color-family e.g. 'PDF_Green_' -> rt
    for (const item of roadLeg) {
      const counts = new Map();
      let hit = false;
      for (const l of legLines) {
        const ly = l.layer || '';
        if (!ly || /^(?:0|defpoints)$/i.test(ly)) continue;
        hit = false;
        for (const p of l.pts) {
          const px = p.x * unitScale, py = p.y * unitScale;
          if (Math.abs(py - item.y) <= 40 && Math.abs(px - item.x) <= 420) { hit = true; break; }
        }
        if (hit) counts.set(ly, (counts.get(ly) || 0) + 1);
      }
      if (!counts.size) continue;
      const nonBlack = [...counts.entries()].filter(([ly]) => !/black|#000000/i.test(ly)).sort((a, b) => b[1] - a[1]);
      if (nonBlack.length) {
        for (const [chosen] of nonBlack) {
          if (!byLayer.has(chosen)) byLayer.set(chosen, item.rt);
          const famMatch = /^(PDF_[A-Za-z]+_)/.exec(chosen);
          if (famMatch && !/black|blue/i.test(famMatch[1]) && !familyHits.has(famMatch[1])) {
            familyHits.set(famMatch[1], item.rt);
          }
        }
      } else if (/bt|bitu/i.test(item.text)) {
        const blk = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
        if (blk && !byLayer.has(blk[0])) byLayer.set(blk[0], item.rt);
      }
    }

    // Color-family fallback (e.g. legend ER tint PDF_Green_W0 (#30bf00) -> road PDF_Green_W0 (#00ff00))
    for (const ly of seenLayers) {
      if (byLayer.has(ly)) continue;
      const famMatch = /^(PDF_[A-Za-z]+_)/.exec(ly);
      if (famMatch && familyHits.has(famMatch[1]) && !/ribbon|hatch/i.test(ly)) {
        byLayer.set(ly, familyHits.get(famMatch[1]));
      }
    }
    return byLayer;
  }

  function raySegHit(ox, oy, dx, dy, maxT, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const denom = dx * vy - dy * vx;
    if (Math.abs(denom) < 1e-9) return null;
    const qpx = ax - ox, qpy = ay - oy;
    const t = (qpx * vy - qpy * vx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (t > 0.05 && t <= maxT && u >= -0.02 && u <= 1.02) {
      return { t, u: Math.max(0, Math.min(1, u)), x: ox + t * dx, y: oy + t * dy };
    }
    return null;
  }

  function extractRoadCenterlines(rawLines, rawTexts, opts = {}) {
    const unitScale = Number(opts.unitScale) || 1;
    const minWidth = opts.minWidth ?? 1.0;
    const maxWidth = opts.maxWidth ?? 22.0;
    const maxSegLen = opts.maxSegLen ?? 2000;
    const cosTol = Math.cos(((opts.angleTolDeg ?? 20) * Math.PI) / 180);

    const scaled = (rawLines || [])
      .filter((l) => l && Array.isArray(l.pts) && l.pts.length >= 2)
      .map((l) => ({
        layer: l.layer || '',
        pts: l.pts.map((p) => ({ x: p.x * unitScale, y: p.y * unitScale }))
      }));

    const legendSource = opts.allRawLines || rawLines || [];
    const roadTypeByLayer = inferLegendRoadTypes(legendSource, rawTexts, unitScale);

    const sg = buildSegGrid(scaled, Math.max(10, maxWidth), 0.5, maxSegLen);
    const bestMatch = new Map(); // segId -> { partner, dist, ov0, ov1, ovLen, d }

    for (const a of sg.segs) {
      const pad = maxWidth + 1;
      const near = sg.query(
        Math.min(a.x1, a.x2) - pad, Math.min(a.y1, a.y2) - pad,
        Math.max(a.x1, a.x2) + pad, Math.max(a.y1, a.y2) + pad
      );
      let best = null;
      for (let ni = 0; ni < near.length; ni++) {
        const b = near[ni];
        if (b.id === a.id || b.lineIdx === a.lineIdx) continue;
        const rel = parallelRelation(a, b, minWidth, maxWidth, cosTol);
        if (!rel || rel.ovLen < 0.5) continue;
        if (!best || rel.absD < best.dist - 0.1 || (Math.abs(rel.absD - best.dist) <= 0.1 && rel.ovLen > best.ovLen)) {
          best = { partner: b, dist: rel.absD, ov0: rel.ov0, ov1: rel.ov1, ovLen: rel.ovLen, d: rel.d };
        }
      }
      if (best) bestMatch.set(a.id, best);
    }

    const emittedPairs = new Set();
    const midSegs = [];
    for (const [aid, m] of bestMatch) {
      const bid = m.partner.id;
      const pKey = aid < bid ? `${aid}|${bid}` : `${bid}|${aid}`;
      if (emittedPairs.has(pKey)) continue;
      // Accept mutual partners or clear closest corridor
      const rev = bestMatch.get(bid);
      if (rev && rev.partner.id !== aid && rev.dist < m.dist * 0.7) continue;
      emittedPairs.add(pKey);

      const a = sg.segs[aid];
      const ax0 = a.x1 + a.ux * m.ov0, ay0 = a.y1 + a.uy * m.ov0;
      const ax1 = a.x1 + a.ux * m.ov1, ay1 = a.y1 + a.uy * m.ov1;
      const mx0 = ax0 + a.nx * (m.d / 2), my0 = ay0 + a.ny * (m.d / 2);
      const mx1 = ax1 + a.nx * (m.d / 2), my1 = ay1 + a.ny * (m.d / 2);
      if (Math.hypot(mx1 - mx0, my1 - my0) < 0.4) continue;
      midSegs.push({
        pts: [{ x: mx0, y: my0 }, { x: mx1, y: my1 }],
        roadWidth: m.dist,
        srcLayer: a.layer || m.partner.layer || ''
      });
    }

    // Spatial endpoint degree + spatial grid for Pass A (O(1) per endpoint instead of O(N^2))
    const snap = 0.8;
    const epKey = (p) => `${Math.round(p.x / snap)},${Math.round(p.y / snap)}`;
    const deg = new Map();
    const addDeg = (k, delta) => {
      const v = (deg.get(k) || 0) + delta;
      if (v <= 0) deg.delete(k);
      else deg.set(k, v);
    };
    const epCell = Math.max(12, maxWidth * 1.5);
    const epGridA = new Map();
    for (let i = 0; i < midSegs.length; i++) {
      const s = midSegs[i];
      for (const endIdx of [0, 1]) {
        const p = s.pts[endIdx];
        addDeg(epKey(p), 1);
        const gk = cellKey(Math.floor(p.x / epCell), Math.floor(p.y / epCell));
        let bucket = epGridA.get(gk);
        if (!bucket) { bucket = []; epGridA.set(gk, bucket); }
        bucket.push({ i, endIdx });
      }
    }
    let junctionsClosed = 0;

    // Pass A: Bridge collinear gaps across side-street openings
    for (let i = 0; i < midSegs.length; i++) {
      const s = midSegs[i];
      const extMax = Math.min(maxWidth * 1.4, Math.max(4.0, s.roadWidth * 1.6 + 2.0));
      const cRad = Math.ceil(extMax / epCell);
      for (const endIdx of [0, 1]) {
        const p = s.pts[endIdx];
        if ((deg.get(epKey(p)) || 0) > 1) continue;
        const other = s.pts[1 - endIdx];
        const dx0 = p.x - other.x, dy0 = p.y - other.y;
        const L = Math.hypot(dx0, dy0) || 1;
        const ux = dx0 / L, uy = dy0 / L;

        const gx = Math.floor(p.x / epCell), gy = Math.floor(p.y / epCell);
        let bestPair = null, bd = extMax;
        for (let ix = gx - cRad; ix <= gx + cRad; ix++) {
          for (let iy = gy - cRad; iy <= gy + cRad; iy++) {
            const bucket = epGridA.get(cellKey(ix, iy));
            if (!bucket) continue;
            for (let bi = 0; bi < bucket.length; bi++) {
              const ref = bucket[bi];
              const j = ref.i;
              if (j === i) continue;
              const e2 = ref.endIdx;
              const t = midSegs[j];
              const q = t.pts[e2];
              if ((deg.get(epKey(q)) || 0) > 1) continue;
              const vx = q.x - p.x, vy = q.y - p.y;
              const dist = Math.hypot(vx, vy);
              if (dist < 0.05 || dist > bd) continue;
              const qOther = t.pts[1 - e2];
              const tdx = qOther.x - q.x, tdy = qOther.y - q.y;
              const tL = Math.hypot(tdx, tdy) || 1;
              const dotDirs = (ux * tdx + uy * tdy) / tL;
              const forward = (vx * ux + vy * uy) / dist;
              const lateral = Math.abs(vx * (-uy) + vy * ux);
              if (dotDirs > 0.94 && forward > 0.94 && lateral <= 1.2) {
                bd = dist;
                bestPair = { j, e2, q };
              }
            }
          }
        }
        if (bestPair) {
          addDeg(epKey(p), -1);
          addDeg(epKey(bestPair.q), -1);
          const mid = { x: (p.x + bestPair.q.x) / 2, y: (p.y + bestPair.q.y) / 2 };
          s.pts[endIdx] = mid;
          midSegs[bestPair.j].pts[bestPair.e2] = { x: mid.x, y: mid.y };
          addDeg(epKey(mid), 2);
          junctionsClosed++;
        }
      }
    }

    // Pass B: Build spatial grid of midSegs + post-Pass-A endpoints for O(1) T-junction & corner closure
    const midCell = Math.max(12, maxWidth);
    const midGrid = new Map();
    const epGridB = new Map();
    for (let i = 0; i < midSegs.length; i++) {
      const s = midSegs[i];
      const p0 = s.pts[0], p1 = s.pts[1];
      const i0 = Math.floor(Math.min(p0.x, p1.x) / midCell);
      const i1 = Math.floor(Math.max(p0.x, p1.x) / midCell);
      const j0 = Math.floor(Math.min(p0.y, p1.y) / midCell);
      const j1 = Math.floor(Math.max(p0.y, p1.y) / midCell);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) <= 400) {
        for (let ix = i0; ix <= i1; ix++) {
          for (let iy = j0; iy <= j1; iy++) {
            const k = cellKey(ix, iy);
            let arr = midGrid.get(k);
            if (!arr) { arr = []; midGrid.set(k, arr); }
            arr.push(i);
          }
        }
      }
      for (const endIdx of [0, 1]) {
        const pt = s.pts[endIdx];
        if ((deg.get(epKey(pt)) || 0) <= 1) {
          const gk = cellKey(Math.floor(pt.x / epCell), Math.floor(pt.y / epCell));
          let bucket = epGridB.get(gk);
          if (!bucket) { bucket = []; epGridB.set(gk, bucket); }
          bucket.push({ i, endIdx });
        }
      }
    }

    const splits = midSegs.map(() => []);
    const seenMid = new Int32Array(midSegs.length);
    let midStamp = 0;

    for (let i = 0; i < midSegs.length; i++) {
      const s = midSegs[i];
      const extMax = Math.min(maxWidth * 0.85, Math.max(3.5, s.roadWidth * 1.15 + 1.5));
      const cRad = Math.ceil(extMax / epCell);
      for (const endIdx of [0, 1]) {
        const p = s.pts[endIdx];
        if ((deg.get(epKey(p)) || 0) > 1) continue;
        const other = s.pts[1 - endIdx];
        const dx0 = p.x - other.x, dy0 = p.y - other.y;
        const L = Math.hypot(dx0, dy0) || 1;
        const ux = dx0 / L, uy = dy0 / L;
        const rxEnd = p.x + ux * extMax, ryEnd = p.y + uy * extMax;
        const rMinX = Math.min(p.x, rxEnd) - 1, rMaxX = Math.max(p.x, rxEnd) + 1;
        const rMinY = Math.min(p.y, ryEnd) - 1, rMaxY = Math.max(p.y, ryEnd) + 1;
        const mi0 = Math.floor(rMinX / midCell), mi1 = Math.floor(rMaxX / midCell);
        const mj0 = Math.floor(rMinY / midCell), mj1 = Math.floor(rMaxY / midCell);

        midStamp++;
        if (midStamp >= 0x7fffffff) { seenMid.fill(0); midStamp = 1; }
        let bestHit = null;
        for (let ix = mi0; ix <= mi1; ix++) {
          for (let iy = mj0; iy <= mj1; iy++) {
            const arr = midGrid.get(cellKey(ix, iy));
            if (!arr) continue;
            for (let ai = 0; ai < arr.length; ai++) {
              const j = arr[ai];
              if (j === i || seenMid[j] === midStamp) continue;
              seenMid[j] = midStamp;
              const t = midSegs[j];
              const hit = raySegHit(p.x, p.y, ux, uy, extMax, t.pts[0].x, t.pts[0].y, t.pts[1].x, t.pts[1].y);
              if (hit && (!bestHit || hit.t < bestHit.t)) bestHit = { j, hit };
            }
          }
        }
        if (bestHit) {
          addDeg(epKey(p), -1);
          s.pts[endIdx] = { x: bestHit.hit.x, y: bestHit.hit.y };
          addDeg(epKey(s.pts[endIdx]), 1);
          if (bestHit.hit.u > 0.02 && bestHit.hit.u < 0.98) {
            splits[bestHit.j].push({ u: bestHit.hit.u, x: bestHit.hit.x, y: bestHit.hit.y });
          }
          junctionsClosed++;
          continue;
        }

        // Snap to nearby open endpoint (corner closure) via spatial grid
        let nearEp = null, bd = extMax;
        const gx = Math.floor(p.x / epCell), gy = Math.floor(p.y / epCell);
        for (let ix = gx - cRad; ix <= gx + cRad; ix++) {
          for (let iy = gy - cRad; iy <= gy + cRad; iy++) {
            const bucket = epGridB.get(cellKey(ix, iy));
            if (!bucket) continue;
            for (let bi = 0; bi < bucket.length; bi++) {
              const ref = bucket[bi];
              const j = ref.i;
              if (j === i) continue;
              const q = midSegs[j].pts[ref.endIdx];
              if ((deg.get(epKey(q)) || 0) > 1) continue;
              const d = Math.hypot(q.x - p.x, q.y - p.y);
              if (d > 0.05 && d < bd) { bd = d; nearEp = { j, e2: ref.endIdx, q }; }
            }
          }
        }
        if (nearEp) {
          addDeg(epKey(p), -1);
          addDeg(epKey(nearEp.q), -1);
          const mid = { x: (p.x + nearEp.q.x) / 2, y: (p.y + nearEp.q.y) / 2 };
          s.pts[endIdx] = mid;
          midSegs[nearEp.j].pts[nearEp.e2] = { x: mid.x, y: mid.y };
          addDeg(epKey(mid), 2);
          junctionsClosed++;
        }
      }
    }

    // Apply T-junction splits and attach road type labels via spatial grid
    const rlCell = Math.max(15, maxWidth * 1.5);
    const roadLabelGrid = new Map();
    const legAnchor = (() => {
      const lt = (rawTexts || []).find((t) => /\blegend\b/i.test(String(t.text || '')));
      return lt ? { x: lt.x * unitScale, y: lt.y * unitScale } : null;
    })();
    for (const t of rawTexts || []) {
      const rt = detectRoadTypeText(t.text);
      if (!rt) continue;
      const rx = t.x * unitScale, ry = t.y * unitScale;
      if (legAnchor && Math.abs(rx - legAnchor.x) <= 1300 && Math.abs(ry - legAnchor.y) <= 1700) continue;
      const k = cellKey(Math.floor(rx / rlCell), Math.floor(ry / rlCell));
      let arr = roadLabelGrid.get(k);
      if (!arr) { arr = []; roadLabelGrid.set(k, arr); }
      arr.push({ x: rx, y: ry, type: rt });
    }

    const labelRad = maxWidth * 1.2;
    const rlSteps = Math.ceil(labelRad / rlCell);
    const finalLines = [];
    for (let i = 0; i < midSegs.length; i++) {
      const s = midSegs[i];
      const sp = splits[i].sort((a, b) => a.u - b.u);
      const pts = [s.pts[0]];
      for (const q of sp) {
        const prev = pts[pts.length - 1];
        if (Math.hypot(q.x - prev.x, q.y - prev.y) > 0.05) pts.push({ x: q.x, y: q.y });
      }
      const last = pts[pts.length - 1];
      if (Math.hypot(s.pts[1].x - last.x, s.pts[1].y - last.y) > 0.05) pts.push(s.pts[1]);

      const layerType = roadTypeByLayer.get(s.srcLayer) || '';
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.2) continue;
        let roadType = '';
        if (roadLabelGrid.size) {
          let bestD = labelRad;
          const x0 = Math.floor((Math.min(a.x, b.x) - labelRad) / rlCell);
          const x1 = Math.floor((Math.max(a.x, b.x) + labelRad) / rlCell);
          const y0 = Math.floor((Math.min(a.y, b.y) - labelRad) / rlCell);
          const y1 = Math.floor((Math.max(a.y, b.y) + labelRad) / rlCell);
          if ((x1 - x0 + 1) * (y1 - y0 + 1) <= (rlSteps * 2 + 2) * (rlSteps * 2 + 2) * 4) {
            for (let ix = x0; ix <= x1; ix++) {
              for (let iy = y0; iy <= y1; iy++) {
                const arr = roadLabelGrid.get(cellKey(ix, iy));
                if (!arr) continue;
                for (let li = 0; li < arr.length; li++) {
                  const rl = arr[li];
                  const d = Geom.distToPolyline(rl.x, rl.y, [a, b]).dist;
                  if (d < bestD) { bestD = d; roadType = rl.type; }
                }
              }
            }
          }
        }
        if (!roadType) roadType = layerType;
        finalLines.push({
          layer: 'SURVEY_CENTERLINE',
          pts: [{ x: a.x / unitScale, y: a.y / unitScale }, { x: b.x / unitScale, y: b.y / unitScale }],
          roadWidth: Math.round(s.roadWidth * 100) / 100,
          roadType
        });
      }
    }

    const avgWidth = midSegs.length
      ? midSegs.reduce((acc, s) => acc + s.roadWidth, 0) / midSegs.length
      : 0;

    return {
      lines: finalLines,
      glTexts: extractGlTexts(rawTexts, unitScale),
      roadTypeByLayer: Object.fromEntries(roadTypeByLayer),
      stats: {
        inputLines: scaled.length,
        centerlines: finalLines.length,
        avgWidth,
        junctionsClosed
      }
    };
  }

  // ---------------- Survey road-layer auto-detector ----------------
  function detectSurveyRoadLayers(parsed, opts = {}) {
    const raw = (parsed && parsed.raw) || {};
    const lines = raw.lines || [];
    const texts = raw.texts || [];
    if (!lines.length) return null;

    const scale = Number(opts.unitScale || (parsed && parsed.suggestedScale) || 1) || 1;
    const minW = (opts.minWidth ?? 1.0) / scale;
    const maxW = (opts.maxWidth ?? 22.0) / scale;
    const maxSegLen = (opts.maxSegLen ?? 1500) / scale;
    const minSegLen = (opts.minSegLen ?? 2.5) / scale;
    const skipLayerRe = /^(?:0|defpoints)$|ribbon|hatch|border|frame|title|legend|grid/i;

    // Collect segment stats & closed-loop count per layer
    const segsByLayer = new Map();
    const layerLineStats = new Map();
    for (const l of lines) {
      if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
      const ly = l.layer || '';
      let ls = layerLineStats.get(ly);
      if (!ls) { ls = { total: 0, closed: 0 }; layerLineStats.set(ly, ls); }
      ls.total++;
      const p0 = l.pts[0], p1 = l.pts[l.pts.length - 1];
      if (l.pts.length >= 4 && Math.hypot(p1.x - p0.x, p1.y - p0.y) <= 0.5 / scale) ls.closed++;

      let arr = segsByLayer.get(ly);
      if (!arr) { arr = []; segsByLayer.set(ly, arr); }
      for (let i = 1; i < l.pts.length; i++) {
        const a = l.pts[i - 1], b = l.pts[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len >= 0.4 / scale && len <= maxSegLen) {
          arr.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, len, ux: dx / len, uy: dy / len, nx: -dy / len, ny: dx / len });
        }
      }
    }

    const measureLayerParallelism = (ly) => {
      const segs = segsByLayer.get(ly) || [];
      const ls = layerLineStats.get(ly) || { total: 1, closed: 0 };
      const closedRatio = ls.closed / Math.max(1, ls.total);
      const longSegs = segs.filter((s) => s.len >= minSegLen);
      const lens = segs.map((s) => s.len).sort((a, b) => a - b);
      const medianSegLen = lens.length ? lens[lens.length >> 1] : 0;
      if (longSegs.length < 6) {
        return { parallelRatio: 0, closedRatio, medianSegLen, medianWidth: 0, longCount: longSegs.length };
      }
      const cSize = Math.max(12 / scale, maxW * 1.4);
      const g = new Map();
      for (let idx = 0; idx < longSegs.length; idx++) {
        const s = longSegs[idx];
        const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
        const k = cellKey(Math.floor(mx / cSize), Math.floor(my / cSize));
        let b = g.get(k); if (!b) { b = []; g.set(k, b); } b.push(idx);
      }
      const step = Math.max(1, Math.floor(longSegs.length / 250));
      let tested = 0, hits = 0;
      const widths = [];
      for (let i = 0; i < longSegs.length; i += step) {
        const a = longSegs[i];
        const mx = (a.x1 + a.x2) / 2, my = (a.y1 + a.y2) / 2;
        const gx = Math.floor(mx / cSize), gy = Math.floor(my / cSize);
        tested++;
        let bestP = Infinity;
        for (let ix = gx - 1; ix <= gx + 1; ix++) {
          for (let iy = gy - 1; iy <= gy + 1; iy++) {
            const bucket = g.get(cellKey(ix, iy));
            if (!bucket) continue;
            for (let bi = 0; bi < bucket.length; bi++) {
              const j = bucket[bi];
              if (j === i) continue;
              const b = longSegs[j];
              const dot = Math.abs(a.ux * b.ux + a.uy * b.uy);
              if (dot < 0.95) continue;
              const bmx = (b.x1 + b.x2) / 2, bmy = (b.y1 + b.y2) / 2;
              const rx = bmx - mx, ry = bmy - my;
              const along = Math.abs(rx * a.ux + ry * a.uy);
              const perp = Math.abs(rx * a.nx + ry * a.ny);
              if (along < Math.max(a.len, b.len) * 0.7 && perp >= minW && perp <= maxW) {
                if (perp < bestP) bestP = perp;
              }
            }
          }
        }
        if (bestP < Infinity) { hits++; widths.push(bestP); }
      }
      widths.sort((a, b) => a - b);
      return {
        parallelRatio: tested ? hits / tested : 0,
        closedRatio,
        medianSegLen,
        medianWidth: widths.length ? widths[widths.length >> 1] : 0,
        longCount: longSegs.length
      };
    };

    // Match explicit length labels (L:699M, L=45m, 120m...)
    const lenTexts = [];
    for (const t of texts) {
      const s = String(t.text || '').trim();
      if (/^L\s*[:=\-]?\s*\d+(?:\.\d+)?\s*m?$/i.test(s)) lenTexts.push(t);
    }

    const pick = [];
    const ranked = [];

    if (lenTexts.length >= 10) {
      const gCell = 25 / scale;
      const nonRibbonLines = [];
      for (const l of lines) {
        if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
        if (skipLayerRe.test(l.layer || '')) continue;
        nonRibbonLines.push(l);
      }
      const sg = buildSegGrid(nonRibbonLines, gCell, 0.4 / scale, maxSegLen);
      const maxSearch = 15 / scale;
      const votes = new Map();
      const step = Math.max(1, Math.floor(lenTexts.length / 600));
      for (let i = 0; i < lenTexts.length; i += step) {
        const t = lenTexts[i];
        const near = sg.query(t.x - maxSearch, t.y - maxSearch, t.x + maxSearch, t.y + maxSearch);
        let bestL = null, bd = maxSearch;
        for (let ni = 0; ni < near.length; ni++) {
          const s = near[ni];
          const dx = s.x2 - s.x1, dy = s.y2 - s.y1, d2 = dx * dx + dy * dy;
          let u = d2 > 1e-9 ? ((t.x - s.x1) * dx + (t.y - s.y1) * dy) / d2 : 0;
          if (u < 0) u = 0; else if (u > 1) u = 1;
          const d = Math.hypot(t.x - (s.x1 + u * dx), t.y - (s.y1 + u * dy));
          if (d < bd) { bd = d; bestL = s.layer; }
        }
        if (bestL) votes.set(bestL, (votes.get(bestL) || 0) + 1);
      }
      const totalVotes = [...votes.values()].reduce((a, b) => a + b, 0) || 1;
      for (const [ly, c] of [...votes.entries()].sort((a, b) => b[1] - a[1])) {
        ranked.push([ly, c]);
        if (c < 3 || c / totalVotes < 0.03) continue;
        const m = measureLayerParallelism(ly);
        if (m.parallelRatio >= 0.50 && m.closedRatio < 0.25) pick.push(ly);
      }
    } else {
      for (const [ly, ls] of layerLineStats) {
        if (ls.total < 20 || skipLayerRe.test(ly)) continue;
        const m = measureLayerParallelism(ly);
        if (m.medianSegLen >= 2.0 / scale && m.parallelRatio >= 0.65 && m.medianWidth >= 1.5 / scale && m.closedRatio < 0.15) {
          pick.push(ly);
          ranked.push([ly, ls.total]);
        }
      }
      ranked.sort((a, b) => b[1] - a[1]);
    }

    const roadTypeByLayer = inferLegendRoadTypes(lines, texts, scale);
    const glCount = extractGlTexts(texts, scale).length;

    return {
      isSurvey: pick.length > 0,
      pick,
      ranked,
      lenLabels: lenTexts.length,
      glCount,
      roadTypeByLayer: Object.fromEntries(roadTypeByLayer)
    };
  }

  // ---------------- Ground Level (GL) text extraction ----------------
  function extractGlTexts(parsedOrTexts, unitScale = 1) {
    const texts = Array.isArray(parsedOrTexts)
      ? parsedOrTexts
      : ((parsedOrTexts && parsedOrTexts.raw && parsedOrTexts.raw.texts) || []);
    const out = [];
    for (const t of texts) {
      const s = String(t.text || '').trim();
      if (!s) continue;
      const layer = String(t.layer || '');
      const isElevLayer = /elev|level|\bgl\b|\brl\b|spot|contour/i.test(layer);

      let val = null;
      let explicit = false;
      const mPref = /^(?:GL|RL|EL|ELEV(?:ATION)?)\s*[:=\-]?\s*([+-]?\d+(?:\.\d+)?)\s*m?$/i.exec(s);
      if (mPref) {
        val = Number(mPref[1]);
        explicit = true;
      } else if (isElevLayer && /^[+-]?\d+(?:\.\d+)?$/.test(s)) {
        val = Number(s);
        explicit = true;
      } else if (/^\d{2,4}\.\d{2,3}$/.test(s)) {
        val = Number(s);
        explicit = false;
      }

      if (val === null || !Number.isFinite(val)) continue;
      if (explicit) {
        if (val < -100 || val > 6000) continue;
      } else {
        if (val < 5 || val > 4500) continue;
      }
      out.push({
        value: val,
        x: t.x * unitScale,
        y: t.y * unitScale,
        layer,
        explicit
      });
    }
    return out;
  }

  // ---------------- Rescue real pipes from mixed hatch / color layers ----------------
  function rescueConnectedPipes(allRawLines, chosenLayerSet, rawPoints, opts = {}) {
    const circleTol = opts.circleTol ?? 0.7;
    const minSpan = opts.minSpan ?? 1.5;
    const minLen = opts.minLen ?? 2.5;
    const oneEndMinLen = opts.oneEndMinLen ?? 4.0;
    const roadEdgeLayers = opts.roadEdgeLayers || null;

    const pGrid = buildPointGrid(rawPoints, 4);
    if (pGrid.pts.length < 6) {
      return { rescued: [], rescuedLayers: [], stats: { rescued: 0 } };
    }

    const ignoreRe = /^(?:0|defpoints)$|border|frame|title|legend|grid|river|canal|drain|hatch/i;
    const rescued = [];
    const rescuedSet = new Set();
    const pass1Layers = new Set();
    const oneEndCands = [];

    // Pass 1: Both endpoints on CIRCLE_NODE
    for (const l of allRawLines || []) {
      if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
      const layer = l.layer || '';
      if (chosenLayerSet.has(layer) || ignoreRe.test(layer)) continue;
      const p0 = l.pts[0], p1 = l.pts[l.pts.length - 1];
      const span = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      if (span < minSpan) continue;
      const len = Geom.length(l.pts);
      if (len < minLen) continue;

      const c0 = pGrid.hasNear(p0.x, p0.y, circleTol);
      const c1 = pGrid.hasNear(p1.x, p1.y, circleTol);
      if (!c0 && !c1) continue;
      const isW0 = /(?:^|_)W0\b/i.test(layer);
      if (isW0 || (roadEdgeLayers && roadEdgeLayers.has(layer))) continue;

      if (c0 && c1) {
        rescued.push(l);
        rescuedSet.add(l);
        pass1Layers.add(layer);
      } else if (len >= oneEndMinLen && span >= 2.0) {
        oneEndCands.push({ l, layer, pOpen: c0 ? p1 : p0 });
      }
    }

    // Pass 2: One endpoint on CIRCLE_NODE + open end connects to another chosen/rescued/candidate pipe
    // Only on layers that already proved they carry real Pass-1 pipes (avoids pulling background/road stubs)
    const filteredOneEnd = oneEndCands.filter((c) => pass1Layers.has(c.layer));
    if (filteredOneEnd.length) {
      const epGrid = new Map();
      const epAdd = (p, owner) => {
        const ix = Math.floor(p.x / Math.max(circleTol, 0.5));
        const iy = Math.floor(p.y / Math.max(circleTol, 0.5));
        const k = cellKey(ix, iy);
        let arr = epGrid.get(k);
        if (!arr) { arr = []; epGrid.set(k, arr); }
        arr.push({ x: p.x, y: p.y, owner });
      };
      for (const l of allRawLines || []) {
        if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
        if (chosenLayerSet.has(l.layer || '') || rescuedSet.has(l)) {
          epAdd(l.pts[0], l);
          epAdd(l.pts[l.pts.length - 1], l);
        }
      }
      for (const c of filteredOneEnd) {
        epAdd(c.l.pts[0], c.l);
        epAdd(c.l.pts[c.l.pts.length - 1], c.l);
      }
      const cellS = Math.max(circleTol, 0.5);
      const hasOtherNear = (p, owner) => {
        const ix = Math.floor(p.x / cellS), iy = Math.floor(p.y / cellS);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (const q of epGrid.get(cellKey(ix + dx, iy + dy)) || []) {
              if (q.owner !== owner && Math.hypot(q.x - p.x, q.y - p.y) <= circleTol) return true;
            }
          }
        }
        return false;
      };
      for (const c of filteredOneEnd) {
        if (hasOtherNear(c.pOpen, c.l)) {
          rescued.push(c.l);
          rescuedSet.add(c.l);
        }
      }
    }

    const rescuedLayers = [...new Set(rescued.map((l) => l.layer || ''))];
    return { rescued, rescuedLayers, stats: { rescued: rescued.length } };
  }

  return {
    analyzeLayers,
    stripFlankingRoadEdges,
    isPipeLayerName,
    rescueConnectedPipes,
    extractRoadCenterlines,
    detectSurveyRoadLayers,
    extractGlTexts
  };
});
