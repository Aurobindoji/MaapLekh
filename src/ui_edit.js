/* MaapLekh — hand corrections of the base (tools, selection card, checked marks, marks on the map) and the live
   preview of the original drawing (top right). Uses window.MLUI from ui.js. */
(function () {
  'use strict';
  const UI = window.MLUI, ML = window.ML;
  const { S, esc } = UI;
  const $ = (id) => document.getElementById(id);
  const TT = (x) => ML.I18n.t(x);
  S.tool = 'select'; S.selJn = null; S.selNode = null; S.drawPts = []; S.drawSnaps = []; S.mouseW = null; S.pipMul = 2.5;
  const canEdit = () => S.base && !S.base.locked && S.mode !== 'mb';

  // ---------------- finding things under the mouse ----------------
  const screenXY = (e) => { const r = $('map').getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
  function nearestNode(px, py, tolPx) {
    if (!S.network) return null;
    let best = null, bd = Infinity;
    for (const n of S.network.nodes) { const d = Math.hypot(UI.sx(n.x) - px, UI.sy(n.y) - py); if (d < bd) { bd = d; best = n; } }
    return bd <= tolPx ? best : null;
  }
  function nearestJunction(px, py, tolPx) {
    if (!S.base) return null;
    let best = null, bd = Infinity;
    for (const j of S.base.junctions) { if (!j.found || j.x === null) continue; const d = Math.hypot(UI.sx(j.x) - px, UI.sy(j.y) - py); if (d < bd) { bd = d; best = j; } }
    return bd <= tolPx ? best : null;
  }
  function linkFoot(px, py, tolPx) {
    if (!S.network) return null;
    const x = UI.wx(px), y = UI.wy(py);
    let best = null, bd = Infinity, foot = null;
    for (const l of S.network.links) {
      const r = ML.Geom.distToPolyline(x, y, l.pts);
      if (r.dist < bd) { bd = r.dist; best = l; foot = ML.Geom.pointAt(l.pts, r.chainage); }
    }
    return best && bd * S.view.k <= tolPx ? { link: best, p: foot } : null;
  }

  // ---------------- tools ----------------
  const HINT = {
    select: 'Line या junction पर click करें। Junction के पास click करने पर junction चुना जाता है।',
    draw: 'नक्शे पर बिंदु click करें (junction / जोड़ पर अपने-आप चिपकता है); दो बार click या Enter से पूरी, Esc से रद्द।',
    addjn: 'जोड़ (दो pipes के मिलने का बिंदु) पर click करें, फिर junction नंबर दें।',
    movejn: 'नए जोड़ पर click करें जहाँ यह junction होना चाहिए। Esc से रद्द।'
  };
  function setTool(t) {
    if (t !== 'select' && !canEdit()) { UI.toast(S.base && S.base.locked ? 'Base lock है — सुधार के लिए lock हटाएँ' : 'पहले base बनाएँ (जोड़ें)', true); t = 'select'; }
    S.tool = t; S.drawPts = []; S.drawSnaps = [];
    document.querySelectorAll('#editBox [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === (t === 'movejn' ? 'select' : t)));
    $('editHint').textContent = HINT[t] || '';
    $('map').classList.toggle('pick', t !== 'select');
    UI.draw();
  }
  document.querySelectorAll('#editBox [data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

  function changed() { UI.setDirty(true); UI.renderStats(); UI.renderTables(); renderEdit(); UI.draw(); }
  function selectJunction(no) { closeCtx(); S.selJn = no; if (no) { S.sel = null; S.selNode = null; } UI.renderManual(); UI.renderTables(); renderEdit(); UI.draw(); }
  function selectNode(id) { closeCtx(); S.selNode = id; if (id) { S.sel = null; S.selJn = null; } UI.renderManual(); UI.renderTables(); renderEdit(); UI.draw(); schedulePip(true); }
  UI.hooks.selectJunction = selectJunction;
  UI.hooks.selChanged = () => { closeCtx(); S.selNode = null; renderEdit(); schedulePip(true); };

  UI.hooks.baseClick = (e) => {
    closeCtx();
    const { px, py } = screenXY(e);
    if (S.tool === 'draw') {
      const n = nearestNode(px, py, 10);
      if (n) { S.drawPts.push({ x: n.x, y: n.y }); S.drawSnaps.push({ nodeId: n.id }); }
      else {
        const f = linkFoot(px, py, 8);
        if (f) { S.drawPts.push(f.p); S.drawSnaps.push({ linkId: f.link.id }); }
        else { S.drawPts.push({ x: UI.wx(px), y: UI.wy(py) }); S.drawSnaps.push(null); }
      }
      UI.draw(); return true;
    }
    if (S.tool === 'addjn' || S.tool === 'movejn') {
      const n = nearestNode(px, py, 12);
      if (!n) { UI.toast('जोड़ (joint) के पास click करें', true); return true; }
      if (S.tool === 'addjn') {
        const no = prompt(TT('नए junction का नंबर (जैसे J-120):'));
        if (no === null) return true;
        const r = ML.Linker.addJunction(S.base, no, n.x, n.y);
        if (!r.ok) { UI.toast(TT(r.msg), true); return true; }
        selectJunction(ML.Tables.normLabel(no));
      } else {
        const r = ML.Linker.moveJunction(S.base, S.selJn, n.x, n.y);
        if (!r.ok) { UI.toast(TT(r.msg), true); return true; }
        setTool('select');
      }
      changed(); return true;
    }
    // select: a junction near the click wins over a pipe joint, which wins over the line under it
    const j = nearestJunction(px, py, 9);
    if (j) { selectJunction(j.no); return true; }
    const n = nearestNode(px, py, 10);
    if (n) { selectNode(n.id); return true; }
    S.selJn = null; S.selNode = null; renderEdit();
    return false;
  };
  function finishDraw() {
    const pts = [], snaps = [];
    S.drawPts.forEach((p, i) => { const q = pts[pts.length - 1]; if (q && Math.hypot(q.x - p.x, q.y - p.y) < 1e-6) return; pts.push(p); snaps.push(S.drawSnaps[i]); });
    if (pts.length < 2) { UI.toast('कम से कम दो बिंदु चाहिए', true); return; }
    const no = prompt(TT('नई line का नंबर (जैसे P-1200):'));
    if (no === null) return;
    const r = ML.Linker.addDrawnLine(S.base, S.network, pts, snaps[0], snaps[snaps.length - 1], no);
    if (!r.ok) { UI.toast(TT(r.msg), true); return; }
    setTool('select');
    UI.selectLine(ML.Tables.normLabel(no), false);
    changed();
  }
  $('map').addEventListener('dblclick', (e) => { if (S.tool === 'draw' && S.mode !== 'mb') { e.preventDefault(); finishDraw(); } });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('ctxMenu').hidden) { closeCtx(); return; }
    if (S.mode === 'mb' || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
    if (e.key === 'Escape') {
      // one step back each time: picking pieces -> a tool -> the selection
      if (S.pick) UI.endPick();
      else if (S.tool !== 'select') setTool('select');
      else if (S.sel || S.selJn || S.selNode) { S.sel = null; S.selJn = null; S.selNode = null; UI.renderManual(); UI.renderTables(); renderEdit(); UI.draw(); }
      return;
    }
    if (e.key === 'Enter' && S.tool === 'draw') finishDraw();
    if (e.key === 'Backspace' && S.tool === 'draw' && S.drawPts.length) { S.drawPts.pop(); S.drawSnaps.pop(); UI.draw(); }
  });

  // ---------------- right-click pipe joint -> add junction ----------------
  let ctxNode = null;
  function closeCtx() { ctxNode = null; const m = $('ctxMenu'); if (m) m.hidden = true; }
  function openCtx(n, px, py) {
    if (!S.base || S.base.locked) return;
    const existing = S.base.junctions.find((q) => q.found && q.x !== null && Math.abs(q.x - n.x) < 1e-6 && Math.abs(q.y - n.y) < 1e-6);
    if (existing) { selectJunction(existing.no); UI.toast(TT('उस बिंदु पर पहले से junction है'), true); return; }
    ctxNode = n;
    S.selNode = n.id; S.sel = null; S.selJn = null;
    UI.renderManual(); UI.renderTables(); renderEdit(); UI.draw();
    const wrap = $('mapWrap'), m = $('ctxMenu');
    const ww = wrap.clientWidth || 800, wh = wrap.clientHeight || 600;
    m.style.left = Math.max(8, Math.min(px + 8, ww - 230)) + 'px';
    m.style.top = Math.max(8, Math.min(py + 8, wh - 120)) + 'px';
    m.hidden = false;
    $('ctxJnNo').value = '';
    $('ctxJnNo').focus();
  }
  function submitCtx() {
    if (!ctxNode || !S.base || S.base.locked) return;
    const val = $('ctxJnNo').value;
    const r = ML.Linker.addJunction(S.base, val, ctxNode.x, ctxNode.y);
    if (!r.ok) { UI.toast(TT(r.msg), true); $('ctxJnNo').focus(); return; }
    closeCtx();
    selectJunction(ML.Tables.normLabel(val));
    changed();
  }
  $('map').addEventListener('contextmenu', (e) => {
    if (S.mode === 'mb' || !S.base || !S.network) return;
    e.preventDefault();
    if (S.base.locked) { UI.toast('Base lock है — सुधार के लिए lock हटाएँ', true); return; }
    const { px, py } = screenXY(e);
    const n = nearestNode(px, py, 14) || (S.selNode && S.network.nodes.find((q) => q.id === S.selNode));
    if (!n) { closeCtx(); UI.toast('जोड़ (joint) के पास click करें', true); return; }
    openCtx(n, px, py);
  });
  $('ctxJnAdd').addEventListener('click', submitCtx);
  $('ctxCancel').addEventListener('click', closeCtx);
  $('ctxJnNo').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitCtx(); } });
  document.addEventListener('mousedown', (e) => { if (!$('ctxMenu').hidden && !$('ctxMenu').contains(e.target) && e.button === 0) closeCtx(); });

  // ---------------- the selection card ----------------
  function renderEdit() {
    const b = S.base;
    $('editBox').hidden = !b || S.mode === 'mb';
    if (!b) return;
    const edit = !b.locked;
    const lines = b.lines.length, lc = b.lines.filter((l) => l.checked).length;
    const jf = b.junctions.filter((j) => j.found), jc = jf.filter((j) => j.checked).length, jm = jf.filter((j) => j.mid || j.suspect).length;
    $('checkStats').innerHTML = esc(`जाँची: lines ${lc}/${lines} · junctions ${jc}/${jf.length}`) + (jm ? ` · <span style="color:#dc2626">${esc(`जोड़ पर नहीं: ${jm} junctions`)}</span>` : '');
    const card = $('editSel');
    const l = S.sel && b.lines.find((x) => x.no === S.sel);
    const j = S.selJn && b.junctions.find((x) => x.no === S.selJn);
    const sn = !j && !l && S.selNode && S.network && S.network.nodes.find((x) => x.id === S.selNode);
    if (j) {
      const warnTxt = j.mid ? `Line ${j.midLine} के बीच में — जोड़ पर नहीं` : j.suspect ? `शायद pipe के बीच में (${j.suspectWith.join(' और ')} यहाँ मिलती हैं)` : '';
      card.innerHTML = `<div class="editcard"><b>Junction ${esc(j.no)}</b>${warnTxt ? ` — <span style="color:#ea580c">${esc(warnTxt)}</span>` : ''}
        <label class="check"><input type="checkbox" data-act="ckjn" ${j.checked ? 'checked' : ''}> जाँची गई ✔ (मूल drawing से मिलाकर)</label>
        ${edit ? `<div class="row"><input data-in="jnno" value="${esc(j.no)}"><button class="btn small" data-act="renjn">नंबर बदलें</button></div>
        <div class="row wrap">${j.suspect ? '<button class="btn small primary" data-act="mergejn">जोड़ हटाएँ — दोनों हिस्से एक line</button>' : ''}<button class="btn small" data-act="movejn">दूसरे जोड़ पर ले जाएँ</button><button class="btn small ghost danger" data-act="deljn">हटाएँ</button></div>` : ''}</div>`;
    } else if (l) {
      card.innerHTML = `<div class="editcard"><b>Line ${esc(l.no)}</b> (${esc(l.from)} → ${esc(l.to)})
        <label class="check"><input type="checkbox" data-act="ckline" ${l.checked ? 'checked' : ''}> जाँची गई ✔ (मूल drawing से मिलाकर)</label>
        ${edit ? `<div class="row"><input data-in="lineno" value="${esc(l.no)}"><button class="btn small" data-act="renline">नंबर बदलें</button></div>
        <div class="row wrap"><button class="btn small ghost danger" data-act="delline">Line हटाएँ</button></div>` : ''}</div>`;
    } else if (sn) {
      const ed = edit
        ? '<div class="row"><input data-in="newjn" placeholder="जैसे J-120" autocomplete="off"><button class="btn small primary" data-act="addjnnode">यहाँ जंक्शन जोड़ें</button></div><div class="muted">नक्शे पर right-click करके भी यहाँ जंक्शन जोड़ सकते हैं।</div>'
        : '';
      card.innerHTML = `<div class="editcard"><b>पाइप जोड़</b>${ed}</div>`;
    } else card.innerHTML = `<div class="muted">${esc('कोई line या junction चुनें — नक्शे पर या तालिका में।')}</div>`;
  }
  $('editSel').addEventListener('click', (ev) => {
    const act = ev.target.dataset && ev.target.dataset.act;
    if (!act || ev.target.type === 'checkbox') return;
    const b = S.base;
    let r = null;
    if (act === 'addjnnode') {
      const sn = S.selNode && S.network && S.network.nodes.find((x) => x.id === S.selNode);
      if (!sn) return;
      const v = $('editSel').querySelector('[data-in="newjn"]').value;
      r = ML.Linker.addJunction(b, v, sn.x, sn.y);
      if (r.ok) { S.selNode = null; S.selJn = ML.Tables.normLabel(v); }
    }
    if (act === 'renjn') { const v = $('editSel').querySelector('[data-in="jnno"]').value; r = ML.Linker.renameJunction(b, S.selJn, v); if (r.ok) S.selJn = ML.Tables.normLabel(v); }
    if (act === 'deljn') { if (!confirm(TT(`Junction ${S.selJn} हटाएँ?`))) return; r = ML.Linker.deleteJunction(b, S.selJn); if (r.ok) S.selJn = null; }
    if (act === 'movejn') { setTool('movejn'); return; }
    if (act === 'mergejn') { r = ML.Linker.mergeAtJunction(b, S.selJn); if (r.ok) { S.selJn = null; S.sel = r.line; } }
    if (act === 'renline') { const v = $('editSel').querySelector('[data-in="lineno"]').value; r = ML.Linker.renameLine(b, S.sel, v); if (r.ok) S.sel = ML.Tables.normLabel(v); }
    if (act === 'delline') { if (!confirm(TT(`Line ${S.sel} हटाएँ? उसका drawing वाला हिस्सा किसी line में नहीं रहेगा।`))) return; r = ML.Linker.deleteLine(b, S.sel); if (r.ok) S.sel = null; }
    if (r && !r.ok) { UI.toast(TT(r.msg), true); return; }
    UI.renderManual(); changed();
  });
  $('editSel').addEventListener('change', (ev) => {
    const act = ev.target.dataset && ev.target.dataset.act;
    if (act === 'ckline') ML.Linker.setChecked(S.base, 'line', S.sel, ev.target.checked);
    else if (act === 'ckjn') ML.Linker.setChecked(S.base, 'junction', S.selJn, ev.target.checked);
    else return;
    changed();
  });
  UI.hooks.baseChanged.push(() => { closeCtx(); S.selNode = null; if (S.base && !S.base.locked && S.tool !== 'select' && !canEdit()) setTool('select'); renderEdit(); });
  $('tabLines').addEventListener('click', () => setTimeout(renderEdit, 0));
  $('lockBase').addEventListener('change', () => { setTool('select'); renderEdit(); });

  // ---------------- marks on the map (base view) ----------------
  UI.hooks.draw.push(() => {
    if (S.mode === 'mb' || !S.base) return;
    const ctx = UI.ctx, b = S.base, k = S.view.k;
    const ring = (x, y, r, col, w) => { ctx.beginPath(); ctx.arc(UI.sx(x), UI.sy(y), r, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); };
    // checked lines: a teal band under the number
    ctx.lineCap = 'round';
    for (const l of b.lines) {
      if (!l.checked || !l.pts) continue;
      ctx.strokeStyle = '#14b8a6aa'; ctx.lineWidth = 6; UI.path(l.pts); ctx.stroke();
    }
    for (const j of b.junctions) {
      if (!j.found || j.x === null) continue;
      if (j.mid) ring(j.x, j.y, 7, '#dc2626', 2.5);
      else if (j.suspect) ring(j.x, j.y, 7, '#f97316', 2.5);
      if (j.checked) ring(j.x, j.y, 5, '#14b8a6', 2.5);
    }
    const sj = S.selJn && b.junctions.find((x) => x.no === S.selJn);
    if (sj && sj.x !== null) { ring(sj.x, sj.y, 10, '#d946ef', 3); }
    const sn = S.selNode && S.network && S.network.nodes.find((x) => x.id === S.selNode);
    if (sn) { ctx.fillStyle = '#06b6d4'; ctx.beginPath(); ctx.arc(UI.sx(sn.x), UI.sy(sn.y), 4.5, 0, Math.PI * 2); ctx.fill(); ring(sn.x, sn.y, 10, '#06b6d4', 2.5); }
    if (S.tool === 'draw' && S.drawPts.length) {
      const pts = S.drawPts.concat(S.mouseW ? [S.mouseW] : []);
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#d946ef'; ctx.lineWidth = 2.5; UI.path(pts); ctx.stroke(); ctx.setLineDash([]);
      for (const p of S.drawPts) { ctx.fillStyle = '#d946ef'; ctx.beginPath(); ctx.arc(UI.sx(p.x), UI.sy(p.y), 4, 0, Math.PI * 2); ctx.fill(); }
      const len = ML.Geom.length(S.drawPts.concat(S.mouseW ? [S.mouseW] : []));
      ctx.fillStyle = UI.PAL().boxText; ctx.font = '12px "Segoe UI", sans-serif'; ctx.fillText(`${len.toFixed(1)} m`, UI.sx(pts[pts.length - 1].x) + 8, UI.sy(pts[pts.length - 1].y) - 8);
    }
    void k;
  });
  // snap hint under the mouse while drawing / placing a junction
  $('map').addEventListener('mousemove', (e) => {
    const { px, py } = screenXY(e);
    S.mouseW = { x: UI.wx(px), y: UI.wy(py) };
    if (S.tool === 'draw' && S.mode !== 'mb') {
      const n = nearestNode(px, py, 10);
      if (n) S.mouseW = { x: n.x, y: n.y };
      UI.draw();
    } else schedulePip();
  });
  $('map').addEventListener('mouseleave', () => { S.mouseW = null; schedulePip(); });

  // ---------------- live preview of the original drawing (top right) ----------------
  const pip = $('pip'), pc = $('pipCanvas'), pctx = pc.getContext('2d');
  const MAX_PDF_SCALE = 48, MAX_TILE_SIDE = 2200;
  let pipQueued = false, pipImmediate = false;
  let tileTimer = null, tileTask = null, tilePending = null;
  // a timer, not requestAnimationFrame: frames stop when the window is in the background, the timer does not
  function schedulePip(immediate) {
    pipImmediate = pipImmediate || !!immediate;
    if (!pipQueued) {
      pipQueued = true;
      setTimeout(() => {
        const imm = pipImmediate; pipQueued = false; pipImmediate = false;
        try { drawPip(imm); } catch (e) { console.error(e); }
      }, 16);
    }
  }
  UI.hooks.after.push(() => schedulePip(false));
  $('pipOn').addEventListener('change', () => schedulePip(true));
  $('pipPlus').addEventListener('click', () => { S.pipMul = Math.min(40, S.pipMul * 1.6); drawPip(true); });
  $('pipMinus').addEventListener('click', () => { S.pipMul = Math.max(0.3, S.pipMul / 1.6); drawPip(true); });
  pc.addEventListener('wheel', (e) => {
    e.preventDefault();
    S.pipMul = Math.max(0.3, Math.min(40, S.pipMul * (e.deltaY < 0 ? 1.25 : 1 / 1.25)));
    drawPip(true);
  }, { passive: false });
  let pipSize = 0;
  $('pipSize').addEventListener('click', () => { pipSize = (pipSize + 1) % 3; pip.classList.toggle('size1', pipSize === 1); pip.classList.toggle('size2', pipSize === 2); drawPip(true); });

  function cancelPdfTile() {
    if (tileTimer) { clearTimeout(tileTimer); tileTimer = null; }
    if (tileTask) { try { tileTask.cancel(); } catch (_) {} tileTask = null; tilePending = null; }
  }

  // world (m) -> PDF user space: undo the scale and page rotation the parser applied
  function worldToPdfUser(wx, wy) {
    const meta = S.parsed && S.parsed.meta, page = S.pdfPage;
    const fk = (((meta && meta.pdfScaleInfo && meta.pdfScaleInfo.factor) || 1) * (S.unitScale || 1)) || 1;
    const rot = (meta && meta.rotate) || 0;
    const [vx0, vy0, vx1, vy1] = page.view;
    const mbW = Math.abs(vx1 - vx0), mbH = Math.abs(vy1 - vy0);
    const rx = wx / fk, ry = wy / fk;
    let x = rx, y = ry;
    if (rot === 90) { y = rx; x = mbW - ry; } else if (rot === 180) { x = mbW - rx; y = mbH - ry; } else if (rot === 270) { x = ry; y = mbH - rx; }
    return { x, y, fk };
  }

  function drawPdfSource(src, pt, kp, W, H) {
    const [u, v] = src.vp.convertToViewportPoint(pt.x, pt.y);
    const pxPerM = src.scale / pt.fk;
    const sw = W * pxPerM / kp, sh = H * pxPerM / kp;
    const sx0 = u - sw / 2, sy0 = v - sh / 2, sx1 = u + sw / 2, sy1 = v + sh / 2;
    const iw = src.img.width, ih = src.img.height;
    const cx0 = Math.max(0, sx0), cy0 = Math.max(0, sy0), cx1 = Math.min(iw, sx1), cy1 = Math.min(ih, sy1);
    const covered = sx0 >= -0.5 && sy0 >= -0.5 && sx1 <= iw + 0.5 && sy1 <= ih + 0.5;
    if (cx1 > cx0 && cy1 > cy0) {
      const dx = ((cx0 - sx0) / sw) * W, dy = ((cy0 - sy0) / sh) * H;
      const dw = ((cx1 - cx0) / sw) * W, dh = ((cy1 - cy0) / sh) * H;
      pctx.drawImage(src.img, cx0, cy0, cx1 - cx0, cy1 - cy0, dx, dy, dw, dh);
    }
    return { covered, pxPerM };
  }

  function schedulePdfTile(page, pt, kp, W, H, renderDpr, immediate) {
    const tileScale = Math.min(MAX_PDF_SCALE, kp * renderDpr * pt.fk);
    const visW = W * renderDpr, visH = H * renderDpr;
    const pad = Math.max(1.15, Math.min(1.6, MAX_TILE_SIDE / Math.max(visW, visH)));
    const tw = Math.max(64, Math.round(visW * pad)), th = Math.max(64, Math.round(visH * pad));
    const vp0 = page.getViewport({ scale: tileScale });
    const [u0, v0] = vp0.convertToViewportPoint(pt.x, pt.y);
    const ox = Math.round(u0 - tw / 2), oy = Math.round(v0 - th / 2);
    if (tilePending && tilePending.page === page && tilePending.fk === pt.fk &&
        Math.abs(tilePending.scale - tileScale) / tileScale < 0.1) {
      const [pu, pv] = tilePending.vp0.convertToViewportPoint(pt.x, pt.y);
      const pVisW = visW * (tilePending.scale / tileScale);
      const pVisH = visH * (tilePending.scale / tileScale);
      if (pu - pVisW / 2 >= tilePending.ox && pv - pVisH / 2 >= tilePending.oy &&
          pu + pVisW / 2 <= tilePending.ox + tilePending.tw && pv + pVisH / 2 <= tilePending.oy + tilePending.th) {
        return;
      }
    }
    if (tileTimer) clearTimeout(tileTimer);
    tileTimer = setTimeout(async () => {
      tileTimer = null;
      if (S.pdfPage !== page) return;
      if (tileTask) { try { tileTask.cancel(); } catch (_) {} tileTask = null; tilePending = null; }
      const c = document.createElement('canvas');
      c.width = tw; c.height = th;
      const cc = c.getContext('2d');
      cc.fillStyle = '#ffffff'; cc.fillRect(0, 0, tw, th);
      const vp = page.getViewport({ scale: tileScale, offsetX: -ox, offsetY: -oy });
      const task = page.render({ canvasContext: cc, viewport: vp });
      tileTask = task;
      tilePending = { page, fk: pt.fk, scale: tileScale, ox, oy, tw, th, vp0 };
      try {
        await task.promise;
        if (task !== tileTask || S.pdfPage !== page) return;
        const img = window.createImageBitmap ? await createImageBitmap(c) : c;
        if (task !== tileTask || S.pdfPage !== page) { if (img && img.close) img.close(); return; }
        if (S.pdfTile && S.pdfTile.img && S.pdfTile.img.close) S.pdfTile.img.close();
        S.pdfTile = { page, img, vp, scale: tileScale, fk: pt.fk };
        tileTask = null; tilePending = null;
        drawPip(false);
      } catch (e) {
        if (task === tileTask) { tileTask = null; tilePending = null; }
        if (!(e && e.name === 'RenderingCancelledException')) console.warn('pdf tile', e);
      }
    }, immediate ? 0 : 80);
  }

  function drawPip(immediate) {
    const on = $('pipOn').checked && !!S.layers;
    pip.hidden = !on && !($('pipOn').checked && S.base && !S.layers);
    if (pip.hidden) { cancelPdfTile(); return; }
    const dpr = window.devicePixelRatio || 1;
    const rect = pc.getBoundingClientRect();
    const W = rect.width || pc.clientWidth || 400, H = rect.height || pc.clientHeight || 280;
    const bw = Math.max(1, Math.round(W * dpr)), bh = Math.max(1, Math.round(H * dpr));
    if (pc.width !== bw || pc.height !== bh) { pc.width = bw; pc.height = bh; }
    pctx.setTransform(bw / W, 0, 0, bh / H, 0, 0);
    pctx.fillStyle = UI.dark() ? '#0b1220' : '#ffffff'; pctx.fillRect(0, 0, W, H);
    if (!S.layers) {
      cancelPdfTile();
      pctx.fillStyle = '#94a3b8'; pctx.font = '12.5px "Segoe UI", "Nirmala UI", sans-serif'; pctx.textAlign = 'center';
      pctx.fillText(TT('मूल drawing खुली नहीं — "DXF / PDF चुनें" से वही drawing फिर जोड़ें'), W / 2, H / 2);
      $('pipFoot').textContent = '';
      return;
    }
    // what to follow: the selected line / junction, the point being drawn, else the mouse, else the map's centre
    let cx = S.view.cx, cy = S.view.cy, kp = S.view.k * S.pipMul, mode = TT('नक्शे का बीच');
    const b = S.base;
    const l = b && S.sel && b.lines.find((x) => x.no === S.sel);
    const j = b && S.selJn && b.junctions.find((x) => x.no === S.selJn);
    const sn = !l && !j && S.selNode && S.network && S.network.nodes.find((x) => x.id === S.selNode);
    if (S.mouseW) { cx = S.mouseW.x; cy = S.mouseW.y; mode = TT('mouse के आस-पास'); }
    else if (l && l.pts) {
      const xs = l.pts.map((p) => p.x), ys = l.pts.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
      kp = Math.min(W / Math.max(x1 - x0, 80) / 1.5, H / Math.max(y1 - y0, 80) / 1.5) * (S.pipMul / 2.5);
      mode = `Line ${l.no}`;
    } else if (j && j.x !== null) { cx = j.x; cy = j.y; mode = `Junction ${j.no}`; }
    else if (sn) { cx = sn.x; cy = sn.y; mode = TT('पाइप जोड़'); }

    const asPdf = !!(S.pdfPage && S.parsed && S.parsed.meta && S.parsed.meta.isPdf);
    if (tilePending && tilePending.page !== S.pdfPage) cancelPdfTile();
    if (asPdf && (S.pdfImg || (S.pdfPage && !S.pdfImgBusy))) {
      const pt = worldToPdfUser(cx, cy);
      const renderDpr = Math.max(dpr, 2);
      kp = Math.min(kp, MAX_PDF_SCALE / (pt.fk * renderDpr));
      const X = (x) => (x - cx) * kp + W / 2, Y = (y) => H / 2 - (y - cy) * kp;
      const needPxPerM = kp * dpr;
      pctx.fillStyle = '#ffffff'; pctx.fillRect(0, 0, W, H);
      pctx.imageSmoothingEnabled = true; pctx.imageSmoothingQuality = 'high';
      if (S.pdfImg) drawPdfSource(S.pdfImg, pt, kp, W, H);
      const imgPxPerM = S.pdfImg ? S.pdfImg.scale / pt.fk : 0;
      const imgSharp = !!(S.pdfImg && imgPxPerM >= needPxPerM * 1.1);
      const tile = S.pdfTile && S.pdfTile.page === S.pdfPage && S.pdfTile.fk === pt.fk ? S.pdfTile : null;
      let tileSharp = false;
      if (tile && (!S.pdfImg || tile.scale > S.pdfImg.scale)) {
        const r = drawPdfSource(tile, pt, kp, W, H);
        tileSharp = r.covered && r.pxPerM >= needPxPerM * 0.9 && r.pxPerM <= needPxPerM * 2.6;
      }
      if (!imgSharp && !tileSharp) {
        schedulePdfTile(S.pdfPage, pt, kp, W, H, renderDpr, !!immediate);
        drawPipOverlay(l, j, sn, mode, X, Y, W, H, 'PDF…');
      } else {
        if (tileTimer) { clearTimeout(tileTimer); tileTimer = null; }
        drawPipOverlay(l, j, sn, mode, X, Y, W, H, 'PDF');
      }
      return;
    }
    if (!asPdf || S.pdfImgBusy) cancelPdfTile();
    const X = (x) => (x - cx) * kp + W / 2, Y = (y) => H / 2 - (y - cy) * kp;
    const vx0 = cx - W / 2 / kp, vx1 = cx + W / 2 / kp, vy0 = cy - H / 2 / kp, vy1 = cy + H / 2 / kp;
    pctx.save();
    pctx.setTransform(dpr * kp, 0, 0, -dpr * kp, dpr * (W / 2 - cx * kp), dpr * (H / 2 + cy * kp));
    pctx.lineCap = 'round'; pctx.lineJoin = 'round';
    for (const L of S.layers.values()) {
      if (L.x1 < vx0 || L.x0 > vx1 || L.y1 < vy0 || L.y0 > vy1) continue;
      pctx.lineWidth = 1.2 / kp; pctx.strokeStyle = UI.visibleOn(L.colour); pctx.stroke(L.path);
    }
    pctx.restore();
    // the original texts, as written in the drawing
    const vis = (S.bgTexts || []).filter((t) => t.x >= vx0 && t.x <= vx1 && t.y >= vy0 && t.y <= vy1);
    if (vis.length && vis.length < 1500) {
      pctx.fillStyle = UI.dark() ? '#e5e7eb' : '#0f172a'; pctx.textAlign = 'left'; pctx.textBaseline = 'alphabetic';
      for (const t of vis) {
        const px = Math.max(7, Math.min(16, t.h * kp));
        pctx.save(); pctx.translate(X(t.x), Y(t.y)); if (t.rot) pctx.rotate(-t.rot * Math.PI / 180);
        pctx.font = `${px}px "Segoe UI", "Nirmala UI", sans-serif`; pctx.fillText(t.text, 0, 0); pctx.restore();
      }
    }
    drawPipOverlay(l, j, sn, mode, X, Y, W, H, asPdf && S.pdfImgBusy ? TT('PDF तैयार हो रहा है…') : '');
  }
  function drawPipOverlay(l, j, sn, mode, X, Y, W, H, tag) {
    // what is selected, drawn over the original
    if (l && l.pts) { pctx.strokeStyle = '#d946ef'; pctx.lineWidth = 3; pctx.beginPath(); l.pts.forEach((p, i) => (i ? pctx.lineTo(X(p.x), Y(p.y)) : pctx.moveTo(X(p.x), Y(p.y)))); pctx.stroke(); }
    if (j && j.x !== null) { pctx.strokeStyle = '#d946ef'; pctx.lineWidth = 2.5; pctx.beginPath(); pctx.arc(X(j.x), Y(j.y), 9, 0, Math.PI * 2); pctx.stroke(); }
    if (sn) { pctx.strokeStyle = '#06b6d4'; pctx.lineWidth = 2.5; pctx.beginPath(); pctx.arc(X(sn.x), Y(sn.y), 9, 0, Math.PI * 2); pctx.stroke(); }
    if (mode === TT('mouse के आस-पास')) { pctx.strokeStyle = '#ef4444'; pctx.lineWidth = 1; pctx.beginPath(); pctx.moveTo(W / 2 - 10, H / 2); pctx.lineTo(W / 2 + 10, H / 2); pctx.moveTo(W / 2, H / 2 - 10); pctx.lineTo(W / 2, H / 2 + 10); pctx.stroke(); }
    $('pipFoot').textContent = `${mode} · ×${S.pipMul.toFixed(1)}${tag ? ' · ' + tag : ''}`;
  }

  setTool('select');
  renderEdit();
})();
