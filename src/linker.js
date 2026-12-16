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
  const Dxf = (root.WL && root.WL.DxfParser) || (typeof require === 'function' ? require('../vendor/waterlite/src/io/dxf_parser.js') : null);
  const api = factory(Geom, Tables, Dxf);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Linker = api;
})(typeof self !== 'undefined' ? self : this, function (Geom, Tables, Dxf) {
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

  // ---------- pipe layers from the labels ----------
  // When layer names do not say "pipe" (PDFs split by colour), the layers that most pipe labels (P-12 …) sit next to
  // are the pipes. Returns { ranked: [[layer, labels]], pick: [layers with >= minShare of the labels] } or null.
  function guessPipeLayers(parsed, minShare = 0.1) {
    const raw = (parsed && parsed.raw) || {};
    const labels = (raw.texts || []).filter((t) => { const c = Dxf.classifyTextLine(String(t.text || '').trim(), t.layer || ''); return c && c.kind === 'pipeLabel'; });
    if (labels.length < 5) return null;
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
      let best = null, bd = Infinity;
      for (let r = 0; r <= 4 && !best; r++) {
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          for (const n of grid.get(key(i, j)) || []) {
            const g = segs[n], dx = g[2] - g[0], dy = g[3] - g[1], L2 = dx * dx + dy * dy;
            let u = L2 > 0 ? ((t.x - g[0]) * dx + (t.y - g[1]) * dy) / L2 : 0; u = Math.max(0, Math.min(1, u));
            const d = Math.hypot(t.x - g[0] - u * dx, t.y - g[1] - u * dy);
            if (d < bd) { bd = d; best = g[4]; }
          }
        }
      }
      if (best !== null) votes.set(best, (votes.get(best) || 0) + 1);
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((x, y) => x + y[1], 0);
    return { ranked, pick: ranked.filter(([, c]) => c / total >= minShare).map(([n]) => n), labels: labels.length };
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

    // Label search radius: 3 x the usual gap between a junction label and its junction (drawing units -> m)
    if (!(o.textRadius > 0)) {
      const ds = [];
      const nodesArr = [...g.nodes.values()];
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
          if (d <= o.textRadius) pairs.push({ a: i, b: n.id, d });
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
          if (p.d >= prevP.d) continue;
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
                  if (nodeLabel.has(farN) || Math.hypot(fn.x - t.x, fn.y - t.y) > o.textRadius) continue;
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
        const rec = { no: `X-${i + 1}`, from: u.from, to: u.to, dia: null, material: '', designLen: null, match: 'auto', notes: ['drawing में Line No नहीं लिखा — अस्थायी नंबर'], pts: null, linkIds: [], geomLen: null };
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
      const rec = { no, x: n ? n.x : (row ? row.x : null), y: n ? n.y : (row ? row.y : null), gl: row && row.gl !== null ? row.gl : (n ? n.gl : null), found: !!n, source: jnSource.get(no) || (row ? 'table' : 'text') };
      if (!n && row) issue('warn', 'jn_missing', `Junction ${no} (table) drawing में नहीं मिला`, { jn: no, x: row.x, y: row.y });
      jlist.push(rec);
    }
    if (pipes) {
      for (const p of pipes) for (const j of [p.from, p.to]) if (!allJ.has(j)) { allJ.add(j); jlist.push({ no: j, x: null, y: null, gl: null, found: false, source: 'pipe-table' }); }
    }

    const ok = lines.filter((l) => l.status === 'ok').length;
    const linked = lines.filter((l) => l.pts).length;
    const stats = {
      lines: lines.length, linked, ok,
      warn: lines.filter((l) => l.status === 'warn').length,
      error: lines.filter((l) => l.status === 'error').length,
      junctions: jlist.length, junctionsFound: jlist.filter((j) => j.found).length,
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
    return { version: 1, lines, junctions: jlist, unused: pipes && pipes.length ? unused : [], issues, stats, opts: o, locked: false };
  }

  // Manual link (page click): give a line the chosen drawing links, oriented from its From junction when known.
  function manualLink(base, network, lineNo, linkIds) {
    const g = makeGraph(network);
    const rec = base.lines.find((l) => l.no === lineNo);
    if (!rec || !linkIds.length) return { ok: false, msg: 'Line या drawing का हिस्सा नहीं चुना' };
    // order the chosen links into one chain
    const set = new Set(linkIds);
    const deg = new Map();
    for (const id of set) { const l = g.links.get(id); for (const n of [l.from, l.to]) deg.set(n, (deg.get(n) || 0) + 1); }
    const ends = [...deg.entries()].filter(([, d]) => d === 1).map(([n]) => n);
    if (ends.length !== 2 || [...deg.values()].some((d) => d > 2)) return { ok: false, msg: 'चुने हुए हिस्से एक सीधी लगातार line नहीं बनाते' };
    const fromNode = base.junctions.find((j) => j.no === rec.from);
    let start = ends[0];
    if (fromNode && fromNode.found) {
      const d0 = Math.hypot(g.nodes.get(ends[0]).x - fromNode.x, g.nodes.get(ends[0]).y - fromNode.y);
      const d1 = Math.hypot(g.nodes.get(ends[1]).x - fromNode.x, g.nodes.get(ends[1]).y - fromNode.y);
      if (d1 < d0) start = ends[1];
    }
    const ids = [];
    let at = start;
    const left = new Set(set);
    while (left.size) {
      const e = (g.adj.get(at) || []).find((x) => left.has(x.link));
      if (!e) break;
      ids.push(e.link); left.delete(e.link); at = e.other;
    }
    const { pts } = chainPolyline(g, start, ids);
    rec.pts = pts; rec.linkIds = ids; rec.geomLen = Geom.length(pts); rec.match = 'manual';
    rec.notes = [];
    const shared = base.lines.filter((x) => x !== rec && (x.linkIds || []).some((id) => set.has(id))).map((x) => x.no);
    if (shared.length) rec.notes.push(`drawing का हिस्सा Line ${shared.join(', ')} के साथ साझा`);
    if (rec.designLen) {
      const pct = ((rec.geomLen - rec.designLen) / rec.designLen) * 100;
      rec.lenDiffPct = pct;
      if (Math.abs(pct) > base.opts.lenTolPct) rec.notes.push(`लंबाई: table ${rec.designLen.toFixed(2)} m, drawing ${rec.geomLen.toFixed(2)} m (${pct.toFixed(1)} %)`);
    }
    rec.status = rec.notes.length ? 'warn' : 'ok';
    base.issues = base.issues.filter((i) => !(i.line === lineNo && (i.code === 'unlinked' || i.code === 'len_diff' || i.code === 'overlap')));
    if (shared.length) base.issues.push({ level: 'error', code: 'overlap', msg: `Line ${lineNo} और Line ${shared.join(', ')} drawing की एक ही line पर पड़ रही हैं (हाथ से जोड़ा)`, line: lineNo });
    if (rec.designLen && Math.abs(rec.lenDiffPct) > base.opts.lenTolPct) base.issues.push({ level: 'warn', code: 'len_diff', msg: `Line ${lineNo}: table ${rec.designLen.toFixed(2)} m बनाम drawing ${rec.geomLen.toFixed(2)} m (${rec.lenDiffPct.toFixed(1)} %)`, line: lineNo });
    base.stats.linked = base.lines.filter((l) => l.pts).length;
    base.stats.ok = base.lines.filter((l) => l.status === 'ok').length;
    base.stats.warn = base.lines.filter((l) => l.status === 'warn').length;
    base.stats.error = base.lines.filter((l) => l.status === 'error').length;
    base.stats.byMatch = base.lines.reduce((m, l) => { m[l.match] = (m[l.match] || 0) + 1; return m; }, {});
    return { ok: true };
  }

  return { buildBase, manualLink, guessPipeLayers, shortestPath, collectLabelTexts, DEFAULTS };
});
