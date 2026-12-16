/* MaapLekh — hand corrections of the base (tools, selection card, checked marks, marks on the map) and the live
   preview of the original drawing (top right). Uses window.MLUI from ui.js. */
(function () {
  'use strict';
  const UI = window.MLUI, ML = window.ML;
  const { S, esc } = UI;
  const $ = (id) => document.getElementById(id);
  const TT = (x) => ML.I18n.t(x);
  S.tool = 'select'; S.selJn = null; S.drawPts = []; S.drawSnaps = []; S.mouseW = null; S.pipMul = 2.5;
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
  function selectJunction(no) { S.selJn = no; if (no) S.sel = null; UI.renderManual(); UI.renderTables(); renderEdit(); UI.draw(); }
  UI.hooks.selectJunction = selectJunction;
  UI.hooks.selChanged = () => { renderEdit(); schedulePip(); };

  UI.hooks.baseClick = (e) => {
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
    // select: a junction near the click wins over the line under it
    const j = nearestJunction(px, py, 9);
    if (j) { selectJunction(j.no); return true; }
    S.selJn = null; renderEdit();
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
    if (S.mode === 'mb' || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
    if (e.key === 'Escape') {
      // one step back each time: picking pieces -> a tool -> the selection
      if (S.pick) UI.endPick();
      else if (S.tool !== 'select') setTool('select');
      else if (S.sel || S.selJn) { S.sel = null; S.selJn = null; UI.renderManual(); UI.renderTables(); renderEdit(); UI.draw(); }
      return;
    }
    if (e.key === 'Enter' && S.tool === 'draw') finishDraw();
    if (e.key === 'Backspace' && S.tool === 'draw' && S.drawPts.length) { S.drawPts.pop(); S.drawSnaps.pop(); UI.draw(); }
  });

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
    } else card.innerHTML = `<div class="muted">${esc('कोई line या junction चुनें — नक्शे पर या तालिका में।')}</div>`;
  }
  $('editSel').addEventListener('click', (ev) => {
    const act = ev.target.dataset && ev.target.dataset.act;
    if (!act || ev.target.type === 'checkbox') return;
    const b = S.base;
    let r = null;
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
  UI.hooks.baseChanged.push(() => { if (S.base && !S.base.locked && S.tool !== 'select' && !canEdit()) setTool('select'); renderEdit(); });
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
  let pipQueued = false;
  // a timer, not requestAnimationFrame: frames stop when the window is in the background, the timer does not
  function schedulePip() { if (!pipQueued) { pipQueued = true; setTimeout(() => { pipQueued = false; try { drawPip(); } catch (e) { console.error(e); } }, 16); } }
  UI.hooks.after.push(schedulePip);
  $('pipOn').addEventListener('change', schedulePip);
  $('pipPlus').addEventListener('click', () => { S.pipMul = Math.min(40, S.pipMul * 1.6); drawPip(); });
  $('pipMinus').addEventListener('click', () => { S.pipMul = Math.max(0.3, S.pipMul / 1.6); drawPip(); });
  let pipSize = 0;
  $('pipSize').addEventListener('click', () => { pipSize = (pipSize + 1) % 3; pip.classList.toggle('size1', pipSize === 1); pip.classList.toggle('size2', pipSize === 2); drawPip(); });

  // world (m) -> pixel of the whole-page PDF image: undo the scale and the page rotation the parser applied,
  // then pdf.js's own viewport (same rotation) at the image's scale
  function pdfImagePoint(wx, wy) {
    const meta = S.parsed && S.parsed.meta, im = S.pdfImg, page = S.pdfPage;
    const f = (meta.pdfScaleInfo && meta.pdfScaleInfo.factor) || 1, k = S.unitScale || 1, rot = meta.rotate || 0;
    const [vx0, vy0, vx1, vy1] = page.view;
    const mbW = Math.abs(vx1 - vx0), mbH = Math.abs(vy1 - vy0);
    const rx = wx / (f * k), ry = wy / (f * k);
    let x = rx, y = ry;
    if (rot === 90) { y = rx; x = mbW - ry; } else if (rot === 180) { x = mbW - rx; y = mbH - ry; } else if (rot === 270) { x = ry; y = mbH - rx; }
    const [u, w] = im.vp.convertToViewportPoint(x, y);
    return { u, w, pxPerM: im.scale / (f * k) };
  }

  function drawPip() {
    const on = $('pipOn').checked && !!S.layers;
    pip.hidden = !on && !($('pipOn').checked && S.base && !S.layers);
    if (pip.hidden) return;
    const dpr = window.devicePixelRatio || 1, W = pc.clientWidth || 400, H = pc.clientHeight || 280;
    if (pc.width !== Math.round(W * dpr) || pc.height !== Math.round(H * dpr)) { pc.width = Math.round(W * dpr); pc.height = Math.round(H * dpr); }
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pctx.fillStyle = UI.dark() ? '#0b1220' : '#ffffff'; pctx.fillRect(0, 0, W, H);
    if (!S.layers) {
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
    if (S.mouseW) { cx = S.mouseW.x; cy = S.mouseW.y; mode = TT('mouse के आस-पास'); }
    else if (l && l.pts) {
      const xs = l.pts.map((p) => p.x), ys = l.pts.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
      kp = Math.min(W / Math.max(x1 - x0, 80) / 1.5, H / Math.max(y1 - y0, 80) / 1.5) * (S.pipMul / 2.5);
      mode = `Line ${l.no}`;
    } else if (j && j.x !== null) { cx = j.x; cy = j.y; mode = `Junction ${j.no}`; }

    const asPdf = !!(S.pdfPage && S.parsed && S.parsed.meta && S.parsed.meta.isPdf);
    if (asPdf && S.pdfImg) kp = Math.min(kp, pdfImagePoint(cx, cy).pxPerM * 1.25 / dpr); // never finer than the image
    const X = (x) => (x - cx) * kp + W / 2, Y = (y) => H / 2 - (y - cy) * kp;
    const vx0 = cx - W / 2 / kp, vx1 = cx + W / 2 / kp, vy0 = cy - H / 2 / kp, vy1 = cy + H / 2 / kp;
    if (asPdf && S.pdfImg) {
      // cut the part around (cx, cy) out of the whole-page image: instant, nothing loads while panning
      const p = pdfImagePoint(cx, cy);
      const sw = W * p.pxPerM / kp, sh = H * p.pxPerM / kp;
      pctx.imageSmoothingEnabled = true; pctx.imageSmoothingQuality = 'high';
      pctx.fillStyle = '#ffffff'; pctx.fillRect(0, 0, W, H);
      pctx.drawImage(S.pdfImg.img, p.u - sw / 2, p.w - sh / 2, sw, sh, 0, 0, W, H);
      drawPipOverlay(l, j, mode, X, Y, W, H, 'PDF');
      return;
    }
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
    drawPipOverlay(l, j, mode, X, Y, W, H, asPdf && S.pdfImgBusy ? TT('PDF तैयार हो रहा है…') : '');
  }
  function drawPipOverlay(l, j, mode, X, Y, W, H, tag) {
    // what is selected, drawn over the original
    if (l && l.pts) { pctx.strokeStyle = '#d946ef'; pctx.lineWidth = 3; pctx.beginPath(); l.pts.forEach((p, i) => (i ? pctx.lineTo(X(p.x), Y(p.y)) : pctx.moveTo(X(p.x), Y(p.y)))); pctx.stroke(); }
    if (j && j.x !== null) { pctx.strokeStyle = '#d946ef'; pctx.lineWidth = 2.5; pctx.beginPath(); pctx.arc(X(j.x), Y(j.y), 9, 0, Math.PI * 2); pctx.stroke(); }
    if (mode === TT('mouse के आस-पास')) { pctx.strokeStyle = '#ef4444'; pctx.lineWidth = 1; pctx.beginPath(); pctx.moveTo(W / 2 - 10, H / 2); pctx.lineTo(W / 2 + 10, H / 2); pctx.moveTo(W / 2, H / 2 - 10); pctx.lineTo(W / 2, H / 2 + 10); pctx.stroke(); }
    $('pipFoot').textContent = `${mode} · ×${S.pipMul.toFixed(1)}${tag ? ' · ' + tag : ''}`;
  }

  setTool('select');
  renderEdit();
})();
