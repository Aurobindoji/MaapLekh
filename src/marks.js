/**
 * MaapLekh — पड़ाव 3: the marking. Turns the base + evaluated MB entries into drawing layers (polylines and texts
 * in base coordinates, metres): design lines, laid pipe, road restoration (offset beside the pipe), warnings, labels.
 * Writers (DXF, PDF sheet) and the page preview draw from this one result.
 */
(function (root, factory) {
  const Geom = (root.ML && root.ML.Geom) || (typeof require === 'function' ? require('./geom.js') : null);
  const MB = (root.ML && root.ML.MB) || (typeof require === 'function' ? require('./mb.js') : null);
  const api = factory(Geom, MB);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Marks = api;
})(typeof self !== 'undefined' ? self : this, function (Geom, MB) {
  'use strict';

  // ACI colours; the page / PDF use the hex
  const LAYERS = {
    BG: { aci: 9, hex: '#cbd5e1', title: 'Drawing (पृष्ठभूमि)', en: 'Drawing (background)' },
    DESIGN: { aci: 8, hex: '#94a3b8', title: 'Design pipe line', en: 'Design pipe line' },
    DESIGN_LABELS: { aci: 8, hex: '#64748b', title: 'Line / Junction No', en: 'Line / Junction No' },
    MB_PIPE_LAID: { aci: 3, hex: '#16a34a', title: 'बिछी pipe (MB)', en: 'Pipe laid (MB)' },
    MB_ROAD_REST: { aci: 30, hex: '#f97316', title: 'सड़क मरम्मत (MB)', en: 'Road restoration (MB)' },
    MB_PIPE_PREV: { aci: 82, hex: '#86efac', title: 'पिछले बिलों में बिछी pipe', en: 'Pipe laid, earlier bills' },
    MB_ROAD_PREV: { aci: 41, hex: '#fcd9b6', title: 'पिछले बिलों की सड़क मरम्मत', en: 'Road restoration, earlier bills', pattern: 'none' },
    MB_WARNING: { aci: 6, hex: '#d946ef', title: 'जाँच: अधिक / दोहरा माप, बिना pipe सड़क', en: 'Check: over / double measure, road without pipe' },
    MB_LABELS: { aci: 7, hex: '#0f172a', title: 'MB संदर्भ', en: 'MB reference' }
  };

  // Road restoration by kind: colour (ACI / hex) and hatch inside the band
  const ROAD_STYLE = {
    CC: { aci: 30, hex: '#f97316', pattern: 'perp' },
    BT: { aci: 32, hex: '#9a3412', pattern: 'diag' },
    IL: { aci: 1, hex: '#dc2626', pattern: 'cross' },
    WBM: { aci: 42, hex: '#ca8a04', pattern: 'ticks' },
    BRICK: { aci: 22, hex: '#c2410c', pattern: 'brick' },
    OTHER: { aci: 40, hex: '#fb923c', pattern: 'none' }
  };

  // Point, tangent and left normal at chainage s
  function frameAt(pts, s) {
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (run + L >= s || i === pts.length - 1) {
        const t = L > 0 ? Math.max(0, Math.min(1, (s - run) / L)) : 0;
        const tx = L > 0 ? (b.x - a.x) / L : 1, ty = L > 0 ? (b.y - a.y) / L : 0;
        return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), nx: -ty, ny: tx };
      }
      run += L;
    }
    return { x: pts[0].x, y: pts[0].y, nx: 0, ny: 1 };
  }
  // A band right of the pipe from offset o1 to o2 (o1 < o2, metres), outline + hatch segments
  function roadBand(g, o1, o2, pattern) {
    const e1 = offset(g, -o1), e2 = offset(g, -o2);
    const outline = e1.concat(e2.slice().reverse(), [e1[0]]);
    const len = Geom.length(g), w = o2 - o1, sp = Math.max(w, 0.5);
    const at = (s, o) => { const f = frameAt(g, Math.max(0, Math.min(len, s))); return { x: f.x - f.nx * o, y: f.y - f.ny * o }; };
    const hatch = [];
    if (pattern === 'perp' || pattern === 'brick') for (let s = sp / 2; s < len; s += sp) hatch.push([at(s, o1), at(s, o2)]);
    if (pattern === 'brick') hatch.push(offset(g, -(o1 + o2) / 2));
    if (pattern === 'diag' || pattern === 'cross') for (let s = 0; s + w <= len + 1e-9; s += sp) hatch.push([at(s, o1), at(s + w, o2)]);
    if (pattern === 'cross') for (let s = 0; s + w <= len + 1e-9; s += sp) hatch.push([at(s + w, o1), at(s, o2)]);
    if (pattern === 'ticks') for (let s = sp / 2; s < len; s += sp) hatch.push([at(s - w * 0.2, (o1 + o2) / 2), at(s + w * 0.2, (o1 + o2) / 2)]);
    return { outline, hatch, outer: e2 };
  }

  // Parallel offset of a polyline (left of travel when d > 0), corners by averaged normals
  function offset(pts, d) {
    if (!d || pts.length < 2) return pts.map((p) => ({ x: p.x, y: p.y }));
    const n = [];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, L = Math.hypot(dx, dy) || 1;
      n.push({ x: -dy / L, y: dx / L });
    }
    return pts.map((p, i) => {
      const a = n[Math.max(0, i - 1)], b = n[Math.min(n.length - 1, i)];
      let x = a.x + b.x, y = a.y + b.y;
      const L = Math.hypot(x, y) || 1;
      x /= L; y /= L;
      const cos = Math.max(0.35, x * b.x + y * b.y); // keep sharp corners from shooting out
      return { x: p.x + (x * d) / cos, y: p.y + (y * d) / cos };
    });
  }

  // Text along the middle of a polyline, kept readable (never upside down)
  function midLabel(pts, text, h, side) {
    const len = Geom.length(pts);
    const m = Geom.pointAt(pts, len / 2);
    const a = Geom.pointAt(pts, Math.max(0, len / 2 - Math.min(1, len / 4)));
    const b = Geom.pointAt(pts, Math.min(len, len / 2 + Math.min(1, len / 4)));
    let ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    let nx = -(b.y - a.y), ny = b.x - a.x;
    const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    if (ang > 90 || ang < -90) ang += ang > 0 ? -180 : 180;
    // side: +1 left of travel, -1 right of travel; a flipped text keeps its side
    const d = side * h * 1.1;
    return { x: m.x + nx * d, y: m.y + ny * d, h, rot: ang, text };
  }

  function intervalsWithCount(iv, k) {
    // parts of the line covered by at least k intervals
    const ev = [];
    for (const [a, b] of iv) { if (b - a > 1e-9) { ev.push([a, 1]); ev.push([b, -1]); } }
    ev.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const out = [];
    let c = 0, start = null;
    for (const [x, d] of ev) {
      const before = c;
      c += d;
      if (before < k && c >= k) start = x;
      if (before >= k && c < k && start !== null) { if (x - start > 0.05) out.push([start, x]); start = null; }
    }
    return out;
  }
  function minus(a, cover) { // [s,e] minus union(cover)
    const u = MB.union(cover);
    const out = [];
    let s = a[0];
    for (const [x, y] of u) {
      if (y <= s || x >= a[1]) continue;
      if (x > s) out.push([s, Math.min(x, a[1])]);
      s = Math.max(s, y);
    }
    if (s < a[1]) out.push([s, a[1]]);
    return out.filter((x) => x[1] - x[0] > 0.05);
  }

  const shortDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${m[3]}-${m[2]}-${m[1].slice(2)}` : (d || ''); };
  const refOf = (e) => ['MB ' + (e.mb || '?'), e.page, e.item].filter((x) => x !== '' && x !== null && x !== undefined).join('/');

  /**
   * @param base     linked base (lines with pts, junctions)
   * @param res      ML.MB.evaluate result
   * @param opts     { bills: array|null (null = all), textH (m), roadOffset (m), labels, jnLabels, byBill, background: [{layer, pts}] }
   */
  function build(base, res, opts = {}) {
    const o = Object.assign({ bills: null, textH: 1.5, roadOffset: 2, minBand: 1.5, roadByType: true, labels: true, jnLabels: true, byBill: false, background: null, current: null }, opts);
    const want = o.bills ? new Set(o.bills) : null;
    const layers = new Map();
    const layer = (name, def) => {
      if (!layers.has(name)) layers.set(name, Object.assign({ name, polys: [], texts: [], fills: [] }, def || LAYERS[name] || LAYERS.MB_LABELS));
      return layers.get(name);
    };
    const lineMap = new Map(base.lines.filter((l) => l.pts && l.pts.length).map((l) => [l.no, l]));
    const measureLen = (l) => (l.designLen > 0 ? l.designLen : l.geomLen);
    const geomPiece = (no, a, b) => {
      const l = lineMap.get(no);
      if (!l) return null;
      const k = l.geomLen / (measureLen(l) || 1);
      return Geom.substring(l.pts, a * k, b * k);
    };

    if (o.background && o.background.length) { const L = layer('BG'); for (const b of o.background) L.polys.push(b.pts); }
    const D = layer('DESIGN'), DL = layer('DESIGN_LABELS');
    for (const l of lineMap.values()) {
      D.polys.push(l.pts);
      if (o.jnLabels && l.geomLen > o.textH * 4) DL.texts.push(midLabel(l.pts, l.no, o.textH * 0.8, -1));
    }
    if (o.jnLabels) for (const j of base.junctions) if (j.found && j.x !== null) DL.texts.push({ x: j.x + o.textH * 0.5, y: j.y + o.textH * 0.5, h: o.textH * 0.8, rot: 0, text: j.no });

    const used = res.entries.filter((e) => e.status !== 'error' && (!want || want.has(e.bill || '(बिल नहीं)')));
    const pipeIv = new Map(), roadIv = new Map(), allPipeIv = new Map();
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    for (const e of res.entries) if (e.status !== 'error' && e.type === 'PIPE') for (const pc of e.pieces) push(allPipeIv, pc.line, [pc.a, pc.b]);
    const LB = layer('MB_LABELS');
    const roadKinds = new Map();
    for (const e of used) {
      const isPipe = e.type === 'PIPE';
      const kind = isPipe ? null : MB.roadKind(e.roadType);
      const prev = o.current !== null && (e.bill || MB.NOBILL) !== o.current;
      let base, def;
      if (prev) { base = isPipe ? 'MB_PIPE_PREV' : 'MB_ROAD_PREV'; def = LAYERS[base]; }
      else if (isPipe) { base = 'MB_PIPE_LAID'; def = LAYERS.MB_PIPE_LAID; }
      else if (o.roadByType) {
        base = `MB_ROAD_${kind.key}`;
        def = Object.assign({}, ROAD_STYLE[kind.key], { title: `सड़क मरम्मत: ${kind.title}`, en: `Road restoration: ${kind.en}`, kind: kind.key });
        roadKinds.set(kind.key, def);
      } else { base = 'MB_ROAD_REST'; def = Object.assign({}, LAYERS.MB_ROAD_REST, { pattern: 'none' }); }
      const lname = o.byBill && e.bill && !prev ? `${base}_${e.bill.replace(/[^A-Za-z0-9_-]+/g, '_')}` : base;
      const L = layer(lname, def);
      e.pieces.forEach((pc, k) => {
        const g = geomPiece(pc.line, pc.a, pc.b);
        if (!g || g.length < 2) return;
        let labelPts = g;
        if (isPipe) L.polys.push(g);
        else {
          const w = Math.max(e.width || 0, o.minBand);
          const band = roadBand(g, o.roadOffset, o.roadOffset + w, def.pattern);
          L.polys.push(band.outline, ...band.hatch);
          L.fills.push(band.outline);
          labelPts = band.outer;
        }
        push(isPipe ? pipeIv : roadIv, pc.line, [pc.a, pc.b]);
        if (o.labels && k === 0 && !prev) {
          const t = isPipe
            ? `${refOf(e)} ${(e.measured ?? 0).toFixed(1)}m ${shortDate(e.date)}`.trim()
            : `${refOf(e)} ${e.roadType || 'ROAD'} ${(e.measured ?? 0).toFixed(1)}m${e.width ? ' x ' + e.width + 'm' : ''}`;
          LB.texts.push(midLabel(labelPts, t, o.textH, isPipe ? 1 : -1));
        }
      });
    }

    // warnings: double measure (pipe covered twice), road with no pipe under it, over-measured lines
    const W = layer('MB_WARNING');
    let dbl = 0, roadNoPipe = 0, over = 0;
    for (const [no, iv] of pipeIv) {
      for (const [a, b] of intervalsWithCount(iv, 2)) { const g = geomPiece(no, a, b); if (g) { W.polys.push(offset(g, o.roadOffset)); dbl += b - a; } }
    }
    for (const [no, iv] of roadIv) {
      const laid = allPipeIv.get(no) || [];
      for (const a of iv) for (const [x, y] of minus(a, laid)) { const g = geomPiece(no, x, y); if (g) { W.polys.push(offset(g, -o.roadOffset / 2)); roadNoPipe += y - x; } }
    }
    for (const s of res.lines.values()) {
      if (!s.over) continue;
      const l = lineMap.get(s.no);
      if (!l) continue;
      W.polys.push(offset(l.pts, o.roadOffset * 2));
      W.texts.push(midLabel(l.pts, `${s.no}: ${s.pipePaid.toFixed(1)}m > ${s.len.toFixed(1)}m`, o.textH, 1));
      over++;
    }

    // bounds of everything drawn
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const L of layers.values()) for (const p of L.polys) for (const q of p) { if (q.x < x0) x0 = q.x; if (q.y < y0) y0 = q.y; if (q.x > x1) x1 = q.x; if (q.y > y1) y1 = q.y; }

    // summary of what is drawn (only the chosen bills)
    let laid = 0, road = 0, area = 0;
    const byDia = {}, byRoad = {};
    for (const e of used) {
      if (e.type === 'PIPE') { laid += e.measured || 0; for (const pc of e.pieces) { const d = e.dia || (lineMap.get(pc.line) || {}).dia || '?'; byDia[d] = (byDia[d] || 0) + pc.paid; } }
      else { road += e.measured || 0; area += e.area || 0; const t = MB.roadKind(e.roadType).title; const r = byRoad[t] || (byRoad[t] = { len: 0, area: 0 }); r.len += e.measured || 0; r.area += e.area || 0; }
    }
    const design = [...lineMap.values()].reduce((s, l) => s + measureLen(l), 0);
    let laidUnion = 0;
    for (const [no, iv] of pipeIv) { const l = lineMap.get(no); laidUnion += Math.min(MB.union(iv).reduce((s, x) => s + x[1] - x[0], 0), measureLen(l)); }
    return {
      layers, bounds: { x0, y0, x1, y1 }, roadKinds,
      summary: { design, laidUnion, laidPaid: laid, road, area, byDia, byRoad, entries: used.length, bills: want ? [...want] : null, dbl, roadNoPipe, over },
      opts: o
    };
  }

  return { build, offset, midLabel, intervalsWithCount, minus, roadBand, frameAt, LAYERS, ROAD_STYLE };
});
