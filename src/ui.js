/* MaapLekh — page for पड़ाव 1 (Base). Plain browser script; no network use. */
(function () {
  'use strict';
  const WL = window.WL, ML = window.ML;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '' : v.toFixed(2));

  const hooks = { selChanged: null, draw: [], after: [], click: null, baseClick: null, selectJunction: null, serialize: null, open: null, baseChanged: [], mapPickOnce: null };
  const S = {
    fileName: '', isPdf: false, pdfBytes: null, parsed: null, network: null, unitScale: 1,
    pipes: null, junctions: null, tableSrc: {}, base: null,
    geo: null, fieldRecords: [],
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

  // ---------------- the original PDF page, for the preview (pdf.js) ----------------
  function clearPdf() {
    if (S.pdfImg && S.pdfImg.img && S.pdfImg.img.close) S.pdfImg.img.close();
    if (S.pdfTile && S.pdfTile.img && S.pdfTile.img.close) S.pdfTile.img.close();
    S.pdfPage = null; S.pdfImg = null; S.pdfTile = null;
  }
  async function loadPdfPage(bytes, pageIndex) {
    clearPdf();
    if (!bytes || !window.pdfjsLib) return;
    try {
      if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      const doc = await window.pdfjsLib.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
      S.pdfPage = await doc.getPage((pageIndex || 0) + 1);
      renderWholePage(S.pdfPage);
    } catch (e) { console.warn('pdf.js', e); S.pdfPage = null; }
  }
  // The whole page once, large (long side ~7000 px), kept as an image: the preview only cuts from it, so panning
  // never shows anything loading. Done in the background right after the drawing opens.
  async function renderWholePage(page) {
    S.pdfImg = null; S.pdfImgBusy = true; draw();
    try {
      const v1 = page.getViewport({ scale: 1 });
      const scale = Math.min(7000 / Math.max(v1.width, v1.height), 8);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const cc = c.getContext('2d');
      cc.fillStyle = '#ffffff'; cc.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: cc, viewport: vp }).promise;
      const img = window.createImageBitmap ? await createImageBitmap(c) : c;
      if (S.pdfPage === page) S.pdfImg = { img, vp, scale };
    } catch (e) { console.warn('pdf page image', e); }
    S.pdfImgBusy = false; draw();
  }

  // ---------------- 1. drawing ----------------
  $('drawingFile').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    const attachOnly = S.base && !S.parsed && confirm('खुले project में यह drawing सिर्फ़ "मूल drawing" (preview और पृष्ठभूमि) के लिए जोड़ें? Base और MB entries नहीं बदलेंगी।\n(रद्द = नई drawing से नया base)');
    if (attachOnly) {
      await busy(async () => {
        const isPdf = /\.pdf$/i.test(file.name);
        const bytes = isPdf ? new Uint8Array(await file.arrayBuffer()) : null;
        S.parsed = isPdf ? await WL.PdfParser.parsePDF(bytes, { pageIndex: 0 }) : WL.DxfParser.parseDXF(await file.text());
        S.pdfBytes = bytes; clearPdf();
        makeLayers(); draw();
        if (isPdf) loadPdfPage(bytes, 0);
        toast(`मूल drawing जुड़ी: ${file.name}`);
      });
      return;
    }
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
        loadPdfPage(S.pdfBytes, 0);
      } else {
        S.pdfBytes = null; clearPdf();
        S.parsed = WL.DxfParser.parseDXF(await file.text());
      }
      afterParse();
    });
  });
  $('pdfPage').addEventListener('change', () => busy(async () => {
    S.parsed = await WL.PdfParser.parsePDF(S.pdfBytes, { pageIndex: Number($('pdfPage').value) });
    loadPdfPage(S.pdfBytes, Number($('pdfPage').value));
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
    // no pipe names (a PDF split by colour): the layers the pipe labels sit next to (excluding flanking road edges)
    let guessNote = '', roadEdgeSet = new Set(), roadTypeMap = {};
    const survBtn = $('buildSurveyNet');
    if (survBtn) { survBtn.classList.remove('primary'); survBtn.classList.add('ghost'); }
    let pickList = sized.length ? sized.map((l) => l.name) : named.length ? named.map((l) => l.name) : null;
    if (!pickList) {
      const gl = ML.Linker.guessPipeLayers(p);
      if (gl && gl.roadEdgeLayers) roadEdgeSet = new Set(gl.roadEdgeLayers);
      if (gl && gl.pick.length) {
        pickList = gl.pick;
        const hits = gl.ranked.filter(([n]) => gl.pick.includes(n)).reduce((x, y) => x + y[1], 0);
        guessNote = `Pipe layers: वे layers जिनके पास pipe labels हैं (${gl.labels} labels में से ${hits})` +
          (roadEdgeSet.size ? ` · ${roadEdgeSet.size} सड़क किनारी layers बाहर रखीं` : '');
      } else if (ML.Road) {
        const surv = ML.Road.detectSurveyRoadLayers(p);
        if (surv && surv.isSurvey) {
          pickList = surv.pick;
          roadEdgeSet = new Set(surv.pick);
          roadTypeMap = surv.roadTypeByLayer || {};
          if (survBtn) { survBtn.classList.remove('ghost'); survBtn.classList.add('primary'); }
          guessNote = `सर्वे ड्राइंग पहचानी गई (${surv.pick.length} सड़क layers चुनीं · ${surv.lenLabels} L-लेबल · ${surv.glCount} GL) — "सड़क से सेंटरलाइन बनाएं" दबाएँ`;
        } else pickList = layers.filter((l) => l.suggestedRole === 'pipe').map((l) => l.name);
      } else pickList = layers.filter((l) => l.suggestedRole === 'pipe').map((l) => l.name);
    } else if (ML.Road) {
      const info = ML.Road.analyzeLayers(raw.lines || [], raw.points || [], { minDist: 0.4 / (p.suggestedScale || 1), maxDist: 15 / (p.suggestedScale || 1) });
      for (const [nm, v] of info) if (v.isRoadEdge) roadEdgeSet.add(nm);
    }
    const pick = new Set(pickList);
    layers.sort((a, b) => pick.has(b.name) - pick.has(a.name) || b.lines - a.lines);
    for (const l of layers) {
      const col = WL.DxfParser.aciToHex ? WL.DxfParser.aciToHex(l.layerColor ?? (l.colors && l.colors[0] ? l.colors[0].aci : 7)) : '#888';
      const rt = roadTypeMap[l.name];
      const tag = roadEdgeSet.has(l.name)
        ? (rt ? ` <span class="muted">(सड़क किनारी · ${esc(rt)})</span>` : ' <span class="muted">(सड़क किनारी)</span>')
        : '';
      list.insertAdjacentHTML('beforeend', `<label><input type="checkbox" data-layer="${esc(l.name)}" ${pick.has(l.name) ? 'checked' : ''}><i style="background:${esc(col)}"></i>${esc(l.name)}${tag}<span class="cnt">${l.lines}</span></label>`);
    }
    $('unitScale').value = p.suggestedScale || 1;
    $('netInfo').textContent = guessNote;
    $('layerBox').hidden = false;
    $('runLink').disabled = true;
    S.network = null; S.base = null; S.geo = null; S.fieldRecords = []; S.layersStale = false; S.hoverLayer = null; S.roadEdgeLayers = roadEdgeSet;
    makeLayers();
    fitView(); renderAll();
  }
  // Live: ticking a layer redraws at once; pointing at a row lights that layer up on the map
  $('layerList').addEventListener('change', () => {
    if (S.network) {
      S.layersStale = true;
      $('runLink').disabled = true;
      $('netInfo').textContent = 'Pipe layers बदलीं — नक्शे पर नई पसंद दिख रही है; "Network बनाएं" फिर दबाएँ।';
    }
    draw();
  });
  $('layerList').addEventListener('mouseover', (ev) => {
    const lab = ev.target.closest('label'); if (!lab) return;
    const name = lab.querySelector('input').dataset.layer;
    if (S.hoverLayer !== name) { S.hoverLayer = name; draw(); }
  });
  $('layerList').addEventListener('mouseleave', () => { if (S.hoverLayer) { S.hoverLayer = null; draw(); } });
  $('unitScale').addEventListener('change', () => { if (S.parsed) { S.unitScale = Number($('unitScale').value) || 1; makeLayers(); fitView(); } });

  $('buildNet').addEventListener('click', () => busy(async () => {
    const pipeLayers = [...document.querySelectorAll('#layerList input:checked')].map((c) => c.dataset.layer);
    if (!pipeLayers.length) { toast('कम से कम एक pipe layer चुनें', true); return; }
    S.unitScale = Number($('unitScale').value) || 1;
    if (!S.layers || S.layersScale !== S.unitScale) makeLayers();
    let parsedForNet = S.parsed;
    let pipeLayersToUse = pipeLayers;
    let strippedCount = 0, strippedKm = 0;
    let rescuedCount = 0;
    if ($('stripRoadEdges') && $('stripRoadEdges').checked && ML.Road) {
      const allLines = (S.parsed.raw && S.parsed.raw.lines) || [];
      const rawPoints = (S.parsed.raw && S.parsed.raw.points) || [];
      const chosen = new Set(pipeLayers);
      const resc = ML.Road.rescueConnectedPipes(allLines, chosen, rawPoints, {
        circleTol: 0.7 / S.unitScale,
        minSpan: 1.5 / S.unitScale,
        minLen: 2.5 / S.unitScale,
        oneEndMinLen: 4.0 / S.unitScale,
        roadEdgeLayers: S.roadEdgeLayers
      });
      rescuedCount = resc.rescued.length;
      const layerLines = allLines.filter((l) => chosen.has(l.layer)).concat(resc.rescued);
      const res = ML.Road.stripFlankingRoadEdges(layerLines, rawPoints, {
        minDist: 0.4 / S.unitScale,
        maxDist: 8 / S.unitScale,
        snapTol: 0.6 / S.unitScale,
        circleTol: 0.7 / S.unitScale
      });
      strippedCount = res.stats.removed;
      strippedKm = res.stats.removedLen * S.unitScale / 1000;
      if (strippedCount > 0 || rescuedCount > 0) {
        pipeLayersToUse = [...new Set(pipeLayers.concat(resc.rescuedLayers))];
        const keepLayersSet = new Set(pipeLayersToUse);
        const otherLines = allLines.filter((l) => !keepLayersSet.has(l.layer));
        parsedForNet = Object.assign({}, S.parsed, { raw: Object.assign({}, S.parsed.raw, { lines: otherLines.concat(res.kept) }) });
      }
    }
    S.network = WL.DxfParser.buildNetworkFromDXF(parsedForNet, { pipeLayers: pipeLayersToUse, unitScale: S.unitScale });
    S.layersStale = false;
    setDirty(true);
    if (!S.network || !S.network.ok) { toast('Network नहीं बन सका', true); S.network = null; return; }
    const L = S.network.links.reduce((s, l) => s + ML.Geom.length(l.pts), 0);
    $('netInfo').textContent = `${S.network.nodes.length} junctions, ${S.network.links.length} टुकड़े, कुल ${(L / 1000).toFixed(3)} km` +
      (strippedCount ? ` · ${strippedCount} सड़क किनारी हटाईं (${strippedKm.toFixed(3)} km)` : '') +
      (rescuedCount ? ` · ${rescuedCount} मिक्स-लेयर पाइप जोड़ीं` : '');
    S.base = null; S.sel = null;
    $('runLink').disabled = false;
    fitView(); renderAll();
  }));

  $('buildSurveyNet').addEventListener('click', () => busy(async () => {
    if (!S.parsed || !ML.Road) return;
    const allRawLines = (S.parsed.raw && S.parsed.raw.lines) || [];
    const checked = [...document.querySelectorAll('#layerList input:checked')].map((c) => c.dataset.layer);
    const chosen = new Set(checked.length ? checked : [...document.querySelectorAll('#layerList input')].map((c) => c.dataset.layer));
    const roadLines = allRawLines.filter((l) => chosen.has(l.layer));
    S.unitScale = Number($('unitScale').value) || 1;
    if (!S.layers || S.layersScale !== S.unitScale) makeLayers();
    const ext = ML.Road.extractRoadCenterlines(roadLines, (S.parsed.raw && S.parsed.raw.texts) || [], { unitScale: S.unitScale, allRawLines });
    if (!ext.lines.length) { toast('समानांतर सड़क किनारी नहीं मिली — सही सड़क layers चुनें', true); return; }
    const parsedSurvey = Object.assign({}, S.parsed, {
      layers: [{ name: 'SURVEY_CENTERLINE', lines: ext.lines.length, suggestedRole: 'pipe' }],
      raw: Object.assign({}, S.parsed.raw, { lines: ext.lines })
    });
    S.network = WL.DxfParser.buildNetworkFromDXF(parsedSurvey, { pipeLayers: ['SURVEY_CENTERLINE'], unitScale: S.unitScale });
    S.layersStale = false;
    setDirty(true);
    if (!S.network || !S.network.ok) { toast('Network नहीं बन सका', true); S.network = null; return; }
    // Attach inferred roadType / roadWidth from extracted centerlines to built network links
    if (ext.lines.length) {
      const gCell = 20;
      const cMap = new Map();
      const ck = (ix, iy) => `${ix},${iy}`;
      for (const cl of ext.lines) {
        if (!cl.roadType && !(cl.roadWidth > 0)) continue;
        const mx = ((cl.pts[0].x + cl.pts[1].x) * 0.5) * S.unitScale;
        const my = ((cl.pts[0].y + cl.pts[1].y) * 0.5) * S.unitScale;
        const k = ck(Math.floor(mx / gCell), Math.floor(my / gCell));
        let arr = cMap.get(k); if (!arr) { arr = []; cMap.set(k, arr); }
        arr.push({ mx, my, rt: cl.roadType || '', rw: cl.roadWidth || 0 });
      }
      for (const lk of S.network.links) {
        if (!lk.pts || lk.pts.length < 2) continue;
        const mid = ML.Geom.pointAt(lk.pts, ML.Geom.length(lk.pts) * 0.5);
        const gx = Math.floor(mid.x / gCell), gy = Math.floor(mid.y / gCell);
        let best = null, bd = 40;
        for (let ix = gx - 1; ix <= gx + 1; ix++) {
          for (let iy = gy - 1; iy <= gy + 1; iy++) {
            for (const c of cMap.get(ck(ix, iy)) || []) {
              const d = Math.hypot(c.mx - mid.x, c.my - mid.y);
              if (d < bd) { bd = d; best = c; }
            }
          }
        }
        if (best) {
          if (best.rt) lk.roadType = best.rt;
          if (best.rw > 0) lk.roadWidth = best.rw;
        }
      }
    }
    const L = S.network.links.reduce((s, l) => s + ML.Geom.length(l.pts), 0);
    $('netInfo').textContent = `सड़क सेंटरलाइन: ${S.network.nodes.length} junctions, ${S.network.links.length} हिस्से (${(L / 1000).toFixed(3)} km, औसत चौड़ाई ${ext.stats.avgWidth.toFixed(1)} m, ${ext.glTexts.length} GL)`;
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
    if (S.base && S.base.edited && !confirm('फिर से जोड़ने पर हाथ के सुधार और "जाँची" निशान मिट जाएँगे। फिर भी जोड़ें?')) return;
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
    const by = Object.entries(st.byMatch).map(([k, v]) => `${({ label: 'label से', junctions: 'junctions से', drawing: 'drawing से', auto: 'अस्थायी', manual: 'हाथ से', drawn: 'हाथ से खींची', none: 'नहीं' })[k] || k}: ${v}`).join(' · ');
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

  const MATCH_HI = { label: 'label', junctions: 'junctions', drawing: 'drawing', auto: 'अस्थायी', manual: 'हाथ से', drawn: 'हाथ से खींची', none: '—' };
  function renderTables() {
    const b = S.base;
    $('resultBox').hidden = !b; $('saveBox').hidden = !b;
    if (!b) return;
    const q = ML.Tables.normLabel($('search').value || '').toUpperCase();
    const qs = ($('search').value || '').trim().toUpperCase();
    const sf = $('statusFilter').value;
    const hit = (s) => !qs || String(s || '').toUpperCase().includes(qs) || (q && String(s || '').toUpperCase() === q);
    const pass = (x) => !sf || (sf === 'unchecked' ? !x.checked : sf === 'checked' ? !!x.checked : x.status === sf);
    const rows = b.lines.filter((l) => pass(l) && (hit(l.no) || hit(l.from) || hit(l.to)));
    $('tabLines').innerHTML = `<table><thead><tr><th></th><th title="जाँची गई">✔</th><th>Line</th><th>From</th><th>To</th><th>Dia</th><th>Table m</th><th>Drawing m</th><th>%</th><th>जुड़ाव</th><th>टिप्पणी</th></tr></thead><tbody>` +
      rows.slice(0, 3000).map((l) => `<tr data-line="${esc(l.no)}" class="${l.no === S.sel ? 'sel' : ''}"><td><span class="dot ${l.status}"></span></td><td class="ck">${l.checked ? '✔' : ''}</td><td>${esc(l.no)}</td><td>${esc(l.from)}</td><td>${esc(l.to)}</td><td class="num">${esc(l.dia ?? '')}</td><td class="num">${f2(l.designLen)}</td><td class="num">${f2(l.geomLen)}</td><td class="num">${l.lenDiffPct !== undefined ? l.lenDiffPct.toFixed(1) : ''}</td><td>${esc(MATCH_HI[l.match] || l.match)}</td><td class="note">${esc(l.notes.join('; '))}</td></tr>`).join('') +
      `</tbody></table>` + (rows.length > 3000 ? `<div class="muted">पहली 3000 दिखाई गईं — खोज से छाँटें</div>` : '');
    const iss = b.issues.filter((i) => (!sf || sf === 'checked' || sf === 'unchecked' || i.level === sf) && (!qs || hit(i.line) || hit(i.jn) || i.msg.toUpperCase().includes(qs)));
    const order = { error: 0, warn: 1, info: 2 };
    iss.sort((a, c) => order[a.level] - order[c.level]);
    $('issueCount').textContent = `(${b.issues.length})`;
    $('tabIssues').innerHTML = iss.length ? `<table><tbody>` + iss.map((i, k) => `<tr data-issue="${k}" data-line="${esc(i.line || '')}"><td><span class="dot ${i.level}"></span></td><td class="note" style="color:inherit">${esc(i.msg)}</td></tr>`).join('') + `</tbody></table>` : '<div class="muted" style="padding:8px">कोई समस्या नहीं</div>';
    $('tabIssues')._list = iss;
    const jst = (j) => (!j.found ? 'error' : j.mid || j.suspect ? 'warn' : 'ok');
    const jnNote = (j) => (j.mid ? 'Line ' + j.midLine + ' के बीच में — जोड़ पर नहीं' : j.suspect ? 'शायद pipe के बीच में (' + j.suspectWith.join(' और ') + ' यहाँ मिलती हैं)' : j.loose ? 'किसी line के सिरे पर नहीं' : '');
    const js = b.junctions.filter((j) => (!sf || (sf === 'unchecked' ? !j.checked : sf === 'checked' ? !!j.checked : jst(j) === sf)) && hit(j.no));
    $('tabJns').innerHTML = `<table><thead><tr><th></th><th title="जाँची गई">✔</th><th>Junction</th><th>X</th><th>Y</th><th>GL</th><th>कहाँ से</th><th>टिप्पणी</th></tr></thead><tbody>` +
      js.slice(0, 3000).map((j) => `<tr data-jn="${esc(j.no)}" class="${j.no === S.selJn ? 'sel' : ''}"><td><span class="dot ${jst(j)}"></span></td><td class="ck">${j.checked ? '✔' : ''}</td><td>${esc(j.no)}</td><td class="num">${f2(j.x)}</td><td class="num">${f2(j.y)}</td><td class="num">${f2(j.gl)}</td><td>${esc(j.source)}</td><td class="note">${esc(jnNote(j))}</td></tr>`).join('') + `</tbody></table>`;
  }
  $('tabLines').addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-line]'); if (tr) selectLine(tr.dataset.line, true); });
  $('tabIssues').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-issue]'); if (!tr) return;
    const idx = tr.dataset.issue;
    const i = $('tabIssues')._list[Number(idx)];
    if (i.line) {
      selectLine(i.line, true);
      const l = S.base.lines.find((x) => x.no === i.line);
      if (l && l.pts && l.pts.length >= 2) flashAt({ pts: l.pts, level: i.level });
      else if (l) {
        const j = S.base.junctions.find((q) => (q.no === l.from || q.no === l.to) && q.found && q.x !== null);
        if (j) { zoomTo(j.x, j.y, 40); flashAt({ x: j.x, y: j.y, level: i.level }); }
      }
    } else if (i.jn || (i.x !== undefined && i.x !== null)) {
      const j = i.jn ? S.base.junctions.find((q) => q.no === i.jn && q.found && q.x !== null) : null;
      const x = (i.x !== undefined && i.x !== null) ? i.x : (j ? j.x : null);
      const y = (i.y !== undefined && i.y !== null) ? i.y : (j ? j.y : null);
      if (j && hooks.selectJunction) hooks.selectJunction(j.no);
      if (x !== null && y !== null) { zoomTo(x, y, 40); flashAt({ x, y, level: i.level }); }
    }
    $('tabIssues').querySelectorAll('tr.sel').forEach((r) => r.classList.remove('sel'));
    const row = $('tabIssues').querySelector(`tr[data-issue="${idx}"]`);
    if (row) row.classList.add('sel');
  });
  $('tabJns').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-jn]'); if (!tr) return;
    const j = S.base.junctions.find((x) => x.no === tr.dataset.jn);
    if (hooks.selectJunction) hooks.selectJunction(j ? j.no : null);
    if (j && j.x !== null) zoomTo(j.x, j.y, 60);
  });

  function selectLine(no, zoom) {
    S.sel = no; S.selJn = null;
    if (hooks.selChanged) setTimeout(hooks.selChanged, 0);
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
      (S.pick ? `नक्शे पर इस line के हिस्सों पर click करें (${S.picked.size} चुने), फिर "यह जोड़ें"।` +
        ` Junction पर click = सिरा (पहला From, दूसरा To): ${S.pickJns.length ? S.pickJns.join(' → ') : 'नहीं चुना'}। टुकड़ों के बीच की खाली जगह सीधी जुड़ती है। Esc = रद्द।`
        : (l.pts ? 'गलत जुड़ी हो तो drawing पर हाथ से चुनें।' : 'drawing से नहीं जुड़ी — हाथ से चुनें।'));
    $('pickStart').hidden = S.pick; $('pickApply').hidden = !S.pick; $('pickCancel').hidden = !S.pick;
  }
  $('pickStart').addEventListener('click', () => {
    const l = S.base.lines.find((x) => x.no === S.sel);
    S.pick = true; S.picked = new Set(l && l.linkIds ? l.linkIds : []); S.pickJns = [];
    $('map').classList.add('pick'); renderManual(); draw();
  });
  $('pickCancel').addEventListener('click', endPick);
  function endPick() { S.pick = false; S.picked = new Set(); S.pickJns = []; $('map').classList.remove('pick'); renderManual(); draw(); }
  $('pickApply').addEventListener('click', () => {
    const r = ML.Linker.manualLink(S.base, S.network, S.sel, [...S.picked], { fromJn: S.pickJns[0], toJn: S.pickJns[1] });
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
      base: b,
      geo: S.geo || null,
      field: S.fieldRecords && S.fieldRecords.length ? { version: 1, records: S.fieldRecords } : null
    };
    if (hooks.serialize) { const mb = hooks.serialize(); if (mb) { doc.mb = mb; doc.kind = 'project'; } }
    if (doc.field && doc.kind === 'base') doc.kind = 'project';
    const ok = await download(`${stem()}.maaplekh-base.json`, JSON.stringify(doc), 'application/json');
    if (ok !== false) setDirty(false);
  });
  $('saveBaseXlsx').addEventListener('click', () => {
    if (!S.base) return;
    const bytes = ML.Tables.exportBaseXlsx(S.base, ML.I18n.t);
    download(`${stem()}-base-tables.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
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
      S.geo = doc.geo || null;
      S.fieldRecords = (doc.field && Array.isArray(doc.field.records)) ? doc.field.records : [];
      S.parsed = null; S.sel = null; S.layers = null; S.bgTexts = null; clearPdf();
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

  // ---------------- theme (light / dark) ----------------
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const PAL = () => dark()
    ? { msg: '#64748b', free: '#475569', jn: '#e5e7eb', jnText: '#e5e7eb', labelBg: '#0b1220d0', faint: '#1f2937', text: '#64748b', boxBg: '#111827e8', boxText: '#cbd5e1', lineOk: '#60a5fa', lineWarn: '#fbbf24', mbLine: '#64748b', okText: '#93c5fd', warnText: '#fbbf24', mbText: '#cbd5e1' }
    : { msg: '#94a3b8', free: '#cbd5e1', jn: '#0f172a', jnText: '#0f172a', labelBg: '#ffffffd0', faint: '#e2e8f0', text: '#94a3b8', boxBg: '#ffffffe8', boxText: '#334155', lineOk: '#2563eb', lineWarn: '#f59e0b', mbLine: '#94a3b8', okText: '#1d4ed8', warnText: '#b45309', mbText: '#334155' };
  // a layer colour that stays visible on the theme's background
  function visibleOn(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '');
    const lum = m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : 128;
    if (dark() && lum < 80) return '#cbd5e1';
    if (!dark() && lum > 215) return '#64748b';
    return hex;
  }
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('maaplekh.theme', t); } catch (_) { /* no storage */ }
    const b = document.getElementById('themeBtn'); if (b) b.textContent = t === 'dark' ? '☀' : '☾';
    if (typeof draw === 'function') draw();
  }
  {
    let t = null;
    try { t = localStorage.getItem('maaplekh.theme'); } catch (_) { /* no storage */ }
    if (t !== 'dark' && t !== 'light') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    const b = document.getElementById('themeBtn'); if (b) { b.textContent = t === 'dark' ? '☀' : '☾'; b.addEventListener('click', () => setTheme(dark() ? 'light' : 'dark')); }
  }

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
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (S.network && S.network.nodes.length) {
      for (const n of S.network.nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    } else if (S.layers && S.layers.size) {
      for (const L of S.layers.values()) { x0 = Math.min(x0, L.x0); y0 = Math.min(y0, L.y0); x1 = Math.max(x1, L.x1); y1 = Math.max(y1, L.y1); }
    } else return;
    fitBox(x0, y0, x1, y1, 0.05);
  }
  function zoomTo(x, y, halfW) { fitBox(x - halfW, y - halfW, x + halfW, y + halfW, 0); }
  $('fit').addEventListener('click', fitView);
  $('showLabels').addEventListener('change', draw);
  $('bgOn').addEventListener('change', draw);

  function path(pts) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y))));
  }
  let pulse = null, pulseRaf = 0;
  function flashAt({ pts = null, x = null, y = null, level = 'warn' } = {}) {
    if (pts && pts.length >= 2 && (x === null || y === null)) {
      const m = ML.Geom.pointAt(pts, ML.Geom.length(pts) / 2);
      x = m.x; y = m.y;
    }
    if ((x === null || y === null) && (!pts || pts.length < 2)) return;
    if (pulseRaf) cancelAnimationFrame(pulseRaf);
    pulse = { pts, x, y, level, t0: performance.now(), dur: 2400 };
    const step = (now) => {
      if (!pulse) return;
      if (now - pulse.t0 >= pulse.dur) { pulse = null; pulseRaf = 0; drawMain(); return; }
      drawMain();
      pulseRaf = requestAnimationFrame(step);
    };
    drawMain();
    pulseRaf = requestAnimationFrame(step);
  }
  function drawPulse() {
    if (!pulse || S.mode === 'mb') return;
    const u = Math.max(0, Math.min(1, (performance.now() - pulse.t0) / pulse.dur));
    const fade = u > 0.75 ? (1 - u) / 0.25 : 1;
    const col = pulse.level === 'error' ? '#f43f5e' : pulse.level === 'info' ? '#38bdf8' : '#f97316';
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (pulse.pts && pulse.pts.length >= 2) {
      const w = 0.5 + 0.5 * Math.sin(u * Math.PI * 6);
      ctx.globalAlpha = (0.22 + 0.30 * w) * fade;
      ctx.strokeStyle = col; ctx.lineWidth = 10 + 10 * w;
      path(pulse.pts); ctx.stroke();
      ctx.globalAlpha = (0.7 + 0.3 * w) * fade;
      ctx.lineWidth = 4.5;
      path(pulse.pts); ctx.stroke();
    }
    if (pulse.x !== null && pulse.y !== null) {
      const cx = sx(pulse.x), cy = sy(pulse.y);
      for (let k = 0; k < 2; k++) {
        const ph = (u * 3 + k * 0.5) % 1;
        const r = 8 + ph * 34;
        ctx.globalAlpha = (1 - ph) * 0.9 * fade;
        ctx.strokeStyle = col; ctx.lineWidth = 3.5 - ph * 2;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      }
      const cr = 10 + 3 * Math.sin(u * Math.PI * 6);
      ctx.globalAlpha = 0.95 * fade;
      ctx.strokeStyle = col; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
  function draw() { drawMain(); for (const f of hooks.after) f(); }
  function drawMain() {
    const w = W(), h = H();
    ctx.clearRect(0, 0, w, h);
    if (!S.network && !S.layers) {
      ctx.fillStyle = PAL().msg; ctx.font = '15px "Segoe UI", "Nirmala UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(ML.I18n.t('बाईं ओर से drawing खोलें, या पहले सहेजी Base'), w / 2, h / 2);
      return;
    }
    // before "Network बनाएं", or after the layer choice changed: the drawing by layers (live preview)
    if (!S.network || S.layersStale) { drawLayers(w, h, true); drawTexts(w, h); return; }
    const b = S.base;
    const lineOfLink = new Map();
    if (b) for (const l of b.lines) for (const id of l.linkIds || []) lineOfLink.set(id, l);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // the drawing's other lines and its own texts, faint (only while the drawing is open in this session)
    drawLayers(w, h, false); drawTexts(w, h);
    // drawing links not in any line
    ctx.strokeStyle = PAL().free; ctx.lineWidth = 1.4;
    for (const l of S.network.links) { if (lineOfLink.has(l.id)) continue; path(l.pts); ctx.stroke(); }
    // base lines
    if (b) {
      const mbMode = S.mode === 'mb';
      for (const l of b.lines) {
        if (!l.pts || !l.pts.length) continue;
        ctx.strokeStyle = mbMode ? PAL().mbLine : (l.status === 'ok' ? PAL().lineOk : PAL().lineWarn);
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
      (S.pickJns || []).forEach((no, i) => {
        const j = S.base && S.base.junctions.find((q) => q.no === no);
        if (!j || j.x === null) return;
        ctx.strokeStyle = '#d946ef'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sx(j.x), sy(j.y), 11, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#d946ef'; ctx.font = '600 12px "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(i ? 'To' : 'From', sx(j.x) + 13, sy(j.y) + 4);
      });
    }
    // junctions + labels
    const vis = (x, y) => { const X = sx(x), Y = sy(y); return X > -20 && X < w + 20 && Y > -20 && Y < h + 20; };
    const jns = b ? b.junctions.filter((j) => j.found && j.x !== null && vis(j.x, j.y)) : [];
    ctx.fillStyle = PAL().jn;
    for (const j of jns) { ctx.beginPath(); ctx.arc(sx(j.x), sy(j.y), 2.6, 0, Math.PI * 2); ctx.fill(); }
    if ($('showLabels').checked && b) {
      ctx.font = '11.5px "Segoe UI", "Nirmala UI", sans-serif'; ctx.textAlign = 'left';
      if (jns.length < 600) {
        ctx.fillStyle = PAL().jnText;
        for (const j of jns) ctx.fillText(j.no, sx(j.x) + 4, sy(j.y) - 4);
      }
      const ls = b.lines.filter((l) => l.pts && l.pts.length && l.geomLen * S.view.k > 50);
      if (ls.length < 600) {
        ctx.textAlign = 'center';
        for (const l of ls) {
          const m = ML.Geom.pointAt(l.pts, l.geomLen / 2);
          if (!vis(m.x, m.y)) continue;
          const t = l.no, tw = ctx.measureText(t).width + 6;
          ctx.fillStyle = PAL().labelBg; ctx.fillRect(sx(m.x) - tw / 2, sy(m.y) - 8, tw, 15);
          ctx.fillStyle = S.mode === 'mb' ? PAL().mbText : (l.status === 'ok' ? PAL().okText : PAL().warnText);
          ctx.fillText(t, sx(m.x), sy(m.y) + 4);
        }
      }
    }
    drawPulse();
  }

  // ---------------- the drawing by layers (live layer preview + faint background) ----------------
  // One Path2D per layer in drawing coordinates (× scale), drawn with the view transform: fast for 30 000+ lines.
  function layerColour(name) {
    const l = S.parsed.layers.find((x) => x.name === name);
    let hex = l && WL.DxfParser.aciToHex ? WL.DxfParser.aciToHex(l.layerColor ?? (l.colors && l.colors[0] ? l.colors[0].aci : 7)) : '#475569';
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    return hex;
  }
  function makeLayers() {
    S.layers = null; S.bgTexts = null;
    if (!S.parsed || !S.parsed.raw) return;
    const k = S.unitScale || Number($('unitScale').value) || 1;
    const layers = new Map();
    for (const l of S.parsed.raw.lines || []) {
      if (!l.pts || l.pts.length < 2) continue;
      let L = layers.get(l.layer);
      if (!L) { L = { path: new Path2D(), x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0, colour: layerColour(l.layer) }; layers.set(l.layer, L); }
      l.pts.forEach((q, i) => {
        const x = q.x * k, y = q.y * k;
        if (i) L.path.lineTo(x, y); else L.path.moveTo(x, y);
        if (x < L.x0) L.x0 = x; if (y < L.y0) L.y0 = y; if (x > L.x1) L.x1 = x; if (y > L.y1) L.y1 = y;
      });
      L.n++;
    }
    const texts = (S.parsed.raw.texts || []).filter((t) => String(t.text || '').trim()).map((t) => ({ x: t.x * k, y: t.y * k, h: (t.height || 0) * k, rot: t.rotation || 0, text: String(t.text).trim() }));
    const hs = texts.map((t) => t.h).filter((x) => x > 0).sort((a, b) => a - b);
    const hDefault = hs.length ? hs[hs.length >> 1] : 1.6; // PDFs often give no text height
    for (const t of texts) if (!(t.h > 0)) t.h = hDefault;
    S.layers = layers; S.layersScale = k; S.bgTexts = texts;
  }
  function strokeWorld(p2d, colour, px) {
    const dpr = window.devicePixelRatio || 1, k = S.view.k;
    ctx.save();
    ctx.setTransform(dpr * k, 0, 0, -dpr * k, dpr * (W() / 2 - S.view.cx * k), dpr * (H() / 2 + S.view.cy * k));
    ctx.lineWidth = px / k; ctx.strokeStyle = colour; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.stroke(p2d);
    ctx.restore();
  }
  // preview: chosen layers in their own colour, the rest faint, the pointed-at layer bright pink on top.
  // normal: only the non-pipe layers, faint (the network itself is drawn above).
  function drawLayers(w, h, preview) {
    if (!S.layers) return;
    if (!preview && !$('bgOn').checked) return; // after "Network बनाएं": only when asked for
    const chosen = new Set([...document.querySelectorAll('#layerList input:checked')].map((c) => c.dataset.layer));
    const vx0 = wx(0), vx1 = wx(w), vy0 = wy(h), vy1 = wy(0);
    const inView = (L) => !(L.x1 < vx0 || L.x0 > vx1 || L.y1 < vy0 || L.y0 > vy1);
    for (const [name, L] of S.layers) {
      if (!inView(L) || chosen.has(name)) continue;
      strokeWorld(L.path, PAL().faint, 1);
    }
    if (preview) for (const [name, L] of S.layers) if (chosen.has(name) && inView(L)) strokeWorld(L.path, visibleOn(L.colour), 1.8);
    const hv = S.hoverLayer && S.layers.get(S.hoverLayer);
    if (hv && inView(hv)) { strokeWorld(hv.path, '#d946ef55', 7); strokeWorld(hv.path, '#d946ef', 2.4); }
    if (preview) {
      const n = chosen.size;
      // above the legend, bottom left
      const y0 = h - 60 - (hv ? 18 : 0);
      ctx.font = '12.5px "Segoe UI", "Nirmala UI", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const t1 = ML.I18n.t(`चुनी pipe layers: ${n} (अपने रंग में) — बाकी हल्की`), t2 = hv ? `${S.hoverLayer}: ${hv.n}` : '';
      const bw = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width) + 16;
      ctx.fillStyle = PAL().boxBg; ctx.fillRect(10, y0, bw, hv ? 40 : 22);
      ctx.fillStyle = PAL().boxText; ctx.fillText(t1, 18, y0 + 16);
      if (hv) { ctx.fillStyle = '#a21caf'; ctx.fillText(t2, 18, y0 + 34); }
    }
  }
  function drawTexts(w, h) {
    if (!S.bgTexts || !$('showLabels').checked) return;
    const vx0 = wx(0), vx1 = wx(w), vy0 = wy(h), vy1 = wy(0);
    const vis = S.bgTexts.filter((t) => t.x >= vx0 && t.x <= vx1 && t.y >= vy0 && t.y <= vy1);
    if (!vis.length || vis.length > 1500 || (vis[0].h * S.view.k) < 4) return; // zoom in to read them
    const px = (t) => Math.max(8, Math.min(18, t.h * S.view.k));
    ctx.fillStyle = PAL().text; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    for (const t of vis) {
      ctx.save(); ctx.translate(sx(t.x), sy(t.y)); if (t.rot) ctx.rotate(-t.rot * Math.PI / 180);
      ctx.font = `${px(t)}px "Segoe UI", "Nirmala UI", sans-serif`; ctx.fillText(t.text, 0, 0); ctx.restore();
    }
  }

  // pan / zoom / click (supports left-drag and middle-mouse wheel press-and-drag pan)
  let drag = null;
  cv.addEventListener('mousedown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) { e.preventDefault(); cv.classList.add('dragging'); }
    drag = { x: e.clientX, y: e.clientY, cx: S.view.cx, cy: S.view.cy, moved: false, middle: e.button === 1 };
  });
  cv.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; cv.classList.add('dragging'); }
    S.view.cx = drag.cx - dx / S.view.k; S.view.cy = drag.cy + dy / S.view.k; draw();
  });
  window.addEventListener('mouseup', (e) => {
    cv.classList.remove('dragging');
    if (drag && !drag.moved && !drag.middle && e.target === cv) onClick(e);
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
    if (hooks.mapPickOnce) {
      const px = e.clientX - r.left, py = e.clientY - r.top;
      let jn = null, jd = 10;
      for (const j of (S.base ? S.base.junctions : [])) { if (!j.found || j.x === null) continue; const d = Math.hypot(sx(j.x) - px, sy(j.y) - py); if (d < jd) { jd = d; jn = j; } }
      const pt = jn ? { x: jn.x, y: jn.y } : { x: wx(px), y: wy(py) };
      const fn = hooks.mapPickOnce; hooks.mapPickOnce = null;
      fn({ x: pt.x, y: pt.y, jn });
      return;
    }
    const l = nearestLink(e.clientX - r.left, e.clientY - r.top);
    if (S.pick) {
      // a junction near the click = an end of the line (first From, then To); a second click on it takes it back
      const px = e.clientX - r.left, py = e.clientY - r.top;
      let jn = null, jd = 9;
      for (const j of (S.base ? S.base.junctions : [])) { if (!j.found || j.x === null) continue; const d = Math.hypot(sx(j.x) - px, sy(j.y) - py); if (d < jd) { jd = d; jn = j; } }
      if (jn) {
        const k = S.pickJns.indexOf(jn.no);
        if (k >= 0) S.pickJns.splice(k, 1); else if (S.pickJns.length < 2) S.pickJns.push(jn.no); else S.pickJns[1] = jn.no;
        renderManual(); draw(); return;
      }
      if (!l) return;
      if (S.picked.has(l.id)) S.picked.delete(l.id); else S.picked.add(l.id);
      renderManual(); draw(); return;
    }
    if (S.mode === 'mb') { if (hooks.click) hooks.click(l); return; }
    if (S.base && hooks.baseClick && hooks.baseClick(e, l)) return;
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
  window.MLUI = { S, hooks, endPick, setDirty, dark, PAL, visibleOn, makeLayers, selectLine, renderTables, renderStats, renderManual, nearestLink, draw, fitBox, fitView, zoomTo, flashAt, toast, busy, download, esc, f2, sx, sy, wx, wy, ctx, path, stem, renderAll };
  resize();
})();
