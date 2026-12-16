/* MaapLekh — page for पड़ाव 1 (Base). Plain browser script; no network use. */
(function () {
  'use strict';
  const WL = window.WL, ML = window.ML;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '' : v.toFixed(2));

  const hooks = { draw: [], click: null, serialize: null, open: null, baseChanged: [] };
  const S = {
    fileName: '', isPdf: false, pdfBytes: null, parsed: null, network: null, unitScale: 1,
    pipes: null, junctions: null, tableSrc: {}, base: null,
    sel: null, pick: false, picked: new Set(), tab: 'lines', mode: 'base',
    view: { cx: 0, cy: 0, k: 1 }
  };

  // ---------------- small UI helpers ----------------
  let toastTimer = null;
  function toast(msg, isErr) {
    const t = $('toast');
    t.textContent = msg; t.className = isErr ? 'err' : ''; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, isErr ? 6000 : 3000);
  }
  async function busy(fn) {
    $('busy').hidden = false;
    await new Promise((r) => setTimeout(r, 30));
    try { return await fn(); } catch (e) { console.error(e); toast('गड़बड़ी: ' + (e && e.message ? e.message : e), true); return null; } finally { $('busy').hidden = true; }
  }
  // Desktop app (Tauri): saved into Downloads\MaapLekh by the app, never over an existing file. Browser: a download.
  const tauri = () => (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) ? window.__TAURI__.core.invoke : null;
  function toB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function browserDownload(name, data, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: type || 'application/octet-stream' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function download(name, data, type) {
    const invoke = tauri();
    if (!invoke) { browserDownload(name, data, type); return Promise.resolve(null); }
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : (data instanceof Uint8Array ? data : new Uint8Array(data));
    return invoke('save_file', { name, b64: toB64(bytes) }).then((r) => {
      if (r && r.ok) { toast(`सहेजी: ${r.path}`); return r.path; }
      toast(`सहेज नहीं सकी: ${(r && r.error) || '?'} — browser download से`, true);
      browserDownload(name, data, type); return null;
    }).catch((e) => { toast('सहेज नहीं सकी: ' + e, true); browserDownload(name, data, type); return null; });
  }

  // Unsaved changes: mark in the header, warn before closing
  function setDirty(v) { S.dirty = !!v; const m = document.getElementById('dirtyMark'); if (m) m.hidden = !S.dirty; }
  window.addEventListener('beforeunload', (ev) => { if (S.dirty && !tauri()) { ev.preventDefault(); ev.returnValue = ''; } });
  if (window.__TAURI__ && window.__TAURI__.event) {
    window.__TAURI__.event.listen('maaplekh-close-requested', () => {
      if (!tauri()) return;
      if (!S.dirty || confirm('कुछ बदलाव सहेजे नहीं गए हैं। बिना सहेजे बंद करें?\n(रद्द दबाकर "Project सहेजें" करें)')) tauri()('quit_app');
    });
  }
  const stem = () => (S.fileName || 'project').replace(/\.[^.]+$/, '');

  // ---------------- 1. drawing ----------------
  $('drawingFile').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    await busy(async () => {
      S.fileName = file.name;
      S.isPdf = /\.pdf$/i.test(file.name);
      S.base = null; S.network = null; S.sel = null;
      if (S.isPdf) {
        S.pdfBytes = new Uint8Array(await file.arrayBuffer());
        const info = await WL.PdfParser.inspectPdf(S.pdfBytes);
        const n = (info && info.pages && info.pages.length) || (info && info.pageCount) || 1;
        const sel = $('pdfPage'); sel.innerHTML = '';
        for (let i = 0; i < n; i++) sel.insertAdjacentHTML('beforeend', `<option value="${i}">${i + 1}</option>`);
        $('pdfPageRow').hidden = n <= 1;
        S.parsed = await WL.PdfParser.parsePDF(S.pdfBytes, { pageIndex: 0 });
      } else {
        S.parsed = WL.DxfParser.parseDXF(await file.text());
      }
      afterParse();
    });
  });
  $('pdfPage').addEventListener('change', () => busy(async () => {
    S.parsed = await WL.PdfParser.parsePDF(S.pdfBytes, { pageIndex: Number($('pdfPage').value) });
    afterParse();
  }));

  function afterParse() {
    const p = S.parsed;
    const raw = p.raw || {};
    $('drawingInfo').innerHTML = `<b>${esc(S.fileName)}</b> — ${p.layers.length} layers, ${(raw.lines || []).length} lines, ${(raw.texts || []).length} texts`;
    const list = $('layerList'); list.innerHTML = '';
    const layers = p.layers.filter((l) => l.lines > 0).sort((a, b) => (b.suggestedRole === 'pipe') - (a.suggestedRole === 'pipe') || b.lines - a.lines);
    // Pipe layers named by size (PIPE99, PIPE200 ...) are the network; then other "pipe" names; else the parser's guess
    const sized = layers.filter((l) => /^pipe[\s_-]*\d+/i.test(l.name));
    const named = layers.filter((l) => /pipe/i.test(l.name) && l.suggestedRole === 'pipe');
    // no pipe names (a PDF split by colour): the layers the pipe labels sit next to
    let guessNote = '';
    let pickList = sized.length ? sized.map((l) => l.name) : named.length ? named.map((l) => l.name) : null;
    if (!pickList) {
      const gl = ML.Linker.guessPipeLayers(p);
      if (gl && gl.pick.length) { pickList = gl.pick; guessNote = `Pipe layers: वे layers जिनके पास pipe labels हैं (${gl.labels} labels में से ${gl.ranked.filter(([n]) => gl.pick.includes(n)).reduce((x, y) => x + y[1], 0)})`; }
      else pickList = layers.filter((l) => l.suggestedRole === 'pipe').map((l) => l.name);
    }
    const pick = new Set(pickList);
    layers.sort((a, b) => pick.has(b.name) - pick.has(a.name) || b.lines - a.lines);
    for (const l of layers) {
      const col = WL.DxfParser.aciToHex ? WL.DxfParser.aciToHex(l.layerColor ?? (l.colors && l.colors[0] ? l.colors[0].aci : 7)) : '#888';
      list.insertAdjacentHTML('beforeend', `<label><input type="checkbox" data-layer="${esc(l.name)}" ${pick.has(l.name) ? 'checked' : ''}><i style="background:${esc(col)}"></i>${esc(l.name)}<span class="cnt">${l.lines}</span></label>`);
    }
    $('unitScale').value = p.suggestedScale || 1;
    $('netInfo').textContent = guessNote;
    $('layerBox').hidden = false;
    $('runLink').disabled = true;
    renderAll();
  }

  $('buildNet').addEventListener('click', () => busy(async () => {
    const pipeLayers = [...document.querySelectorAll('#layerList input:checked')].map((c) => c.dataset.layer);
    if (!pipeLayers.length) { toast('कम से कम एक pipe layer चुनें', true); return; }
    S.unitScale = Number($('unitScale').value) || 1;
    S.network = WL.DxfParser.buildNetworkFromDXF(S.parsed, { pipeLayers, unitScale: S.unitScale });
    makeBackground(pipeLayers);
    setDirty(true);
    if (!S.network || !S.network.ok) { toast('Network नहीं बन सका', true); S.network = null; return; }
    const L = S.network.links.reduce((s, l) => s + ML.Geom.length(l.pts), 0);
    $('netInfo').textContent = `${S.network.nodes.length} junctions, ${S.network.links.length} टुकड़े, कुल ${(L / 1000).toFixed(3)} km`;
    S.base = null; S.sel = null;
    $('runLink').disabled = false;
    fitView(); renderAll();
  }));

  // ---------------- 2. tables ----------------
  async function takeTables(name, data) {
    const found = await ML.Tables.readTableFile(name, data);
    if (!found.length) { toast(`${name}: pipe या junction table नहीं पहचानी (शीर्षक: Label / Start Node / Stop Node / Length … या X, Y)`, true); return; }
    for (const t of found) {
      if (t.kind === 'pipe') S.pipes = t.items; else S.junctions = t.items;
      S.tableSrc[t.kind] = { name, sheet: t.sheet, n: t.items.length, headers: Object.entries(t.det.cols).map(([k, i]) => `${k}=${t.det.headers[i]}`).join(', ') };
    }
    showTables();
  }
  function showTables() {
    const parts = [];
    for (const k of ['pipe', 'junction']) {
      const s = S.tableSrc[k];
      if (!s) continue;
      parts.push(`<div><b>${k === 'pipe' ? 'Pipe table' : 'Junction table'}:</b> ${s.n} पंक्तियाँ — ${esc(s.name)}${s.sheet !== s.name ? ' / ' + esc(s.sheet) : ''} <a href="#" data-clear="${k}">हटाएँ</a><br><span class="muted">${esc(s.headers)}</span></div>`);
    }
    $('tableInfo').innerHTML = parts.length ? parts.join('') : 'Table न दें तो Line No / Junction No drawing के texts से लिए जाएँगे।';
  }
  $('tableInfo').addEventListener('click', (ev) => {
    const k = ev.target.dataset && ev.target.dataset.clear;
    if (!k) return;
    ev.preventDefault();
    if (k === 'pipe') S.pipes = null; else S.junctions = null;
    delete S.tableSrc[k]; showTables();
  });
  $('tableFile').addEventListener('change', async (ev) => {
    const files = [...ev.target.files]; ev.target.value = '';
    await busy(async () => {
      for (const f of files) await takeTables(f.name, /\.xlsx$/i.test(f.name) ? new Uint8Array(await f.arrayBuffer()) : await f.text());
    });
  });
  $('pasteRead').addEventListener('click', () => busy(() => takeTables('paste', $('pasteBox').value)));

  // ---------------- 3. linking ----------------
  $('runLink').addEventListener('click', () => busy(async () => {
    if (S.base && S.base.locked) { toast('Base lock है — पहले lock हटाएँ', true); return; }
    setDirty(true);
    S.base = ML.Linker.buildBase({
      parsed: S.parsed, network: S.network, unitScale: S.unitScale, pipes: S.pipes, junctions: S.junctions,
      opts: { textRadius: Number($('optText').value) || null, jnTol: Number($('optJn').value) || 1, lenTolPct: Number($('optLen').value) || 2 }
    });
    S.sel = null;
    renderAll();
    const st = S.base.stats;
    toast(`${st.linked} / ${st.lines} lines जुड़ीं`);
  }));

  function renderStats() {
    const b = S.base;
    if (!b) { $('stats').innerHTML = ''; return; }
    const st = b.stats;
    const by = Object.entries(st.byMatch).map(([k, v]) => `${({ label: 'label से', junctions: 'junctions से', drawing: 'drawing से', auto: 'अस्थायी', manual: 'हाथ से', none: 'नहीं' })[k] || k}: ${v}`).join(' · ');
    $('stats').innerHTML =
      `<span class="chip">${st.mode === 'table' ? 'Table के अनुसार' : 'केवल drawing'}</span>` +
      `<span class="chip ok">ठीक ${st.ok}</span><span class="chip warn">चेतावनी ${st.warn}</span><span class="chip err">नहीं जुड़ी ${st.error}</span>` +
      `<span class="chip">Junctions ${st.junctionsFound}/${st.junctions}</span>` +
      (st.unusedLinks ? `<span class="chip">drawing के ${st.unusedLinks} टुकड़े बाहर</span>` : '') +
      `<div class="muted" style="width:100%">${esc(by)} · label खोज-दूरी ${b.opts.textRadius ? b.opts.textRadius.toFixed(1) : '?'} m</div>` +
      (st.scaleHint && Math.abs(st.scaleHint.ratio - 1) > 0.02 && S.parsed && !b.locked
        ? `<div class="hint">${st.mode === 'table' ? 'Table' : 'Drawing में लिखी'} लंबाइयाँ drawing की रेखाओं से ×${st.scaleHint.ratio.toFixed(4)} हैं (${st.scaleHint.agree}/${st.scaleHint.of} lines में यही अनुपात)। Drawing का scale गलत लगता है। <button id="applyScale" class="btn small">Scale ×${st.scaleHint.ratio.toFixed(4)} लगाकर फिर जोड़ें</button></div>`
        : '');
  }
  $('stats').addEventListener('click', (ev) => {
    if (ev.target.id !== 'applyScale' || !S.base || !S.base.stats.scaleHint) return;
    const r = S.base.stats.scaleHint.ratio;
    $('unitScale').value = +(S.unitScale * r).toPrecision(8);
    $('buildNet').click();
    setTimeout(() => $('runLink').click(), 120);
  });

  // ---------------- result tables ----------------
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    S.tab = b.dataset.tab;
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $('tabLines').hidden = S.tab !== 'lines'; $('tabIssues').hidden = S.tab !== 'issues'; $('tabJns').hidden = S.tab !== 'jns';
  }));
  $('search').addEventListener('input', renderTables);
  $('statusFilter').addEventListener('change', renderTables);

  const MATCH_HI = { label: 'label', junctions: 'junctions', drawing: 'drawing', auto: 'अस्थायी', manual: 'हाथ से', none: '—' };
  function renderTables() {
    const b = S.base;
    $('resultBox').hidden = !b; $('saveBox').hidden = !b;
    if (!b) return;
    const q = ML.Tables.normLabel($('search').value || '').toUpperCase();
    const qs = ($('search').value || '').trim().toUpperCase();
    const sf = $('statusFilter').value;
    const hit = (s) => !qs || String(s || '').toUpperCase().includes(qs) || (q && String(s || '').toUpperCase() === q);
    const rows = b.lines.filter((l) => (!sf || l.status === sf) && (hit(l.no) || hit(l.from) || hit(l.to)));
    $('tabLines').innerHTML = `<table><thead><tr><th></th><th>Line</th><th>From</th><th>To</th><th>Dia</th><th>Table m</th><th>Drawing m</th><th>%</th><th>जुड़ाव</th><th>टिप्पणी</th></tr></thead><tbody>` +
      rows.slice(0, 3000).map((l) => `<tr data-line="${esc(l.no)}" class="${l.no === S.sel ? 'sel' : ''}"><td><span class="dot ${l.status}"></span></td><td>${esc(l.no)}</td><td>${esc(l.from)}</td><td>${esc(l.to)}</td><td class="num">${esc(l.dia ?? '')}</td><td class="num">${f2(l.designLen)}</td><td class="num">${f2(l.geomLen)}</td><td class="num">${l.lenDiffPct !== undefined ? l.lenDiffPct.toFixed(1) : ''}</td><td>${esc(MATCH_HI[l.match] || l.match)}</td><td class="note">${esc(l.notes.join('; '))}</td></tr>`).join('') +
      `</tbody></table>` + (rows.length > 3000 ? `<div class="muted">पहली 3000 दिखाई गईं — खोज से छाँटें</div>` : '');
    const iss = b.issues.filter((i) => (!sf || i.level === sf) && (!qs || hit(i.line) || hit(i.jn) || i.msg.toUpperCase().includes(qs)));
    const order = { error: 0, warn: 1, info: 2 };
    iss.sort((a, c) => order[a.level] - order[c.level]);
    $('issueCount').textContent = `(${b.issues.length})`;
    $('tabIssues').innerHTML = iss.length ? `<table><tbody>` + iss.map((i, k) => `<tr data-issue="${k}" data-line="${esc(i.line || '')}"><td><span class="dot ${i.level}"></span></td><td class="note" style="color:inherit">${esc(i.msg)}</td></tr>`).join('') + `</tbody></table>` : '<div class="muted" style="padding:8px">कोई समस्या नहीं</div>';
    $('tabIssues')._list = iss;
    const js = b.junctions.filter((j) => hit(j.no));
    $('tabJns').innerHTML = `<table><thead><tr><th></th><th>Junction</th><th>X</th><th>Y</th><th>GL</th><th>कहाँ से</th></tr></thead><tbody>` +
      js.slice(0, 3000).map((j) => `<tr data-jn="${esc(j.no)}"><td><span class="dot ${j.found ? 'ok' : 'error'}"></span></td><td>${esc(j.no)}</td><td class="num">${f2(j.x)}</td><td class="num">${f2(j.y)}</td><td class="num">${f2(j.gl)}</td><td>${esc(j.source)}</td></tr>`).join('') + `</tbody></table>`;
  }
  $('tabLines').addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-line]'); if (tr) selectLine(tr.dataset.line, true); });
  $('tabIssues').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-issue]'); if (!tr) return;
    const i = $('tabIssues')._list[Number(tr.dataset.issue)];
    if (i.line) selectLine(i.line, true);
    else if (i.x !== undefined && i.x !== null) { zoomTo(i.x, i.y, 40); }
  });
  $('tabJns').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-jn]'); if (!tr) return;
    const j = S.base.junctions.find((x) => x.no === tr.dataset.jn);
    if (j && j.x !== null) zoomTo(j.x, j.y, 60);
  });

  function selectLine(no, zoom) {
    S.sel = no;
    const l = S.base.lines.find((x) => x.no === no);
    if (zoom && l && l.pts && l.pts.length) {
      const xs = l.pts.map((p) => p.x), ys = l.pts.map((p) => p.y);
      fitBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 0.35);
    }
    renderManual(); renderTables(); draw();
  }

  // ---------------- manual linking ----------------
  function renderManual() {
    const b = S.base;
    const l = b && S.sel ? b.lines.find((x) => x.no === S.sel) : null;
    const box = $('manualBox');
    box.hidden = !l || b.locked;
    if (!l) return;
    $('manualText').innerHTML = `<b>${esc(l.no)}</b> (${esc(l.from)} → ${esc(l.to)}${l.designLen ? ', ' + f2(l.designLen) + ' m' : ''}) — ` +
      (S.pick ? `नक्शे पर इस line के हिस्सों पर click करें (${S.picked.size} चुने), फिर "यह जोड़ें"।` : (l.pts ? 'गलत जुड़ी हो तो drawing पर हाथ से चुनें।' : 'drawing से नहीं जुड़ी — हाथ से चुनें।'));
    $('pickStart').hidden = S.pick; $('pickApply').hidden = !S.pick; $('pickCancel').hidden = !S.pick;
  }
  $('pickStart').addEventListener('click', () => {
    const l = S.base.lines.find((x) => x.no === S.sel);
    S.pick = true; S.picked = new Set(l && l.linkIds ? l.linkIds : []);
    $('map').classList.add('pick'); renderManual(); draw();
  });
  $('pickCancel').addEventListener('click', endPick);
  function endPick() { S.pick = false; S.picked = new Set(); $('map').classList.remove('pick'); renderManual(); draw(); }
  $('pickApply').addEventListener('click', () => {
    const r = ML.Linker.manualLink(S.base, S.network, S.sel, [...S.picked]);
    if (!r.ok) { toast(r.msg, true); return; }
    endPick(); renderStats(); renderTables(); draw();
    toast(`${S.sel} हाथ से जोड़ी गई`);
    setDirty(true);
  });

  // ---------------- 4. save / open / lock ----------------
  $('lockBase').addEventListener('change', (ev) => {
    setDirty(true);
    if (!S.base) return;
    if (ev.target.checked && S.base.stats.error > 0 && !confirm(`${S.base.stats.error} lines अभी नहीं जुड़ीं। फिर भी lock करें?`)) { ev.target.checked = false; return; }
    S.base.locked = ev.target.checked;
    S.base.lockedAt = S.base.locked ? new Date().toISOString() : null;
    if (S.base.locked) endPick();
    $('runLink').disabled = S.base.locked || !S.network;
    renderManual();
  });
  $('saveBase').addEventListener('click', async () => {
    const b = S.base;
    const doc = {
      app: 'MaapLekh', kind: 'base', version: 1, saved: new Date().toISOString(),
      drawing: { name: S.fileName, unitScale: S.unitScale, pipeLayers: [...document.querySelectorAll('#layerList input:checked')].map((c) => c.dataset.layer) },
      tables: { pipe: S.tableSrc.pipe || null, junction: S.tableSrc.junction || null },
      network: { nodes: S.network.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })), links: S.network.links.map((l) => ({ id: l.id, from: l.from, to: l.to, pts: l.pts.map((p) => ({ x: p.x, y: p.y })) })) },
      base: b
    };
    if (hooks.serialize) { const mb = hooks.serialize(); if (mb) { doc.mb = mb; doc.kind = 'project'; } }
    const ok = await download(`${stem()}.maaplekh-base.json`, JSON.stringify(doc), 'application/json');
    if (ok !== false) setDirty(false);
  });
  $('saveReport').addEventListener('click', () => {
    const b = S.base;
    const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const out = ['Line No,From,To,Dia,Table Length (m),Drawing Length (m),Diff %,Matched by,Status,Notes'];
    for (const l of b.lines) out.push([l.no, l.from, l.to, l.dia ?? '', f2(l.designLen), f2(l.geomLen), l.lenDiffPct !== undefined ? l.lenDiffPct.toFixed(2) : '', l.match, l.status, ML.I18n.t(l.notes.join('; '))].map(q).join(','));
    out.push('', 'Level,Problem');
    for (const i of b.issues) out.push([i.level, ML.I18n.t(i.msg)].map(q).join(','));
    download(`${stem()}-linking-report.csv`, '﻿' + out.join('\r\n'), 'text/csv');
  });
  $('openBase').addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    await busy(async () => {
      const doc = JSON.parse(await f.text());
      if (!doc || doc.app !== 'MaapLekh' || (doc.kind !== 'base' && doc.kind !== 'project') || !doc.base || !doc.network) throw new Error('यह MaapLekh की base / project file नहीं');
      S.fileName = doc.drawing && doc.drawing.name || f.name;
      S.network = doc.network; S.base = doc.base; S.unitScale = doc.drawing.unitScale || 1;
      S.parsed = null; S.sel = null; S.bg = null;
      S.tableSrc = {}; if (doc.tables.pipe) S.tableSrc.pipe = doc.tables.pipe; if (doc.tables.junction) S.tableSrc.junction = doc.tables.junction;
      $('drawingInfo').innerHTML = `<b>${esc(S.fileName)}</b> — सहेजी base से खोली (${esc(doc.saved || '')})`;
      $('layerBox').hidden = true; showTables();
      $('lockBase').checked = !!S.base.locked;
      $('runLink').disabled = true;
      fitView(); renderAll();
      if (hooks.open) hooks.open(doc);
      setDirty(false);
    });
  });

  // ---------------- map ----------------
  const cv = $('map'), ctx = cv.getContext('2d');
  function resize() {
    const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  window.addEventListener('resize', resize);
  const W = () => cv.getBoundingClientRect().width, H = () => cv.getBoundingClientRect().height;
  const sx = (x) => (x - S.view.cx) * S.view.k + W() / 2;
  const sy = (y) => H() / 2 - (y - S.view.cy) * S.view.k;
  const wx = (px) => (px - W() / 2) / S.view.k + S.view.cx;
  const wy = (py) => S.view.cy - (py - H() / 2) / S.view.k;

  function fitBox(x0, y0, x1, y1, pad) {
    const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
    S.view.cx = (x0 + x1) / 2; S.view.cy = (y0 + y1) / 2;
    S.view.k = Math.min(W() / (w * (1 + pad * 2)), H() / (h * (1 + pad * 2)));
    draw();
  }
  function fitView() {
    if (!S.network || !S.network.nodes.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of S.network.nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    fitBox(x0, y0, x1, y1, 0.05);
  }
  function zoomTo(x, y, halfW) { fitBox(x - halfW, y - halfW, x + halfW, y + halfW, 0); }
  $('fit').addEventListener('click', fitView);
  $('showLabels').addEventListener('change', draw);

  function path(pts) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y))));
  }
  function draw() {
    const w = W(), h = H();
    ctx.clearRect(0, 0, w, h);
    if (!S.network) {
      ctx.fillStyle = '#94a3b8'; ctx.font = '15px "Segoe UI", "Nirmala UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(ML.I18n.t('बाईं ओर से drawing खोलें, या पहले सहेजी Base'), w / 2, h / 2);
      return;
    }
    const b = S.base;
    const lineOfLink = new Map();
    if (b) for (const l of b.lines) for (const id of l.linkIds || []) lineOfLink.set(id, l);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // the drawing's other lines and its own texts, faint (only while the drawing is open in this session)
    drawBackground(w, h);
    // drawing links not in any line
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.4;
    for (const l of S.network.links) { if (lineOfLink.has(l.id)) continue; path(l.pts); ctx.stroke(); }
    // base lines
    if (b) {
      const mbMode = S.mode === 'mb';
      for (const l of b.lines) {
        if (!l.pts || !l.pts.length) continue;
        ctx.strokeStyle = mbMode ? '#94a3b8' : (l.status === 'ok' ? '#2563eb' : '#f59e0b');
        ctx.lineWidth = mbMode ? 2 : 2.4; path(l.pts); ctx.stroke();
      }
      for (const h of hooks.draw) h();
      const s = !mbMode && S.sel && b.lines.find((x) => x.no === S.sel);
      if (s && s.pts && !S.pick) {
        ctx.strokeStyle = '#d946ef55'; ctx.lineWidth = 11; path(s.pts); ctx.stroke();
        ctx.strokeStyle = '#d946ef'; ctx.lineWidth = 4; path(s.pts); ctx.stroke();
        // From end marker: chainage 0
        const p0 = s.pts[0];
        ctx.fillStyle = '#d946ef'; ctx.beginPath(); ctx.arc(sx(p0.x), sy(p0.y), 6, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (S.pick) {
      ctx.strokeStyle = '#d946ef'; ctx.lineWidth = 5;
      for (const id of S.picked) { const l = S.network.links.find((x) => x.id === id); if (l) { path(l.pts); ctx.stroke(); } }
    }
    // junctions + labels
    const vis = (x, y) => { const X = sx(x), Y = sy(y); return X > -20 && X < w + 20 && Y > -20 && Y < h + 20; };
    const jns = b ? b.junctions.filter((j) => j.found && j.x !== null && vis(j.x, j.y)) : [];
    ctx.fillStyle = '#0f172a';
    for (const j of jns) { ctx.beginPath(); ctx.arc(sx(j.x), sy(j.y), 2.6, 0, Math.PI * 2); ctx.fill(); }
    if ($('showLabels').checked && b) {
      ctx.font = '11.5px "Segoe UI", "Nirmala UI", sans-serif'; ctx.textAlign = 'left';
      if (jns.length < 600) {
        ctx.fillStyle = '#0f172a';
        for (const j of jns) ctx.fillText(j.no, sx(j.x) + 4, sy(j.y) - 4);
      }
      const ls = b.lines.filter((l) => l.pts && l.pts.length && l.geomLen * S.view.k > 50);
      if (ls.length < 600) {
        ctx.textAlign = 'center';
        for (const l of ls) {
          const m = ML.Geom.pointAt(l.pts, l.geomLen / 2);
          if (!vis(m.x, m.y)) continue;
          const t = l.no, tw = ctx.measureText(t).width + 6;
          ctx.fillStyle = '#ffffffd0'; ctx.fillRect(sx(m.x) - tw / 2, sy(m.y) - 8, tw, 15);
          ctx.fillStyle = S.mode === 'mb' ? '#334155' : (l.status === 'ok' ? '#1d4ed8' : '#b45309');
          ctx.fillText(t, sx(m.x), sy(m.y) + 4);
        }
      }
    }
  }

  // ---------------- drawing background: other lines + texts ----------------
  function makeBackground(pipeLayers) {
    S.bg = null;
    if (!S.parsed || !S.parsed.raw) return;
    const k = S.unitScale || 1, pipe = new Set(pipeLayers);
    const lines = [];
    for (const l of S.parsed.raw.lines || []) {
      if (pipe.has(l.layer) || !l.pts || l.pts.length < 2) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const pts = l.pts.map((q) => { const x = q.x * k, y = q.y * k; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; return { x, y }; });
      lines.push({ pts, x0, y0, x1, y1 });
    }
    const texts = (S.parsed.raw.texts || []).filter((t) => String(t.text || '').trim()).map((t) => ({ x: t.x * k, y: t.y * k, h: (t.height || 0) * k, rot: t.rotation || 0, text: String(t.text).trim() }));
    // texts without a height (many PDFs): take 1/3 of the usual gap between a junction label and its junction
    const hs = texts.map((t) => t.h).filter((x) => x > 0).sort((a, b) => a - b);
    const hDefault = hs.length ? hs[hs.length >> 1] : 1.6;
    for (const t of texts) if (!(t.h > 0)) t.h = hDefault;
    S.bg = { lines, texts };
  }
  function drawBackground(w, h) {
    if (!S.bg || !$('showLabels').checked) return;
    const vx0 = wx(0), vx1 = wx(w), vy0 = wy(h), vy1 = wy(0);
    ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1;
    let n = 0;
    for (const l of S.bg.lines) {
      if (l.x1 < vx0 || l.x0 > vx1 || l.y1 < vy0 || l.y0 > vy1) continue;
      path(l.pts); ctx.stroke();
      if (++n > 40000) break;
    }
    const vis = S.bg.texts.filter((t) => t.x >= vx0 && t.x <= vx1 && t.y >= vy0 && t.y <= vy1);
    const px = (t) => Math.max(8, Math.min(18, t.h * S.view.k));
    if (!vis.length || vis.length > 1500 || (vis[0].h * S.view.k) < 4) return; // zoom in to read them
    ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    for (const t of vis) {
      ctx.save(); ctx.translate(sx(t.x), sy(t.y)); if (t.rot) ctx.rotate(-t.rot * Math.PI / 180);
      ctx.font = `${px(t)}px "Segoe UI", "Nirmala UI", sans-serif`; ctx.fillText(t.text, 0, 0); ctx.restore();
    }
  }

  // pan / zoom / click
  let drag = null;
  cv.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: S.view.cx, cy: S.view.cy, moved: false }; });
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    S.view.cx = drag.cx - dx / S.view.k; S.view.cy = drag.cy + dy / S.view.k; draw();
  });
  window.addEventListener('mouseup', (e) => {
    if (drag && !drag.moved && e.target === cv) onClick(e);
    drag = null;
  });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const x = wx(px), y = wy(py);
    S.view.k *= e.deltaY < 0 ? 1.2 : 1 / 1.2;
    S.view.cx = x - (px - W() / 2) / S.view.k; S.view.cy = y + (py - H() / 2) / S.view.k;
    draw();
  }, { passive: false });

  function nearestLink(px, py) {
    const x = wx(px), y = wy(py), tol = 8 / S.view.k;
    let best = null, bd = Infinity;
    for (const l of S.network.links) {
      const d = ML.Geom.distToPolyline(x, y, l.pts).dist;
      if (d < bd) { bd = d; best = l; }
    }
    return bd <= tol ? best : null;
  }
  function onClick(e) {
    if (!S.network) return;
    const r = cv.getBoundingClientRect();
    const l = nearestLink(e.clientX - r.left, e.clientY - r.top);
    if (S.pick) {
      if (!l) return;
      if (S.picked.has(l.id)) S.picked.delete(l.id); else S.picked.add(l.id);
      renderManual(); draw(); return;
    }
    if (S.mode === 'mb') { if (hooks.click) hooks.click(l); return; }
    if (!S.base || !l) return;
    const line = S.base.lines.find((x) => (x.linkIds || []).includes(l.id));
    if (line) {
      selectLine(line.no, false);
      const tr = document.querySelector(`#tabLines tr[data-line="${CSS.escape(line.no)}"]`);
      if (tr) tr.scrollIntoView({ block: 'nearest' });
    } else toast('यह हिस्सा किसी Line में नहीं');
  }

  function renderAll() { renderStats(); renderTables(); renderManual(); draw(); for (const h of hooks.baseChanged) h(); }
  if (tauri()) tauri()('page_ready').catch(() => {});
  window.MLUI = { S, hooks, setDirty, draw, fitBox, fitView, zoomTo, toast, busy, download, esc, f2, sx, sy, wx, wy, ctx, path, stem, renderAll };
  resize();
})();
