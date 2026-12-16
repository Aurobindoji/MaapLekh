/**
 * MaapLekh — पड़ाव 2: माप पुस्तिका (MB) entries.
 * Reads MB rows (Excel / CSV / form), places each entry on the base lines as chainage pieces, checks them, and sums
 * progress line-wise and RA-Bill-wise.
 *
 * Chainage: metres along a line from its From junction, in the line's measure length (design length when known,
 * else drawing length). The drawing marking (पड़ाव 3) scales these pieces onto the drawn geometry.
 */
(function (root, factory) {
  const Tables = (root.ML && root.ML.Tables) || (typeof require === 'function' ? require('./tables.js') : null);
  const api = factory(Tables);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.MB = api;
})(typeof self !== 'undefined' ? self : this, function (Tables) {
  'use strict';
  const { normLabel, num } = Tables;
  const EPS = 0.05; // m: smaller overlaps / gaps are measuring noise

  // ---------------- columns ----------------
  // Order matters: chainage and road columns are taken before the plain From / To / Type ones.
  const COLS = [
    ['chFrom', /(chainage|ch\.?|चेनेज|चैनेज)\s*(from|से)|^(from|से)\s*(ch|chainage|चेनेज)/i],
    ['chTo', /(chainage|ch\.?|चेनेज|चैनेज)\s*(to|तक)|^(to|तक)\s*(ch|chainage|चेनेज)/i],
    ['roadType', /road\s*type|surface|सड़क\s*का\s*प्रकार|सड़क\s*प्रकार/i],
    ['width', /width|चौड़ाई|चौडाई/i],
    ['mb', /\bm\.?\s*b\.?\b|माप\s*पुस्तिका/i],
    ['page', /\bpage\b|\bpg\b|पृष्ठ|पेज/i],
    ['item', /\bitem\b|मद\s*सं|क्रम|\bs\.?\s*no\b|\bsr\b/i],
    ['date', /date|दिनांक|तिथि/i],
    ['type', /\btype\b|प्रकार|\bwork\b|कार्य/i],
    ['line', /\bline\b|pipe\s*no|लाइन/i],
    ['fromJn', /\bfrom\b|^से|\(से\)|\bstart\b/i],
    ['toJn', /\bto\b|\bstop\b|^तक|\(तक\)|\bend\b/i],
    ['length', /length|\blen\b|लंबाई|लम्बाई|\bqty\b|quantity|मात्रा/i],
    ['dia', /\bdia|व्यास|\bsize\b/i],
    ['material', /material|सामग्री/i],
    ['bill', /\bra\b|bill|बिल/i],
    ['measuredBy', /measured|मापा/i],
    ['checkedBy', /checked|जाँचा|जांचा/i],
    ['remarks', /remark|टिप्पणी|\bnote/i]
  ];

  function detect(rows) {
    let best = null;
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const headers = (rows[h] || []).map((x) => String(x ?? '').replace(/\s+/g, ' ').trim());
      const cols = {}, taken = new Set();
      for (const [k, re] of COLS) {
        for (let i = 0; i < headers.length; i++) {
          if (taken.has(i) || !headers[i]) continue;
          if (re.test(headers[i])) { cols[k] = i; taken.add(i); break; }
        }
      }
      const hasRef = cols.line !== undefined || (cols.fromJn !== undefined && cols.toJn !== undefined);
      const hasQty = cols.length !== undefined || (cols.chFrom !== undefined && cols.chTo !== undefined);
      if (!hasRef || !hasQty) continue;
      const score = Object.keys(cols).length;
      if (!best || score > best.score) best = { headerRow: h, cols, score, headers };
    }
    return best;
  }

  function typeOf(v) {
    const s = String(v ?? '').trim();
    if (!s) return null;
    if (/road|restor|\brr\b|सड़क|मरम्मत|रोड/i.test(s)) return 'ROAD';
    if (/pipe|lay|पाइप|बिछा|पाईप/i.test(s)) return 'PIPE';
    return null;
  }

  // Excel serial, dd-mm-yyyy, dd/mm/yy, yyyy-mm-dd -> 'yyyy-mm-dd' (or '' / the raw text when unreadable)
  function dateOf(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'string' && /^\d{5}(\.\d+)?$/.test(v.trim())) v = Number(v);
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return d.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
    if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    return s;
  }

  function toEntries(rows, det) {
    const c = det.cols, out = [];
    for (let r = det.headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const get = (k) => (c[k] === undefined ? '' : row[c[k]]);
      const e = {
        mb: String(get('mb') ?? '').trim(), page: String(get('page') ?? '').trim(), item: String(get('item') ?? '').trim(),
        date: dateOf(get('date')), type: typeOf(get('type')), typeRaw: String(get('type') ?? '').trim(),
        line: normLabel(get('line')), fromJn: normLabel(get('fromJn')), toJn: normLabel(get('toJn')),
        chFrom: num(get('chFrom')), chTo: num(get('chTo')), length: num(get('length')),
        dia: num(get('dia')), material: String(get('material') ?? '').trim(),
        roadType: String(get('roadType') ?? '').trim(), width: num(get('width')),
        bill: String(get('bill') ?? '').trim(), measuredBy: String(get('measuredBy') ?? '').trim(),
        checkedBy: String(get('checkedBy') ?? '').trim(), remarks: String(get('remarks') ?? '').trim(), row: r + 1
      };
      if (!e.line && !e.fromJn && !e.toJn && e.length === null && e.chFrom === null) continue; // blank / total rows
      if (!e.type && c.type === undefined) e.type = c.roadType !== undefined && (e.roadType || e.width) ? 'ROAD' : 'PIPE';
      out.push(e);
    }
    return out;
  }

  async function readMbFile(name, data) {
    const isX = /\.xlsx$/i.test(name);
    const sheets = isX ? await Tables.readXlsx(data) : [{ name, rows: Tables.parseDelimited(typeof data === 'string' ? data : new TextDecoder().decode(data)) }];
    const out = [];
    for (const sh of sheets) {
      const det = detect(sh.rows);
      if (!det) continue;
      const items = toEntries(sh.rows, det);
      if (items.length) out.push({ sheet: sh.name, det, items });
    }
    return out;
  }

  // ---------------- road kinds ----------------
  // One name per kind however the MB writes it ("C.C.", "cc road", "सीसी" -> CC)
  const ROAD_KINDS = [
    { key: 'CC', re: /\bc\.?\s*c\b|cement|concrete|सीसी|सी\.?\s*सी|कंक्रीट/i, title: 'CC', en: 'CC (concrete)' },
    { key: 'BT', re: /\bb\.?\s*t\b|bitu|bitum|asphalt|\btar\b|डामर|बीटी|तारकोल/i, title: 'BT (डामर)', en: 'BT (bitumen)' },
    { key: 'IL', re: /interlock|paver|\btile|इंटरलॉक|इन्टरलॉक/i, title: 'Interlocking', en: 'Interlocking' },
    { key: 'WBM', re: /\bwbm\b|water\s*bound|gitti|गिट्टी|metal/i, title: 'WBM (गिट्टी)', en: 'WBM' },
    { key: 'BRICK', re: /kharanja|kharanjaa|brick|खड़ंजा|खडंजा|ईंट/i, title: 'खड़ंजा (ईंट)', en: 'Brick (kharanja)' }
  ];
  function roadKind(v) {
    const s = String(v ?? '').trim();
    if (!s) return { key: 'OTHER', title: 'अन्य / प्रकार नहीं', en: 'Other / not given' };
    for (const k of ROAD_KINDS) if (k.re.test(s)) return k;
    return { key: 'OTHER', title: 'अन्य', en: 'Other' };
  }

  // ---------------- intervals ----------------
  function union(iv) {
    const s = iv.filter((x) => x[1] - x[0] > 1e-9).map((x) => [x[0], x[1]]).sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const x of s) {
      const last = out[out.length - 1];
      if (last && x[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], x[1]); else out.push(x);
    }
    return out;
  }
  const total = (iv) => iv.reduce((s, x) => s + (x[1] - x[0]), 0);
  function overlapLen(a, b) { // a: [s,e], b: list of [s,e]
    let s = 0;
    for (const x of b) s += Math.max(0, Math.min(a[1], x[1]) - Math.max(a[0], x[0]));
    return s;
  }
  function uncovered(a, cover) { return (a[1] - a[0]) - overlapLen(a, union(cover)); }

  // ---------------- base graph of lines ----------------
  function lineIndex(base) {
    const lines = new Map(), adj = new Map();
    for (const l of base.lines) {
      if (!l.pts || !l.pts.length) continue;
      const L = l.designLen > 0 ? l.designLen : l.geomLen;
      lines.set(l.no, { no: l.no, from: l.from, to: l.to, len: L, dia: l.dia, line: l });
      for (const [a, b, dir] of [[l.from, l.to, 1], [l.to, l.from, -1]]) {
        if (!adj.has(a)) adj.set(a, []);
        adj.get(a).push({ line: l.no, other: b, dir, len: L });
      }
    }
    return { lines, adj };
  }

  function junctionPath(ix, a, b) {
    if (a === b || !ix.adj.has(a) || !ix.adj.has(b)) return null;
    const dist = new Map([[a, 0]]), prev = new Map();
    const heap = [[0, a]];
    const push = (it) => { heap.push(it); let i = heap.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [du, u] = pop();
      if (du > (dist.get(u) ?? Infinity)) continue;
      if (u === b) break;
      for (const e of ix.adj.get(u) || []) {
        const nd = du + e.len;
        if (nd < (dist.get(e.other) ?? Infinity)) { dist.set(e.other, nd); prev.set(e.other, { node: u, e }); push([nd, e.other]); }
      }
    }
    if (!prev.has(b)) return null;
    const steps = [];
    let at = b;
    while (at !== a) { const p = prev.get(at); steps.push({ line: p.e.line, dir: p.e.dir, len: p.e.len }); at = p.node; }
    steps.reverse();
    return { steps, length: dist.get(b) };
  }

  // ---------------- placing + checking ----------------
  /**
   * @returns { entries: [entry + {status, msgs, pieces:[{line, a, b, type}], placedLen}], lines: Map no -> summary,
   *            bills: [{bill, pipeByDia, roadByType}] }
   */
  function evaluate(base, rawEntries, opts = {}) {
    const tolPct = opts.overTolPct ?? 3;
    const ix = lineIndex(base);
    const entries = rawEntries.map((e, i) => Object.assign({}, e, { idx: i, status: 'ok', msgs: [], pieces: [] }));
    const say = (e, level, msg) => { e.msgs.push({ level, msg }); if (level === 'error') e.status = 'error'; else if (level === 'warn' && e.status === 'ok') e.status = 'warn'; };
    const ref = (e) => `MB ${e.mb || '?'}/${e.page || '?'}${e.item ? '/' + e.item : ''}`;

    // duplicate MB references
    const seenRef = new Map();
    for (const e of entries) {
      if (!e.mb && !e.page) continue;
      const k = `${e.mb}|${e.page}|${e.item}|${e.type}`;
      if (seenRef.has(k)) say(e, 'warn', `यही MB संदर्भ (${ref(e)}) पंक्ति ${seenRef.get(k).row} में भी है`);
      else seenRef.set(k, e);
    }

    // process PIPE before ROAD; inside a type keep date order (undated keep their place)
    const order = entries.slice().sort((p, q) => {
      if (p.type !== q.type) return p.type === 'PIPE' ? -1 : q.type === 'PIPE' ? 1 : 0;
      if (p.date && q.date && p.date !== q.date) return p.date < q.date ? -1 : 1;
      return p.idx - q.idx;
    });
    const cursor = new Map(); // `${type}|${line}` -> next free chainage for entries without chainage
    const placed = { PIPE: new Map(), ROAD: new Map() }; // line -> [{a,b,e}]

    for (const e of order) {
      if (!e.type) { say(e, 'error', `प्रकार समझ नहीं आया ("${e.typeRaw}") — PIPE या ROAD लिखें`); continue; }
      if (e.length !== null && e.length <= 0) { say(e, 'error', 'लंबाई शून्य या ऋणात्मक'); continue; }
      const hasCh = e.chFrom !== null && e.chTo !== null;
      if ((e.chFrom === null) !== (e.chTo === null)) say(e, 'warn', 'Chainage का एक ही सिरा दिया — लंबाई से रखा');
      let pieces = [];
      if (e.line) {
        const ln = ix.lines.get(e.line);
        if (!ln) { say(e, 'error', `Line ${e.line} base में नहीं (या drawing से नहीं जुड़ी)`); continue; }
        // chainage measured from the To end when the entry names that junction as its From
        const fromEnd = e.fromJn && e.fromJn === ln.to && e.fromJn !== ln.from;
        if (e.fromJn && e.fromJn !== ln.from && e.fromJn !== ln.to) say(e, 'warn', `${e.fromJn} Line ${e.line} का सिरा नहीं (${ln.from} – ${ln.to})`);
        let a, b;
        if (hasCh) { a = Math.min(e.chFrom, e.chTo); b = Math.max(e.chFrom, e.chTo); }
        else if (e.length !== null) {
          const key = `${e.type}|${ln.no}${fromEnd ? '|r' : ''}`;
          a = cursor.get(key) || 0; b = a + e.length;
          cursor.set(key, b);
        } else { say(e, 'error', 'न लंबाई दी, न chainage'); continue; }
        if (fromEnd) { const t = a; a = ln.len - b; b = ln.len - t; }
        pieces.push({ line: ln.no, a, b });
      } else if (e.fromJn && e.toJn) {
        const p = junctionPath(ix, e.fromJn, e.toJn);
        if (!p) { say(e, 'error', `${e.fromJn} से ${e.toJn} तक base की lines में रास्ता नहीं`); continue; }
        let A, B;
        if (hasCh) { A = Math.min(e.chFrom, e.chTo); B = Math.max(e.chFrom, e.chTo); }
        else if (e.length !== null) { A = 0; B = e.length; }
        else { A = 0; B = p.length; }
        if (B > p.length * (1 + tolPct / 100) + EPS) say(e, 'warn', `${e.fromJn} – ${e.toJn} की लंबाई ${p.length.toFixed(2)} m, MB में ${(B - A).toFixed(2)} m — बाहर का हिस्सा अंकित नहीं`);
        let s = 0;
        for (const st of p.steps) {
          const lo = Math.max(A, s), hi = Math.min(B, s + st.len);
          if (hi - lo > 1e-9) {
            const x0 = lo - s, x1 = hi - s;
            pieces.push(st.dir === 1 ? { line: st.line, a: x0, b: x1 } : { line: st.line, a: st.len - x1, b: st.len - x0 });
          }
          s += st.len;
        }
        if (p.steps.length > 1) e.path = p.steps.map((x) => x.line);
      } else { say(e, 'error', 'Line No या From Jn + To Jn नहीं दिया'); continue; }

      // per piece checks
      const measured = e.length !== null ? e.length : pieces.reduce((s, x) => s + (x.b - x.a), 0);
      if (hasCh && e.length !== null && Math.abs((Math.abs(e.chTo - e.chFrom)) - e.length) > 0.1) say(e, 'warn', `Chainage से ${Math.abs(e.chTo - e.chFrom).toFixed(2)} m बनता है, लंबाई ${e.length} m लिखी`);
      for (const pc of pieces) {
        const ln = ix.lines.get(pc.line);
        if (pc.a < -EPS || pc.b > ln.len * (1 + tolPct / 100) + EPS) say(e, 'warn', `Line ${ln.no} (${ln.len.toFixed(2)} m) से बाहर का chainage — line की लंबाई तक काटा`);
        pc.a = Math.max(0, pc.a); pc.b = Math.min(ln.len, pc.b);
        if (e.dia && ln.dia && Math.abs(e.dia - ln.dia) > 0.5) say(e, 'warn', `Dia ${e.dia} — design में Line ${ln.no} का ${ln.dia}`);
        const same = placed[e.type].get(pc.line) || [];
        const ov = overlapLen([pc.a, pc.b], same.map((x) => [x.a, x.b]));
        if (ov > EPS) {
          const who = same.filter((x) => Math.min(pc.b, x.b) - Math.max(pc.a, x.a) > EPS).map((x) => ref(x.e));
          say(e, 'warn', `Line ${pc.line} का ${ov.toFixed(2)} m पहले भी मापा जा चुका (${[...new Set(who)].join(', ')}) — दोहरा माप`);
        }
        if (e.type === 'ROAD') {
          const laid = (placed.PIPE.get(pc.line) || []).filter((x) => !e.date || !x.e.date || x.e.date <= e.date).map((x) => [x.a, x.b]);
          const un = uncovered([pc.a, pc.b], laid);
          if (un > EPS) say(e, 'warn', `Line ${pc.line}: ${un.toFixed(2)} m सड़क मरम्मत वहाँ जहाँ pipe ${e.date ? 'उस दिन तक ' : ''}मापी नहीं गई`);
        }
        same.push({ a: pc.a, b: pc.b, e });
        placed[e.type].set(pc.line, same);
        pc.type = e.type;
      }
      // the measured length is what is paid: pieces carry it in proportion
      const geo = pieces.reduce((s, x) => s + (x.b - x.a), 0);
      for (const pc of pieces) pc.paid = geo > 0 ? measured * (pc.b - pc.a) / geo : 0;
      if (e.type === 'ROAD') {
        if (!(e.width > 0)) say(e, 'warn', 'सड़क की चौड़ाई नहीं — क्षेत्रफल नहीं बनेगा');
        e.area = e.width > 0 ? measured * e.width : null;
      }
      e.pieces = pieces;
      e.measured = measured;
    }

    // over-measure per line (sum of what is paid against the line's length)
    const lines = new Map();
    for (const [no, ln] of ix.lines) lines.set(no, { no, from: ln.from, to: ln.to, dia: ln.dia, len: ln.len, pipePaid: 0, roadPaid: 0, roadArea: 0, laidIv: [], roadIv: [], entries: [] });
    for (const e of entries) {
      for (const pc of e.pieces) {
        const s = lines.get(pc.line);
        if (pc.type === 'PIPE') { s.pipePaid += pc.paid; s.laidIv.push([pc.a, pc.b]); }
        else { s.roadPaid += pc.paid; s.roadIv.push([pc.a, pc.b]); s.roadArea += e.width > 0 ? pc.paid * e.width : 0; }
        if (!s.entries.includes(e.idx)) s.entries.push(e.idx);
      }
    }
    for (const s of lines.values()) {
      s.laid = union(s.laidIv); s.road = union(s.roadIv);
      s.laidLen = total(s.laid); s.roadLen = total(s.road);
      s.balance = Math.max(0, s.len - s.laidLen);
      s.pct = s.len > 0 ? Math.min(100, (s.laidLen / s.len) * 100) : 0;
      s.over = s.pipePaid > s.len * (1 + tolPct / 100) + EPS;
      if (s.over) {
        for (const i of s.entries) {
          const e = entries[i];
          if (e.type === 'PIPE') say(e, 'warn', `Line ${s.no}: कुल मापी pipe ${s.pipePaid.toFixed(2)} m, line ${s.len.toFixed(2)} m (+${tolPct} % से अधिक) — अधिक माप`);
        }
      }
      delete s.laidIv; delete s.roadIv;
    }

    // RA bills
    const billMap = new Map();
    for (const e of entries) {
      if (e.status === 'error') continue;
      const k = e.bill || '(बिल नहीं)';
      if (!billMap.has(k)) billMap.set(k, { bill: k, pipeByDia: {}, roadByType: {}, entries: 0 });
      const b = billMap.get(k);
      b.entries++;
      if (e.type === 'PIPE') {
        const dias = new Set(e.pieces.map((pc) => e.dia || (lines.get(pc.line) || {}).dia || '?'));
        if (dias.size === 1) { const d = [...dias][0]; b.pipeByDia[d] = (b.pipeByDia[d] || 0) + e.measured; }
        else for (const pc of e.pieces) { const d = e.dia || lines.get(pc.line).dia || '?'; b.pipeByDia[d] = (b.pipeByDia[d] || 0) + pc.paid; }
      } else {
        const t = roadKind(e.roadType).title;
        const r = b.roadByType[t] || (b.roadByType[t] = { len: 0, area: 0 });
        r.len += e.measured; r.area += e.area || 0;
      }
    }
    const stats = {
      entries: entries.length,
      ok: entries.filter((e) => e.status === 'ok').length,
      warn: entries.filter((e) => e.status === 'warn').length,
      error: entries.filter((e) => e.status === 'error').length,
      laid: [...lines.values()].reduce((s, x) => s + x.laidLen, 0),
      design: [...lines.values()].reduce((s, x) => s + x.len, 0),
      road: [...lines.values()].reduce((s, x) => s + x.roadLen, 0),
      roadArea: [...lines.values()].reduce((s, x) => s + x.roadArea, 0)
    };
    return { entries, lines, bills: [...billMap.values()], stats };
  }

  // ---------------- RA bill abstract ----------------
  const NOBILL = '(बिल नहीं)';
  // RA-1 < RA-2 < RA-10; anything else after, by text
  function billOrder(bills) {
    const key = (b) => { const m = /(\d+)(?!.*\d)/.exec(b); return m ? Number(m[1]) : Infinity; };
    return bills.slice().sort((a, b) => (a === NOBILL) - (b === NOBILL) || key(a) - key(b) || String(a).localeCompare(String(b)));
  }
  /**
   * Abstract of one RA bill: every item (pipe by dia, road by kind) with quantity up to the previous bill, in this
   * bill and up to date, plus the design quantity and balance for pipe. Error entries never count.
   */
  function billAbstract(res, bill) {
    const order = billOrder([...new Set(res.entries.map((e) => e.bill || NOBILL))].filter((b) => b !== NOBILL));
    const pos = order.indexOf(bill);
    if (pos < 0) return null;
    const prevBills = new Set(order.slice(0, pos));
    const items = new Map();
    const item = (key, o) => { if (!items.has(key)) items.set(key, Object.assign({ key, prev: 0, now: 0, prevLen: 0, nowLen: 0 }, o)); return items.get(key); };
    const design = {};
    for (const s of res.lines.values()) { const d = s.dia || '?'; design[d] = (design[d] || 0) + s.len; }
    const lineDia = new Map([...res.lines.values()].map((s) => [s.no, s.dia]));
    const entries = [];
    for (const e of res.entries) {
      if (e.status === 'error') continue;
      const b = e.bill || NOBILL;
      const when = b === bill ? 'now' : prevBills.has(b) ? 'prev' : null;
      if (!when) continue;
      if (when === 'now') entries.push(e);
      if (e.type === 'PIPE') {
        for (const pc of e.pieces) {
          const d = e.dia || lineDia.get(pc.line) || '?';
          const it = item('PIPE|' + d, { type: 'PIPE', dia: d, unit: 'm', title: d === '?' ? 'Pipe बिछाना (Dia नहीं दिया)' : `Pipe बिछाना, Dia ${d} mm`, en: d === '?' ? 'Pipe laying (dia not given)' : `Pipe laying, ${d} mm dia` });
          it[when] += pc.paid;
        }
      } else {
        const k = roadKind(e.roadType);
        const it = item('ROAD|' + k.key, { type: 'ROAD', kind: k.key, unit: 'm²', title: `सड़क मरम्मत: ${k.title}`, en: `Road restoration: ${k.en}` });
        it[when] += e.area || 0;
        it[when + 'Len'] += e.measured || 0;
        if (!(e.width > 0)) it.noWidth = (it.noWidth || 0) + 1;
      }
    }
    const rows = [...items.values()].sort((a, b) => (a.type === b.type ? (a.type === 'PIPE' ? (Number(a.dia) || 1e9) - (Number(b.dia) || 1e9) : a.kind.localeCompare(b.kind)) : a.type === 'PIPE' ? -1 : 1));
    for (const r of rows) {
      r.upto = r.prev + r.now;
      if (r.type === 'PIPE') { r.design = design[r.dia] || null; r.balance = r.design !== null ? r.design - r.upto : null; }
      else r.uptoLen = r.prevLen + r.nowLen;
    }
    entries.sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.mb).localeCompare(String(b.mb), undefined, { numeric: true }) || String(a.page).localeCompare(String(b.page), undefined, { numeric: true }) || String(a.item).localeCompare(String(b.item), undefined, { numeric: true }));
    const lines = new Set(entries.flatMap((e) => e.pieces.map((p) => p.line)));
    return { bill, prevBills: [...prevBills], rows, entries, lines: [...lines], warnings: entries.filter((e) => e.status === 'warn').length };
  }

  // Template rows (header + two examples) for the Excel download
  const TEMPLATE_HEADERS = ['MB No', 'पृष्ठ (Page)', 'मद सं (Item)', 'दिनांक (Date)', 'प्रकार (Type: PIPE / ROAD)', 'Line No',
    'From Jn (से)', 'To Jn (तक)', 'Chainage से (m)', 'Chainage तक (m)', 'लंबाई (Length, m)', 'Dia (mm)',
    'सड़क का प्रकार (Road type)', 'चौड़ाई (Width, m)', 'RA Bill', 'मापा (Measured by)', 'जाँचा (Checked by)', 'टिप्पणी (Remarks)'];

  return { detect, toEntries, readMbFile, evaluate, union, typeOf, dateOf, junctionPath, lineIndex, roadKind, ROAD_KINDS, billOrder, billAbstract, NOBILL, TEMPLATE_HEADERS };
});
