/**
 * MaapLekh — Base builder (पड़ाव 1): ties the drawing's network (WaterLite parser output) to Line Nos and
 * Junction Nos, from the drawing's own label texts and, when given, the designer's pipe and junction tables.
 *
 * Every line of the base gets: its Line No, From / To junction, the polyline oriented From -> To (chainage 0 at
 * From), design length (table) and drawing length, how it was matched, and its problems.
 */
(function (root, factory) {
  const Geom = (root.ML && root.ML.Geom) || (typeof require === 'function' ? require('./geom.js') : null);
  const Tables = (root.ML && root.ML.Tables) || (typeof require === 'function' ? require('./tables.js') : null);
  const Road = (root.ML && root.ML.Road) || (typeof require === 'function' ? require('./road_extract.js') : null);
  const Dxf = (root.WL && root.WL.DxfParser) || (typeof require === 'function' ? require('../vendor/waterlite/src/io/dxf_parser.js') : null);
  const api = factory(Geom, Tables, Road, Dxf);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Linker = api;
})(typeof self !== 'undefined' ? self : this, function (Geom, Tables, Road, Dxf) {
  'use strict';
  const { normLabel } = Tables;

  const DEFAULTS = { textRadius: null, jnTol: 1.0, lenTolPct: 2 }; // textRadius null = from the drawing

  // ---------- small helpers ----------
  function makeGraph(net) {
    const nodes = new Map(), links = new Map(), adj = new Map();
    for (const n of net.nodes) { nodes.set(n.id, n); adj.set(n.id, []); }
    for (const l of net.links) {
      links.set(l.id, l);
      if (!adj.has(l.from)) adj.set(l.from, []);
      if (!adj.has(l.to)) adj.set(l.to, []);
      adj.get(l.from).push({ link: l.id, other: l.to });
      adj.get(l.to).push({ link: l.id, other: l.from });
    }
    return { nodes, links, adj };
  }

  function linkLen(l) { return Geom.length(l.pts); }

  // Links in walking order a -> b, returned as one polyline oriented a -> b.
  function chainPolyline(g, startNode, linkIds) {
    const parts = [];
    let at = startNode;
    for (const id of linkIds) {
      const l = g.links.get(id);
      if (l.from === at) { parts.push(l.pts); at = l.to; } else { parts.push(Geom.reversed(l.pts)); at = l.from; }
    }
    return { pts: Geom.concat(parts), end: at };
  }

  // Dijkstra by drawing length; returns { links:[ids in order], length } or null.
  function shortestPath(g, a, b, maxLen) {
    if (a === b) return null;
    const dist = new Map([[a, 0]]), prev = new Map();
    const heap = [[0, a]];
    const push = (it) => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [d, u] = pop();
      if (d > (dist.get(u) ?? Infinity)) continue;
      if (u === b) break;
      if (maxLen && d > maxLen) break;
      for (const e of g.adj.get(u) || []) {
        const nd = d + linkLen(g.links.get(e.link));
        if (nd < (dist.get(e.other) ?? Infinity)) { dist.set(e.other, nd); prev.set(e.other, { node: u, link: e.link }); push([nd, e.other]); }
      }
    }
    if (!prev.has(b)) return null;
    const ids = [];
    let at = b;
    while (at !== a) { const p = prev.get(at); ids.push(p.link); at = p.node; }
    ids.reverse();
    return { links: ids, length: dist.get(b) };
  }

  // Greedy one-to-one pairing by ascending distance.
  function pairGreedy(pairs) {
    pairs.sort((p, q) => p.d - q.d);
    const usedA = new Set(), usedB = new Set(), out = [];
    for (const p of pairs) {
      if (usedA.has(p.a) || usedB.has(p.b)) continue;
      usedA.add(p.a); usedB.add(p.b); out.push(p);
    }
    return out;
  }

  // ---------- label texts of the drawing ----------
  // Returns { jn: [{label,x,y}], pipe: [{label,x,y}] } in network (scaled) coordinates.
  function collectLabelTexts(parsed, unitScale, known) {
    const jn = [], pipe = [], len = [], dia = [];
    const texts = (parsed && parsed.raw && parsed.raw.texts) || [];
    for (const t of texts) {
      const raw = String(t.text || '').trim();
      if (!raw) continue;
      const x = t.x * unitScale, y = t.y * unitScale;
      const tokens = [raw].concat(raw.split(/[\s,;/|]+/).filter((s) => s && s !== raw));
      let done = false;
      for (const tok of tokens) {
        const nl = normLabel(tok);
        if (!nl) continue;
        if (known.pipes.has(nl)) { pipe.push({ label: nl, x, y }); done = true; break; }
        if (known.jns.has(nl)) { jn.push({ label: nl, x, y }); done = true; break; }
      }
      if (done) continue;
      for (const tok of [raw].concat(tokens.slice(1))) {
        const c = Dxf.classifyTextLine(tok, t.layer || '');
        if (!c) continue;
        if (c.kind === 'pipeLabel') { pipe.push({ label: normLabel(c.value), x, y }); break; }
        if (c.kind === 'nodeLabel') { jn.push({ label: normLabel(c.value), x, y }); break; }
        if (c.kind === 'length') { len.push({ value: c.value, x, y }); break; }
        if (c.kind === 'dia') { dia.push({ value: c.value, material: c.material || '', x, y }); break; }
      }
    }
    return { jn, pipe, len, dia };
  }

  // ---------- pipe layers from the labels (excluding flanking parallel road edges) ----------
  function guessPipeLayers(parsed, minShare = 0.08) {
    const raw = (parsed && parsed.raw) || {};
    const labels = (raw.texts || []).filter((t) => { const c = Dxf.classifyTextLine(String(t.text || '').trim(), t.layer || ''); return c && c.kind === 'pipeLabel'; });
    if (labels.length < 5) return null;
    const scale = Number(parsed && parsed.suggestedScale) || 1;
    const layerInfo = Road ? Road.analyzeLayers(raw.lines || [], raw.points || [], { minDist: 0.4 / scale, maxDist: 15 / scale, circleTol: 0.7 / scale }) : new Map();
    const roadEdgeLayers = new Set([...layerInfo.entries()].filter(([, v]) => v.isRoadEdge).map(([k]) => k));

    const segs = [];
    for (const l of raw.lines || []) for (let i = 1; i < (l.pts || []).length; i++) segs.push([l.pts[i - 1].x, l.pts[i - 1].y, l.pts[i].x, l.pts[i].y, l.layer]);
    if (!segs.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const g of segs) { x0 = Math.min(x0, g[0], g[2]); y0 = Math.min(y0, g[1], g[3]); x1 = Math.max(x1, g[0], g[2]); y1 = Math.max(y1, g[1], g[3]); }
    const cell = Math.max((x1 - x0), (y1 - y0), 1) / 300;
    const grid = new Map();
    const key = (i, j) => i * 100003 + j;
    segs.forEach((g, n) => {
      const i0 = Math.floor((Math.min(g[0], g[2]) - x0) / cell), i1 = Math.floor((Math.max(g[0], g[2]) - x0) / cell);
      const j0 = Math.floor((Math.min(g[1], g[3]) - y0) / cell), j1 = Math.floor((Math.max(g[1], g[3]) - y0) / cell);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return; // a very long stroke (frame): not a pipe label's neighbour
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
    });
    const votes = new Map();
    for (const t of labels) {
      const ci = Math.floor((t.x - x0) / cell), cj = Math.floor((t.y - y0) / cell);
      let best = null, bd = Infinity, fallback = null, fbd = Infinity;
      for (let r = 0; r <= 4 && !best; r++) {
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          for (const n of grid.get(key(i, j)) || []) {
            const g = segs[n], dx = g[2] - g[0], dy = g[3] - g[1], L2 = dx * dx + dy * dy;
            let u = L2 > 0 ? ((t.x - g[0]) * dx + (t.y - g[1]) * dy) / L2 : 0; u = Math.max(0, Math.min(1, u));
            const d = Math.hypot(t.x - g[0] - u * dx, t.y - g[1] - u * dy);
            if (roadEdgeLayers.has(g[4])) { if (d < fbd) { fbd = d; fallback = g[4]; } }
            else if (d < bd) { bd = d; best = g[4]; }
          }
        }
      }
      const win = best !== null ? best : fallback;
      if (win !== null) votes.set(win, (votes.get(win) || 0) + 1);
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((x, y) => x + y[1], 0) || 1;
    const pickSet = new Set(ranked.filter(([nm, c]) => !roadEdgeLayers.has(nm) && c / total >= minShare).map(([nm]) => nm));
    for (const [nm, info] of layerInfo) {
      if (!roadEdgeLayers.has(nm) && info.circleHitRatio >= 0.5 && info.total >= 4) pickSet.add(nm);
    }
    if (!pickSet.size) {
      for (const [nm, c] of ranked) if (c / total >= minShare) pickSet.add(nm);
    }
    return { ranked, pick: [...pickSet], roadEdgeLayers: [...roadEdgeLayers], layerInfo, labels: labels.length };
  }

  // ---------- main ----------
  /**
   * @param {object} args
   *   parsed     : parseDXF / parsePDF result (for the label texts)
   *   network    : buildNetworkFromDXF result (nodes, links with pts)
   *   unitScale  : the scale used for the network (default parsed.suggestedScale)
   *   pipes      : optional pipe table rows  [{no, from, to, length, dia, material}]
   *   junctions  : optional junction table rows [{no, x, y, gl}]
   *   opts       : { textRadius, jnTol, lenTolPct }
   */
  function buildBase({ parsed, network, unitScale, pipes = null, junctions = null, opts = {} }) {
    const o = Object.assign({}, DEFAULTS, opts);
    const g = makeGraph(network);
    const scale = Number(unitScale) || (parsed && parsed.suggestedScale) || 1;
    const issues = [];
    const issue = (level, code, msg, extra = {}) => issues.push(Object.assign({ level, code, msg }, extra));

    const known = {
      pipes: new Set((pipes || []).map((p) => p.no)),
      jns: new Set([...(junctions || []).map((j) => j.no), ...(pipes || []).flatMap((p) => [p.from, p.to])])
    };
    const texts = collectLabelTexts(parsed, scale, known);

    // Real junctions: T/cross/end nodes (deg != 2) or nodes with an explicit drawing marker (PDF circle / block point)
    const circleNodes = new Set();
    {
      const rawPts = (parsed && parsed.raw && parsed.raw.points) || [];
      if (rawPts.length) {
        const cTol = Math.max(1.5, o.jnTol);
        const ptGrid = new Map();
        const pk = (ix, iy) => `${ix},${iy}`;
        for (const p of rawPts) {
          const px = p.x * scale, py = p.y * scale;
          const k = pk(Math.floor(px / cTol), Math.floor(py / cTol));
          let arr = ptGrid.get(k);
          if (!arr) { arr = []; ptGrid.set(k, arr); }
          arr.push({ x: px, y: py });
        }
        for (const n of g.nodes.values()) {
          const gx = Math.floor(n.x / cTol), gy = Math.floor(n.y / cTol);
          let hit = false;
          for (let ix = gx - 1; ix <= gx + 1 && !hit; ix++) {
            for (let iy = gy - 1; iy <= gy + 1 && !hit; iy++) {
              const arr = ptGrid.get(pk(ix, iy));
              if (!arr) continue;
              for (let pi = 0; pi < arr.length; pi++) {
                const p = arr[pi];
                if (Math.hypot(p.x - n.x, p.y - n.y) <= cTol) { hit = true; break; }
              }
            }
          }
          if (hit) circleNodes.add(n.id);
        }
      }
    }
    const isRealJnNode = (nid) => (g.adj.get(nid) || []).length !== 2 || circleNodes.has(nid);

    // Label search radius: 3 x the usual gap between a junction label and its junction (drawing units -> m)
    if (!(o.textRadius > 0)) {
      const ds = [];
      const allNodes = [...g.nodes.values()], realNodes = allNodes.filter((n) => isRealJnNode(n.id));
      const nodesArr = realNodes.length >= 5 ? realNodes : allNodes;
      for (const t of texts.jn.slice(0, 600)) {
        let bd = Infinity;
        for (const n of nodesArr) { const d = Math.hypot(n.x - t.x, n.y - t.y); if (d < bd) bd = d; }
        ds.push(bd);
      }
      ds.sort((a, b) => a - b);
      o.textRadius = ds.length >= 5 ? Math.min(50, Math.max(3, ds[ds.length >> 1] * 3)) : 10;
    }

    // --- 1. Junction labels -> nodes ---
    const nodeLabel = new Map(), labelNode = new Map(), jnSource = new Map(), jnText = new Map();
    {
      const pairs = [];
      texts.jn.forEach((t, i) => {
        for (const n of g.nodes.values()) {
          const d = Math.hypot(n.x - t.x, n.y - t.y);
          if (d <= o.textRadius) pairs.push({ a: i, b: n.id, d: d + (isRealJnNode(n.id) ? 0 : o.textRadius), rawD: d });
        }
      });
      // a label written twice (two texts) must not take two nodes: keep its nearest pairing only
      const byLabel = new Map();
      for (const p of pairGreedy(pairs)) {
        const lab = texts.jn[p.a].label;
        const prevP = byLabel.get(lab);
        if (prevP && prevP.b !== p.b) {
          const n1 = g.nodes.get(prevP.b), n2 = g.nodes.get(p.b);
          issue('warn', 'dup_jn_label', `Junction ${lab} drawing में दो जगह लिखा है — पास वाला लिया`, { jn: lab, x: n2.x, y: n2.y });
          if (p.rawD >= prevP.rawD) continue;
          nodeLabel.delete(prevP.b);
          void n1;
        }
        byLabel.set(lab, p);
        nodeLabel.set(p.b, lab); labelNode.set(lab, p.b); jnSource.set(lab, 'text');
        jnText.set(lab, texts.jn[p.a]);
      }
    }
    // Junction table coordinates
    const jnRows = new Map();
    if (junctions) {
      const seen = new Set();
      for (const j of junctions) {
        if (seen.has(j.no)) { issue('error', 'dup_jn_row', `Junction table में ${j.no} दो बार है`, { jn: j.no }); continue; }
        seen.add(j.no); jnRows.set(j.no, j);
        if (j.x === null || j.y === null) continue;
        let best = null, bd = Infinity;
        for (const n of g.nodes.values()) { const d = Math.hypot(n.x - j.x, n.y - j.y); if (d < bd) { bd = d; best = n; } }
        if (!best || bd > o.jnTol) {
          if (!labelNode.has(j.no)) issue('warn', 'jn_coord_far', `Junction ${j.no}: table के X,Y पर drawing में कोई junction नहीं (सबसे पास ${bd.toFixed(2)} m)`, { jn: j.no, x: j.x, y: j.y });
          continue;
        }
        const hasLab = labelNode.get(j.no);
        const nodeHas = nodeLabel.get(best.id);
        if (hasLab && hasLab !== best.id) {
          const n = g.nodes.get(hasLab);
          issue('warn', 'jn_coord_conflict', `Junction ${j.no}: drawing का label और table के X,Y अलग जगह (${Math.hypot(n.x - j.x, n.y - j.y).toFixed(1)} m) — X,Y वाला लिया`, { jn: j.no, x: j.x, y: j.y });
          nodeLabel.delete(hasLab);
        }
        if (nodeHas && nodeHas !== j.no) {
          issue('warn', 'jn_coord_conflict', `Junction ${j.no} के X,Y पर drawing में ${nodeHas} लिखा है — table वाला लिया`, { jn: j.no, x: j.x, y: j.y });
          labelNode.delete(nodeHas);
        }
        nodeLabel.set(best.id, j.no); labelNode.set(j.no, best.id); jnSource.set(j.no, hasLab === best.id ? 'text+xy' : 'xy');
      }
    }

    // --- 2. Pipe labels -> whole junction-to-junction segments ---
    // A segment runs between stop nodes (a labelled junction, an end, or a branch); bends and breaks inside stay in it.
    const isStopNode = (nid) => nodeLabel.has(nid) || (g.adj.get(nid) || []).length !== 2;
    const segments = [], segOfLink = new Map();
    for (const id of g.links.keys()) {
      if (segOfLink.has(id)) continue;
      const l = g.links.get(id);
      const ids = [id], used = new Set([id]);
      const walk = (from, front) => {
        let at = from;
        for (;;) {
          if (isStopNode(at)) return at;
          const nx = (g.adj.get(at) || []).find((e) => !used.has(e.link));
          if (!nx) return at;
          used.add(nx.link);
          if (front) ids.unshift(nx.link); else ids.push(nx.link);
          at = nx.other;
        }
      };
      const b = walk(l.to, false), a = walk(l.from, true);
      const seg = { id: segments.length, ids, a, b, len: ids.reduce((sum, i) => sum + linkLen(g.links.get(i)), 0) };
      ids.forEach((i) => segOfLink.set(i, seg));
      segments.push(seg);
    }
    // Each pipe label's written length (L-..m) and dia (D-..) from the texts beside it
    const bundleWith = (list) => {
      const pairs = [];
      texts.pipe.forEach((t, i) => list.forEach((v, j) => { const d = Math.hypot(v.x - t.x, v.y - t.y); if (d <= o.textRadius) pairs.push({ a: i, b: j, d }); }));
      const out = new Map();
      for (const p of pairGreedy(pairs)) out.set(p.a, list[p.b]);
      return out;
    };
    const lenOf = bundleWith(texts.len), diaOf = bundleWith(texts.dia);
    // Score = distance (share of the radius) + mismatch of the written length with the segment length
    const linkLabel = new Map();
    const segLabel = new Map();
    {
      const pairs = [];
      texts.pipe.forEach((t, i) => {
        const best = new Map();
        for (const l of g.links.values()) {
          const r = Geom.distToPolyline(t.x, t.y, l.pts);
          if (r.dist > o.textRadius) continue;
          const seg = segOfLink.get(l.id);
          if (!best.has(seg.id) || r.dist < best.get(seg.id)) best.set(seg.id, r.dist);
        }
        const L = lenOf.has(i) ? lenOf.get(i).value : null;
        for (const [sid, d] of best) {
          const seg = segments[sid];
          const mis = L ? Math.min(1, Math.abs(seg.len - L) / Math.max(L, 1e-6)) : 0;
          pairs.push({ a: i, b: sid, d: d / o.textRadius + 2 * mis });
        }
      });
      for (const p of pairGreedy(pairs)) segLabel.set(p.b, p.a);
    }
    const chainsByLabel = new Map();
    for (const [sid, ti] of segLabel) {
      const seg = segments[sid];
      const lab = texts.pipe[ti].label;
      const c = { ids: seg.ids, a: seg.a, b: seg.b, label: lab, ti, L: lenOf.has(ti) ? lenOf.get(ti).value : null, dia: diaOf.has(ti) ? diaOf.get(ti).value : null, material: diaOf.has(ti) ? diaOf.get(ti).material : '' };
      seg.ids.forEach((id) => linkLabel.set(id, lab));
      if (chainsByLabel.has(lab)) {
        issue('warn', 'dup_pipe_label', `Line ${lab} drawing में दो अलग जगह लिखा है`, { line: lab });
        chainsByLabel.get(lab).push(c);
      } else chainsByLabel.set(lab, [c]);
    }
    const moved = [];
    // A labelled segment shorter than its written length: carry it on through an unlabelled branch point into the
    // free segment beside it, while that brings the length nearer the written one (a stub or symbol split the pipe).
    {
      const segAt = new Map();
      for (const sg of segments) for (const nid of [sg.a, sg.b]) { if (!segAt.has(nid)) segAt.set(nid, []); segAt.get(nid).push(sg); }
      const taken = new Set(segLabel.keys());
      for (const list of chainsByLabel.values()) {
        for (const c of list) {
          if (!c.L) continue;
          c.ids = c.ids.slice();
          let len = c.ids.reduce((sum, i) => sum + linkLen(g.links.get(i)), 0);
          for (let guard = 0; guard < 6; guard++) {
            if (Math.abs(len - c.L) <= Math.max(0.5, c.L * o.lenTolPct / 100)) break;
            let best = null;
            for (const end of ['a', 'b']) {
              const nid = c[end];
              // a junction label may have landed on a break in a short pipe: then it moves to the far end
              const lab = nodeLabel.get(nid);
              if (lab && ((g.adj.get(nid) || []).length !== 2 || !jnText.has(lab) || jnSource.get(lab) !== 'text')) continue;
              for (const sg of segAt.get(nid) || []) {
                if (taken.has(sg.id) || sg.a === sg.b) continue;
                const farN = sg.a === nid ? sg.b : sg.a;
                if (lab) {
                  const t = jnText.get(lab), fn = g.nodes.get(farN);
                  const maxR = isRealJnNode(farN) ? o.textRadius * 1.15 : o.textRadius;
                  if (nodeLabel.has(farN) || Math.hypot(fn.x - t.x, fn.y - t.y) > maxR) continue;
                }
                const err = Math.abs(len + sg.len - c.L);
                if (err < Math.abs(len - c.L) - 1e-9 && (!best || err < best.err)) best = { end, sg, err, lab, farN };
              }
            }
            if (!best) break;
            const sg = best.sg, nid = c[best.end];
            const ids = sg.a === nid ? sg.ids : sg.ids.slice().reverse();
            const far = sg.a === nid ? sg.b : sg.a;
            if (best.lab) {
              nodeLabel.delete(nid); nodeLabel.set(far, best.lab); labelNode.set(best.lab, far);
              moved.push(best.lab);
            }
            if (best.end === 'b') { c.ids = c.ids.concat(ids); c.b = far; } else { c.ids = ids.slice().reverse().concat(c.ids); c.a = far; }
            taken.add(sg.id);
            sg.ids.forEach((id) => linkLabel.set(id, c.label));
            len += sg.len;
            c.extended = (c.extended || 0) + 1;
          }
        }
      }
    }
    // A labelled line much longer than its written length ran past a junction whose label sits on another point
    // (dense drawings): cut it at an inner point where the length matches, keeping the part next to the label.
    let trimmed = 0;
    for (const list of chainsByLabel.values()) {
      for (const c of list) {
        if (!c.L || c.ids.length < 2) continue;
        const lens = c.ids.map((i) => linkLen(g.links.get(i)));
        const tot = lens.reduce((x, y) => x + y, 0);
        if (tot <= c.L * 1.15 + 1) continue;
        const t = texts.pipe[c.ti];
        // nodes along the chain from a
        const nodes = [c.a];
        for (const id of c.ids) { const l = g.links.get(id); nodes.push(l.from === nodes[nodes.length - 1] ? l.to : l.from); }
        let best = null, run = 0;
        for (let k = 1; k < c.ids.length; k++) {
          run += lens[k - 1];
          for (const [part, len] of [[c.ids.slice(0, k), run], [c.ids.slice(k), tot - run]]) {
            const err = Math.abs(len - c.L);
            if (err > Math.max(1, c.L * 0.1)) continue;
            const d = Math.min(...part.map((i) => Geom.distToPolyline(t.x, t.y, g.links.get(i).pts).dist));
            const score = err / c.L + d / o.textRadius;
            if (!best || score < best.score) best = { score, part, head: part[0] === c.ids[0], k };
          }
        }
        if (!best) continue;
        for (const id of c.ids) if (!best.part.includes(id)) linkLabel.delete(id);
        if (best.head) { c.b = nodes[best.k]; } else { c.a = nodes[best.k]; }
        c.ids = best.part;
        trimmed++;
      }
    }
    if (trimmed) issue('info', 'trimmed', `${trimmed} lines को उनकी लिखी लंबाई पर काटा गया (बीच के junction का label दूसरी जगह था)`, {});
    if (moved.length) issue('info', 'jn_moved', `${moved.length} junction labels pipe के बीच के बिंदु से असली सिरे पर लगाए गए (लिखी लंबाई के अनुसार): ${moved.slice(0, 10).join(', ')}${moved.length > 10 ? ' …' : ''}`, {});
    {
      const placed = new Set(segLabel.values());
      const lost = [...new Set(texts.pipe.filter((t, i) => !placed.has(i) && !chainsByLabel.has(t.label)).map((t) => t.label))];
      if (lost.length) issue('warn', 'label_unplaced', `${lost.length} pipe labels को अपनी line नहीं मिली (जैसे ${lost.slice(0, 8).join(', ')}) — शायद उस line के बीच का junction label drawing में नहीं`, {});
    }
    // order chain link ids from end a -> end b
    function orderedChain(c, startNode) {
      // ids are already in walking order from c.a to c.b
      if (startNode === c.a) return { start: c.a, ids: c.ids.slice() };
      return { start: c.b, ids: c.ids.slice().reverse() };
    }

    // --- 3. Lines ---
    const lines = [];
    const claimed = new Map(); // linkId -> line no
    const jnName = (nid) => nodeLabel.get(nid) || null;
    function addLine(rec, start, ids) {
      const { pts } = chainPolyline(g, start, ids);
      rec.pts = pts;
      rec.linkIds = ids;
      rec.geomLen = Geom.length(pts);
      for (const id of ids) {
        if (claimed.has(id) && claimed.get(id) !== rec.no) {
          rec.notes.push(`drawing का हिस्सा Line ${claimed.get(id)} के साथ साझा`);
          issue('error', 'overlap', `Line ${rec.no} और Line ${claimed.get(id)} drawing की एक ही line पर पड़ रही हैं`, { line: rec.no });
        } else claimed.set(id, rec.no);
      }
      lines.push(rec);
    }

    if (pipes && pipes.length) {
      const seen = new Set();
      for (const p of pipes) {
        if (seen.has(p.no)) { issue('error', 'dup_line_row', `Pipe table में Line ${p.no} दो बार है`, { line: p.no }); continue; }
        seen.add(p.no);
        const rec = { no: p.no, from: p.from, to: p.to, dia: p.dia, material: p.material, designLen: p.length, match: 'none', notes: [], pts: null, linkIds: [], geomLen: null };
        const cw = (chainsByLabel.get(p.no) || [])[0];
        if (cw && rec.designLen === null && cw.L) rec.designLen = cw.L;
        if (cw && rec.dia === null && cw.dia) rec.dia = cw.dia;
        const na = labelNode.get(p.from), nb = labelNode.get(p.to);
        const chains = chainsByLabel.get(p.no) || [];
        let done = false;
        // (a) label in the drawing, ends agreeing with From / To
        for (const c of chains) {
          const ends = [jnName(c.a), jnName(c.b)];
          if ((ends[0] === p.from && ends[1] === p.to) || (ends[0] === p.to && ends[1] === p.from)) {
            const oc = orderedChain(c, labelNode.get(p.from));
            rec.match = 'label'; addLine(rec, oc.start, oc.ids); done = true; break;
          }
        }
        // (b) From / To junctions known: path along the network
        if (!done && na && nb) {
          const maxLen = p.length ? p.length * 3 + 50 : null;
          const sp = shortestPath(g, na, nb, maxLen);
          if (sp) {
            rec.match = 'junctions';
            const others = [...new Set(sp.links.map((id) => linkLabel.get(id)).filter((x) => x && x !== p.no))];
            if (others.length) rec.notes.push(`रास्ता दूसरी line(s) के label से होकर: ${others.join(', ')}`);
            if (chains.length) rec.notes.push('drawing में label है पर उसके सिरे From/To से नहीं मिलते — junctions वाला रास्ता लिया');
            addLine(rec, na, sp.links); done = true;
          }
        }
        // (c) only the label: take its chain, direction from whichever end is known
        if (!done && chains.length === 1) {
          const c = chains[0];
          let start = c.a;
          if (na === c.b || nb === c.a) start = c.b;
          const oc = orderedChain(c, start);
          rec.match = 'label';
          rec.notes.push(`सिरे From/To से पक्के नहीं (drawing में: ${jnName(c.a) || '?'} – ${jnName(c.b) || '?'})`);
          addLine(rec, oc.start, oc.ids); done = true;
        }
        if (!done) {
          const why = [];
          if (!na) why.push(`${p.from} drawing में नहीं मिला`);
          if (!nb) why.push(`${p.to} drawing में नहीं मिला`);
          if (na && nb) why.push('दोनों junctions के बीच network में रास्ता नहीं');
          if (!chains.length) why.push('label drawing में नहीं');
          rec.notes.push(why.join('; '));
          issue('error', 'unlinked', `Line ${p.no} (${p.from} → ${p.to}) drawing से नहीं जुड़ी: ${why.join('; ')}`, { line: p.no });
          lines.push(rec);
        }
      }
    } else {
      // Drawing only: every labelled chain is a line; From / To = its end junction labels
      for (const [lab, chains] of chainsByLabel) {
        const c = chains[0];
        const rec = { no: lab, from: jnName(c.a), to: jnName(c.b), dia: c.dia, material: c.material || '', designLen: c.L, match: 'drawing', notes: [], pts: null, linkIds: [], geomLen: null };
        if (!rec.from || !rec.to) rec.notes.push('एक सिरे पर junction का label नहीं');
        addLine(rec, c.a, c.ids);
        if (!rec.from) rec.from = c.a;
        if (!rec.to) rec.to = c.b;
      }
    }

    // --- 4. Drawing links that no line took ---
    const free = [...g.links.keys()].filter((id) => !claimed.has(id));
    const unused = [];
    {
      const freeSet = new Set(free);
      const seenFree = new Set();
      for (const id of free) {
        if (seenFree.has(id)) continue;
        // chain free links between stop nodes
        const l = g.links.get(id);
        const ids = [id]; seenFree.add(id);
        const walk = (from, front) => {
          let at = from;
          for (;;) {
            if (isStopNode(at)) return at;
            const nx = (g.adj.get(at) || []).find((e) => freeSet.has(e.link) && !seenFree.has(e.link));
            if (!nx) return at;
            seenFree.add(nx.link);
            if (front) ids.unshift(nx.link); else ids.push(nx.link);
            at = nx.other;
          }
        };
        const b = walk(l.to, false), a = walk(l.from, true);
        const { pts } = chainPolyline(g, a, ids);
        unused.push({ linkIds: ids, from: jnName(a) || a, to: jnName(b) || b, pts, geomLen: Geom.length(pts) });
      }
    }
    if (!pipes || !pipes.length) {
      unused.forEach((u, i) => {
        const rtCounts = new Map();
        let wSum = 0, wLen = 0;
        for (const id of u.linkIds) {
          const gl = g.links.get(id);
          if (!gl) continue;
          const glLen = linkLen(gl);
          if (gl.roadType) rtCounts.set(gl.roadType, (rtCounts.get(gl.roadType) || 0) + glLen);
          if (gl.roadWidth > 0) { wSum += gl.roadWidth * glLen; wLen += glLen; }
        }
        let roadType = '';
        if (rtCounts.size) roadType = [...rtCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const roadWidth = wLen > 0 ? Math.round((wSum / wLen) * 100) / 100 : null;
        const notes = ['drawing में Line No नहीं लिखा — अस्थायी नंबर'];
        if (roadType || roadWidth) {
          const wStr = roadWidth ? ' (' + roadWidth.toFixed(1) + ' m)' : '';
          notes.push(`सड़क: ${roadType || 'अज्ञात'}${wStr}`);
        }
        const rec = { no: `X-${i + 1}`, from: u.from, to: u.to, dia: null, material: '', roadType, roadWidth, designLen: null, match: 'auto', notes, pts: null, linkIds: [], geomLen: null };
        addLine(rec, null, []);
        rec.pts = u.pts; rec.linkIds = u.linkIds; rec.geomLen = u.geomLen;
        u.linkIds.forEach((id) => claimed.set(id, rec.no));
        issue('warn', 'no_label', `Drawing की एक line पर Line No नहीं (${u.from} – ${u.to}, ${u.geomLen.toFixed(1)} m) — अस्थायी ${rec.no}`, { line: rec.no });
      });
    } else if (unused.length) {
      const tot = unused.reduce((s, u) => s + u.geomLen, 0);
      issue('info', 'unused', `Drawing की ${unused.length} lines (${tot.toFixed(1)} m) किसी table Line में नहीं गईं`, {});
    }

    // --- 5. Lengths, status ---
    for (const r of lines) {
      if (r.pts && r.designLen && r.geomLen) {
        const pct = ((r.geomLen - r.designLen) / r.designLen) * 100;
        r.lenDiffPct = pct;
        // a whole-number length (as drawings write them, "L-7m") is good to half a metre
        const roundTol = Number.isInteger(r.designLen) ? 0.5 : 0;
        if (Math.abs(pct) > o.lenTolPct && Math.abs(r.geomLen - r.designLen) > roundTol + 1e-9) {
          r.notes.push(`लंबाई: table ${r.designLen.toFixed(2)} m, drawing ${r.geomLen.toFixed(2)} m (${pct > 0 ? '+' : ''}${pct.toFixed(1)} %)`);
          issue('warn', 'len_diff', `Line ${r.no}: table ${r.designLen.toFixed(2)} m बनाम drawing ${r.geomLen.toFixed(2)} m (${pct > 0 ? '+' : ''}${pct.toFixed(1)} %)`, { line: r.no });
        }
      }
      r.status = !r.pts ? 'error' : (r.notes.length ? 'warn' : 'ok');
      if (r.match === 'auto') r.status = 'warn';
    }

    // --- 6. Junction list ---
    const jlist = [];
    const allJ = new Set([...labelNode.keys(), ...jnRows.keys()]);
    for (const no of allJ) {
      const nid = labelNode.get(no);
      const n = nid ? g.nodes.get(nid) : null;
      const row = jnRows.get(no);
      const hasTableGl = row && row.gl !== null && row.gl !== undefined;
      const hasNodeGl = !hasTableGl && n && n.gl !== null && n.gl !== undefined && n.glSource !== 'pipe-interp' && n._rawGl !== null;
      const rec = { no, x: n ? n.x : (row ? row.x : null), y: n ? n.y : (row ? row.y : null), gl: hasTableGl ? row.gl : (hasNodeGl ? n.gl : null), glSource: hasTableGl ? 'table' : (hasNodeGl ? 'drawing' : null), found: !!n, source: jnSource.get(no) || (row ? 'table' : 'text') };
      if (!n && row) issue('warn', 'jn_missing', `Junction ${no} (table) drawing में नहीं मिला`, { jn: no, x: row.x, y: row.y });
      jlist.push(rec);
    }
    if (pipes) {
      for (const p of pipes) for (const j of [p.from, p.to]) if (!allJ.has(j)) { allJ.add(j); jlist.push({ no: j, x: null, y: null, gl: null, found: false, source: 'pipe-table' }); }
    } else if (lines.some((l) => l.match === 'auto')) {
      // Survey / unlabelled drawing: ensure every endpoint junction of auto lines is in jlist so GLs & map pins attach
      for (const l of lines) {
        for (const nid of [l.from, l.to]) {
          if (!nid || allJ.has(nid)) continue;
          const n = g.nodes.get(nid);
          if (!n) continue;
          allJ.add(nid);
          const hasNodeGl = n.gl !== null && n.gl !== undefined && n.glSource !== 'pipe-interp' && n._rawGl !== null;
          jlist.push({ no: nid, x: n.x, y: n.y, gl: hasNodeGl ? n.gl : null, glSource: hasNodeGl ? 'drawing' : null, found: true, source: 'auto' });
        }
      }
    }

    // Automatic GL (Ground Level) assignment from drawing elevation texts via spatial grid
    const glTexts = Road ? Road.extractGlTexts(parsed, scale) : [];
    if (glTexts.length) {
      const textR = o.textRadius || 15;
      const glRadius = Math.max(8, Math.min(20, textR * 0.85));
      const glGrid = new Map();
      const gkKey = (ix, iy) => `${ix},${iy}`;
      for (let gi = 0; gi < glTexts.length; gi++) {
        const gt = glTexts[gi];
        const k = gkKey(Math.floor(gt.x / glRadius), Math.floor(gt.y / glRadius));
        let arr = glGrid.get(k);
        if (!arr) { arr = []; glGrid.set(k, arr); }
        arr.push(gi);
      }
      const glPairs = [];
      for (let ji = 0; ji < jlist.length; ji++) {
        const j = jlist[ji];
        if (!j.found || (j.gl !== null && j.gl !== undefined) || !Number.isFinite(j.x) || !Number.isFinite(j.y)) continue;
        const gx = Math.floor(j.x / glRadius), gy = Math.floor(j.y / glRadius);
        for (let ix = gx - 1; ix <= gx + 1; ix++) {
          for (let iy = gy - 1; iy <= gy + 1; iy++) {
            const arr = glGrid.get(gkKey(ix, iy));
            if (!arr) continue;
            for (let ai = 0; ai < arr.length; ai++) {
              const gi = arr[ai];
              const gt = glTexts[gi];
              if (Math.abs(gt.x - j.x) > glRadius || Math.abs(gt.y - j.y) > glRadius) continue;
              const d = Math.hypot(gt.x - j.x, gt.y - j.y);
              if (d <= glRadius) glPairs.push({ a: ji, b: gi, d: d + (gt.explicit ? 0 : glRadius * 0.5) });
            }
          }
        }
      }
      for (const p of pairGreedy(glPairs)) {
        jlist[p.a].gl = glTexts[p.b].value;
        jlist[p.a].glSource = 'drawing';
      }
    }

    const ok = lines.filter((l) => l.status === 'ok').length;
    const linked = lines.filter((l) => l.pts).length;
    const stats = {
      lines: lines.length, linked, ok,
      warn: lines.filter((l) => l.status === 'warn').length,
      error: lines.filter((l) => l.status === 'error').length,
      junctions: jlist.length, junctionsFound: jlist.filter((j) => j.found).length,
      glFound: jlist.filter((j) => j.gl !== null && j.gl !== undefined).length,
      drawingLinks: g.links.size, unusedLinks: unused.reduce((s, u) => s + u.linkIds.length, 0),
      byMatch: lines.reduce((m, l) => { m[l.match] = (m[l.match] || 0) + 1; return m; }, {}),
      mode: pipes && pipes.length ? 'table' : 'drawing'
    };
    // Scale hint: median of table length / drawing length over linked lines (PDFs come in points, not m)
    const ratios = lines.filter((l) => l.pts && l.designLen > 0 && l.geomLen > 0).map((l) => l.designLen / l.geomLen).sort((a, b) => a - b);
    if (ratios.length >= 3) {
      const med = ratios[Math.floor(ratios.length / 2)];
      const near = ratios.filter((r) => Math.abs(r / med - 1) < 0.03).length;
      if (near >= Math.max(3, ratios.length * 0.4)) stats.scaleHint = { ratio: med, agree: near, of: ratios.length };
    }
    const baseOut = { version: 1, lines, junctions: jlist, unused: pipes && pipes.length ? unused : [], issues, stats, opts: o, locked: false };
    checkJunctions(baseOut);
    return baseOut;
  }

  // Manual link (page clicks): give a line the chosen drawing pieces. The pieces may be broken (PDF strokes with gaps):
  // they are chained nearest end to nearest end and each gap is bridged with a straight piece. opts.fromJn / opts.toJn
  // (junction numbers clicked as ends) start / end the line at those junctions.
  function manualLink(base, network, lineNo, linkIds, opts = {}) {
    const g = makeGraph(network);
    const rec = base.lines.find((l) => l.no === lineNo);
    const pieces = [...new Set(linkIds)].map((id) => g.links.get(id)).filter(Boolean).map((l) => ({ id: l.id, pts: l.pts }));
    if (!rec || !pieces.length) return { ok: false, msg: 'Line या drawing का हिस्सा नहीं चुना' };
    const jnAt = (no) => { const j = no && base.junctions.find((q) => q.no === no && q.found && q.x !== null); return j ? { x: j.x, y: j.y } : null; };
    const A = jnAt(opts.fromJn), B = jnAt(opts.toJn);
    const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const first = (pc) => pc.pts[0], last = (pc) => pc.pts[pc.pts.length - 1];
    // where to start: the clicked From junction, else the line's From junction, else the loneliest piece end
    let cur = A || jnAt(rec.from);
    if (!cur) {
      let best = -1;
      for (const pc of pieces) for (const e of [first(pc), last(pc)]) {
        let near = Infinity;
        for (const q of pieces) if (q !== pc) near = Math.min(near, d(e, first(q)), d(e, last(q)));
        if (near > best) { best = near; cur = e; }
      }
    }
    const parts = A ? [[A]] : [];
    const ids = [];
    let gaps = 0, gapLen = 0;
    const left = new Set(pieces);
    while (left.size) {
      let pick = null, flip = false, bd = Infinity;
      for (const pc of left) {
        const d0 = d(cur, first(pc)), d1 = d(cur, last(pc));
        if (d0 < bd) { bd = d0; pick = pc; flip = false; }
        if (d1 < bd) { bd = d1; pick = pc; flip = true; }
      }
      if ((parts.length || A) && bd > 1e-6) { gaps++; gapLen += bd; }
      const pts = flip ? pick.pts.slice().reverse() : pick.pts;
      parts.push(pts); ids.push(pick.id); left.delete(pick);
      cur = pts[pts.length - 1];
    }
    if (B) { const gb = d(cur, B); if (gb > 1e-6) { gaps++; gapLen += gb; } parts.push([B]); }
    const pts = Geom.concat(parts);
    if (pts.length < 2) return { ok: false, msg: 'चुने हुए हिस्से एक सीधी लगातार line नहीं बनाते' };
    const set = new Set(ids);
    if (opts.fromJn && A) rec.from = opts.fromJn;
    if (opts.toJn && B) rec.to = opts.toJn;
    rec.pts = pts; rec.linkIds = ids; rec.geomLen = Geom.length(pts); rec.match = 'manual';
    rec.notes = [];
    if (gaps) rec.notes.push(`${gaps} जगह खाली हिस्से सीधे जोड़े (कुल ${gapLen.toFixed(1)} m)`);
    const shared = base.lines.filter((x) => x !== rec && (x.linkIds || []).some((id) => set.has(id))).map((x) => x.no);
    if (shared.length) rec.notes.push(`drawing का हिस्सा Line ${shared.join(', ')} के साथ साझा`);
    if (rec.designLen) {
      const pct = ((rec.geomLen - rec.designLen) / rec.designLen) * 100;
      rec.lenDiffPct = pct;
      if (Math.abs(pct) > base.opts.lenTolPct) rec.notes.push(`लंबाई: table ${rec.designLen.toFixed(2)} m, drawing ${rec.geomLen.toFixed(2)} m (${pct.toFixed(1)} %)`);
    }
    rec.status = rec.notes.some((x) => !/खाली हिस्से सीधे जोड़े/.test(x)) ? 'warn' : 'ok';
    base.issues = base.issues.filter((i) => !(i.line === lineNo && (i.code === 'unlinked' || i.code === 'len_diff' || i.code === 'overlap')));
    if (shared.length) base.issues.push({ level: 'error', code: 'overlap', msg: `Line ${lineNo} और Line ${shared.join(', ')} drawing की एक ही line पर पड़ रही हैं (हाथ से जोड़ा)`, line: lineNo });
    if (rec.designLen && Math.abs(rec.lenDiffPct) > base.opts.lenTolPct) base.issues.push({ level: 'warn', code: 'len_diff', msg: `Line ${lineNo}: table ${rec.designLen.toFixed(2)} m बनाम drawing ${rec.geomLen.toFixed(2)} m (${rec.lenDiffPct.toFixed(1)} %)`, line: lineNo });
    base.stats.linked = base.lines.filter((l) => l.pts).length;
    base.stats.ok = base.lines.filter((l) => l.status === 'ok').length;
    base.stats.warn = base.lines.filter((l) => l.status === 'warn').length;
    base.stats.error = base.lines.filter((l) => l.status === 'error').length;
    base.stats.byMatch = base.lines.reduce((m, l) => { m[l.match] = (m[l.match] || 0) + 1; return m; }, {});
    base.edited = true;
    checkJunctions(base);
    return { ok: true, gaps, gapLen };
  }

  // ---------- hand corrections (base not locked) ----------
  const same = (p, q) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
  const ends = (l) => [l.pts[0], l.pts[l.pts.length - 1]];
  function refreshStats(base) {
    const st = base.stats;
    st.lines = base.lines.length;
    st.linked = base.lines.filter((l) => l.pts).length;
    st.ok = base.lines.filter((l) => l.status === 'ok').length;
    st.warn = base.lines.filter((l) => l.status === 'warn').length;
    st.error = base.lines.filter((l) => l.status === 'error').length;
    st.junctions = base.junctions.length;
    st.junctionsFound = base.junctions.filter((j) => j.found).length;
    st.byMatch = base.lines.reduce((m, l) => { m[l.match] = (m[l.match] || 0) + 1; return m; }, {});
    base.edited = true;
  }
  // From / To of drawing-made lines follow the junction labels at their ends (table-made lines keep the table's)
  function relabelEnds(base) {
    if (base.stats.mode === 'table') return;
    const at = (p) => (base.junctions.find((j) => j.found && j.x !== null && Math.abs(j.x - p.x) < 1e-6 && Math.abs(j.y - p.y) < 1e-6) || {}).no;
    for (const l of base.lines) if (l.pts && l.pts.length) { const [a, b] = ends(l); l.from = at(a) || l.from; l.to = at(b) || l.to; }
  }
  // A junction is right only on a joint: at an end of some line. On a line's inside (not its end) = "mid".
  function checkJunctions(base) {
    const out = [];
    // lines ending at each point (to find two-line joints)
    const key = (q) => q.x.toFixed(6) + ',' + q.y.toFixed(6);
    const endsAt = new Map();
    for (const l of base.lines) if (l.pts && l.pts.length > 1) for (const e of ends(l)) { const k = key(e); if (!endsAt.has(k)) endsAt.set(k, []); endsAt.get(k).push(l); }
    let lineGrid = null;
    const ensureLineGrid = () => {
      if (lineGrid) return lineGrid;
      const cSize = 40;
      const g = new Map();
      const bboxes = [];
      for (let li = 0; li < base.lines.length; li++) {
        const l = base.lines[li];
        if (!l.pts || l.pts.length < 2) { bboxes.push(null); continue; }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const q of l.pts) {
          if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
          if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
        }
        bboxes.push({ x0, y0, x1, y1 });
        const i0 = Math.floor((x0 - 0.1) / cSize), i1 = Math.floor((x1 + 0.1) / cSize);
        const j0 = Math.floor((y0 - 0.1) / cSize), j1 = Math.floor((y1 + 0.1) / cSize);
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) continue;
        for (let ix = i0; ix <= i1; ix++) {
          for (let iy = j0; iy <= j1; iy++) {
            const k = `${ix},${iy}`;
            let arr = g.get(k); if (!arr) { arr = []; g.set(k, arr); }
            arr.push(li);
          }
        }
      }
      lineGrid = { cSize, g, bboxes };
      return lineGrid;
    };
    const suspects = [];
    for (const j of base.junctions) {
      j.mid = false; j.loose = false; j.suspect = false; j.suspectWith = null;
      if (j.found && j.x !== null) {
        // a label that cut one pipe in two: only two lines meet here and one of them has no Line No of its own
        const ls = endsAt.get(key(j)) || [];
        if (ls.length === 2 && ls.some((l) => l.match === 'auto')) { j.suspect = true; j.suspectWith = ls.map((l) => l.no); suspects.push(j); }
      }
      if (!j.found || j.x === null) continue;
      if ((endsAt.get(key(j)) || []).length > 0) continue;
      const P = { x: j.x, y: j.y };
      const lg = ensureLineGrid();
      const gx = Math.floor(P.x / lg.cSize), gy = Math.floor(P.y / lg.cSize);
      let atEnd = false, inside = null;
      const checkedLines = new Set();
      for (let ix = gx - 1; ix <= gx + 1 && !atEnd; ix++) {
        for (let iy = gy - 1; iy <= gy + 1 && !atEnd; iy++) {
          const arr = lg.g.get(`${ix},${iy}`);
          if (!arr) continue;
          for (let ai = 0; ai < arr.length; ai++) {
            const li = arr[ai];
            if (checkedLines.has(li)) continue;
            checkedLines.add(li);
            const bb = lg.bboxes[li];
            if (!bb || P.x < bb.x0 - 0.1 || P.x > bb.x1 + 0.1 || P.y < bb.y0 - 0.1 || P.y > bb.y1 + 0.1) continue;
            const l = base.lines[li];
            if (ends(l).some((e) => same(e, P))) { atEnd = true; break; }
            if (!inside && Geom.distToPolyline(P.x, P.y, l.pts).dist < 1e-3) inside = l.no;
          }
        }
      }
      if (!atEnd && inside) { j.mid = true; j.midLine = inside; out.push(j); }
      else if (!atEnd) j.loose = true;
    }
    base.issues = base.issues.filter((i) => i.code !== 'jn_mid' && i.code !== 'jn_suspect');
    for (const j of out) base.issues.push({ level: 'warn', code: 'jn_mid', msg: `Junction ${j.no} line ${j.midLine} के बीच में है, जोड़ पर नहीं`, jn: j.no, x: j.x, y: j.y });
    for (const j of suspects) base.issues.push({ level: 'warn', code: 'jn_suspect', msg: `Junction ${j.no} शायद pipe के बीच में है (${j.suspectWith.join(' और ')} यहाँ मिलती हैं, एक बिना नंबर की)`, jn: j.no, x: j.x, y: j.y });
    return out;
  }
  function renameLine(base, oldNo, newNo) {
    newNo = normLabel(newNo);
    if (!newNo) return { ok: false, msg: 'नया नंबर खाली है' };
    if (newNo !== oldNo && base.lines.some((l) => l.no === newNo)) return { ok: false, msg: `Line ${newNo} पहले से है` };
    const l = base.lines.find((x) => x.no === oldNo);
    if (!l) return { ok: false, msg: 'Line नहीं मिली' };
    l.no = newNo; l.renamedFrom = l.renamedFrom || oldNo;
    for (const i of base.issues) if (i.line === oldNo) i.line = newNo;
    refreshStats(base);
    return { ok: true };
  }
  function renameJunction(base, oldNo, newNo) {
    newNo = normLabel(newNo);
    if (!newNo) return { ok: false, msg: 'नया नंबर खाली है' };
    if (newNo !== oldNo && base.junctions.some((j) => j.no === newNo)) return { ok: false, msg: `Junction ${newNo} पहले से है` };
    const j = base.junctions.find((x) => x.no === oldNo);
    if (!j) return { ok: false, msg: 'Junction नहीं मिला' };
    j.no = newNo;
    for (const l of base.lines) { if (l.from === oldNo) l.from = newNo; if (l.to === oldNo) l.to = newNo; }
    refreshStats(base); checkJunctions(base);
    return { ok: true };
  }
  function moveJunction(base, no, x, y) {
    const j = base.junctions.find((q) => q.no === no);
    if (!j) return { ok: false, msg: 'Junction नहीं मिला' };
    const other = base.junctions.find((q) => q !== j && q.found && q.x !== null && Math.abs(q.x - x) < 1e-6 && Math.abs(q.y - y) < 1e-6);
    if (other) return { ok: false, msg: `उस बिंदु पर पहले से ${other.no} है` };
    j.x = x; j.y = y; j.found = true; j.source = 'हाथ से';
    relabelEnds(base); refreshStats(base); checkJunctions(base);
    return { ok: true };
  }
  function addJunction(base, no, x, y) {
    no = normLabel(no);
    if (!no) return { ok: false, msg: 'नया नंबर खाली है' };
    if (base.junctions.some((j) => j.no === no)) return { ok: false, msg: `Junction ${no} पहले से है` };
    if (base.junctions.some((q) => q.found && q.x !== null && Math.abs(q.x - x) < 1e-6 && Math.abs(q.y - y) < 1e-6)) return { ok: false, msg: 'उस बिंदु पर पहले से junction है' };
    base.junctions.push({ no, x, y, gl: null, found: true, source: 'हाथ से' });
    relabelEnds(base); refreshStats(base); checkJunctions(base);
    return { ok: true };
  }
  function deleteJunction(base, no) {
    const i = base.junctions.findIndex((q) => q.no === no);
    if (i < 0) return { ok: false, msg: 'Junction नहीं मिला' };
    base.junctions.splice(i, 1);
    base.issues = base.issues.filter((q) => q.jn !== no);
    refreshStats(base); checkJunctions(base);
    return { ok: true };
  }
  function deleteLine(base, no) {
    const i = base.lines.findIndex((l) => l.no === no);
    if (i < 0) return { ok: false, msg: 'Line नहीं मिली' };
    base.lines.splice(i, 1);
    base.issues = base.issues.filter((q) => q.line !== no);
    refreshStats(base); checkJunctions(base);
    return { ok: true };
  }
  // Split a network link at point p (on it): two links in its place, and in every line that used it.
  function splitLink(base, network, linkId, p) {
    const l = network.links.find((x) => x.id === linkId);
    const r = Geom.distToPolyline(p.x, p.y, l.pts), L = Geom.length(l.pts);
    if (r.chainage < 1e-6 || r.chainage > L - 1e-6) return same(Geom.pointAt(l.pts, 0), p) ? l.from : l.to;
    const nid = 'U' + (network.nodes.length + 1) + '_' + Math.round(Math.random() * 1e6);
    const q = Geom.pointAt(l.pts, r.chainage);
    network.nodes.push({ id: nid, x: q.x, y: q.y, label: '', type: 'junction' });
    const a = { id: l.id + 'a', from: l.from, to: nid, pts: Geom.substring(l.pts, 0, r.chainage) };
    const b = { id: l.id + 'b', from: nid, to: l.to, pts: Geom.substring(l.pts, r.chainage, L) };
    network.links.splice(network.links.indexOf(l), 1, a, b);
    for (const ln of base.lines) {
      const k = (ln.linkIds || []).indexOf(linkId);
      if (k < 0) continue;
      // keep walking order: which half touches the previous end of the line?
      const prevEnd = k === 0 ? ln.pts[0] : null;
      const aFirst = prevEnd ? (same(a.pts[0], prevEnd) || same(a.pts[a.pts.length - 1], prevEnd)) : true;
      ln.linkIds.splice(k, 1, ...(aFirst ? [a.id, b.id] : [b.id, a.id]));
    }
    return nid;
  }
  // A new line drawn by hand: points in base coordinates; each end may sit on a node (nodeId) or on a link (linkId)
  function addDrawnLine(base, network, pts, startSnap, endSnap, no) {
    no = normLabel(no);
    if (!no) return { ok: false, msg: 'Line No दें' };
    if (base.lines.some((l) => l.no === no)) return { ok: false, msg: `Line ${no} पहले से है` };
    if (pts.length < 2 || Geom.length(pts) <= 0) return { ok: false, msg: 'कम से कम दो बिंदु चाहिए' };
    const endNode = (snap, p) => {
      if (snap && snap.nodeId) return snap.nodeId;
      if (snap && snap.linkId) return splitLink(base, network, snap.linkId, p);
      const id = 'U' + (network.nodes.length + 1) + '_' + Math.round(Math.random() * 1e6);
      network.nodes.push({ id, x: p.x, y: p.y, label: '', type: 'junction' });
      return id;
    };
    const a = endNode(startSnap, pts[0]), b = endNode(endSnap, pts[pts.length - 1]);
    const na = network.nodes.find((x) => x.id === a), nb = network.nodes.find((x) => x.id === b);
    const P = pts.map((p) => ({ x: p.x, y: p.y }));
    P[0] = { x: na.x, y: na.y }; P[P.length - 1] = { x: nb.x, y: nb.y };
    const id = 'D' + (network.links.length + 1) + '_' + Math.round(Math.random() * 1e6);
    network.links.push({ id, from: a, to: b, pts: P });
    const at = (p) => (base.junctions.find((j) => j.found && j.x !== null && same(j, p)) || {}).no;
    base.lines.push({ no, from: at(P[0]) || '', to: at(P[P.length - 1]) || '', dia: null, material: '', designLen: null, match: 'drawn', notes: ['हाथ से खींची'], pts: P, linkIds: [id], geomLen: Geom.length(P), status: 'ok' });
    refreshStats(base); checkJunctions(base);
    return { ok: true, linkId: id };
  }
  // Remove a junction that cut one pipe in two: the two lines meeting there become one (the one with a Line No)
  function mergeAtJunction(base, no) {
    const j = base.junctions.find((q) => q.no === no);
    if (!j || !j.found) return { ok: false, msg: 'Junction नहीं मिला' };
    const P = { x: j.x, y: j.y };
    const ls = base.lines.filter((l) => l.pts && l.pts.length > 1 && ends(l).some((e) => same(e, P)));
    if (ls.length !== 2) return { ok: false, msg: 'यहाँ ठीक दो lines नहीं मिलतीं' };
    const [keep, drop] = ls[0].match === 'auto' && ls[1].match !== 'auto' ? [ls[1], ls[0]] : [ls[0], ls[1]];
    // keep ends at P, drop starts at P
    const kEndsAtP = same(keep.pts[keep.pts.length - 1], P);
    const kPts = kEndsAtP ? keep.pts : keep.pts.slice().reverse();
    const kIds = kEndsAtP ? keep.linkIds : keep.linkIds.slice().reverse();
    const dStartsAtP = same(drop.pts[0], P);
    const dPts = dStartsAtP ? drop.pts : drop.pts.slice().reverse();
    const dIds = dStartsAtP ? drop.linkIds : drop.linkIds.slice().reverse();
    const pts = Geom.concat([kPts, dPts]);
    const keepFrom = kEndsAtP ? keep.from : keep.to;
    const dropTo = dStartsAtP ? drop.to : drop.from;
    // keep the original direction of the kept line when it ran away from P
    const forward = kEndsAtP;
    keep.pts = forward ? pts : pts.slice().reverse();
    keep.linkIds = forward ? kIds.concat(dIds) : kIds.concat(dIds).reverse();
    if (forward) { keep.from = keepFrom; keep.to = dropTo; } else { keep.from = dropTo; keep.to = keepFrom; }
    keep.geomLen = Geom.length(keep.pts);
    keep.notes = (keep.notes || []).filter((x) => !/^लंबाई/.test(x)).concat([`हाथ से मिलाया (${drop.no} और ${no} हटाए)`]);
    if (keep.designLen) {
      keep.lenDiffPct = ((keep.geomLen - keep.designLen) / keep.designLen) * 100;
      const tol = Number.isInteger(keep.designLen) ? 0.5 : 0;
      if (Math.abs(keep.lenDiffPct) > (base.opts.lenTolPct || 2) && Math.abs(keep.geomLen - keep.designLen) > tol + 1e-9) keep.notes.push(`लंबाई: table ${keep.designLen.toFixed(2)} m, drawing ${keep.geomLen.toFixed(2)} m (${keep.lenDiffPct.toFixed(1)} %)`);
    }
    keep.status = keep.notes.some((x) => /^लंबाई/.test(x)) ? 'warn' : 'ok';
    base.lines.splice(base.lines.indexOf(drop), 1);
    base.junctions.splice(base.junctions.indexOf(j), 1);
    base.issues = base.issues.filter((q) => q.jn !== no && q.line !== drop.no && !(q.line === keep.no && q.code === 'len_diff'));
    refreshStats(base); checkJunctions(base);
    return { ok: true, line: keep.no };
  }
  function setChecked(base, kind, no, value) {
    const list = kind === 'line' ? base.lines : base.junctions;
    const r = list.find((x) => x.no === no);
    if (!r) return { ok: false };
    r.checked = !!value;
    return { ok: true };
  }

  return { buildBase, manualLink, guessPipeLayers, shortestPath, collectLabelTexts, DEFAULTS,
    checkJunctions, mergeAtJunction, renameLine, renameJunction, moveJunction, addJunction, deleteJunction, deleteLine, splitLink, addDrawnLine, setChecked, relabelEnds };
});
