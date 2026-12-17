/* MaapLekh — Desktop Georeferencing Studio, KML Import/Export, Mobile Pack Export, Field Import & Map Markers. */
(function () {
  'use strict';
  const UI = window.MLUI, ML = window.ML;
  const { S, esc, f2 } = UI;
  const $ = (id) => document.getElementById(id);

  const G = { draft: null, pickedPt: null, studio: null, unmatchedKml: [] };

  function ensureDraft() {
    if (S.geo && S.geo.mode && S.geo.mode !== 'none') {
      return JSON.parse(JSON.stringify(S.geo));
    }
    return { mode: 'gcp', gcps: [], utmZone: 44, utmHemi: 'N' };
  }

  function fillJnSelect() {
    const sel = $('geoJnSel');
    if (!sel) return;
    const jns = S.base ? S.base.junctions.filter((j) => j.found && Number.isFinite(j.x) && Number.isFinite(j.y)) : [];
    sel.innerHTML = `<option value="">Junction चुनें…</option>` +
      jns.slice(0, 2500).map((j) => `<option value="${esc(j.no)}">${esc(j.no)} (${f2(j.x)}, ${f2(j.y)})</option>`).join('');
  }

  function geoModeRadio(val) {
    document.querySelectorAll('input[name="geoMode"]').forEach((r) => {
      if (val !== undefined) r.checked = r.value === val;
    });
    const checked = document.querySelector('input[name="geoMode"]:checked');
    return checked ? checked.value : 'gcp';
  }

  function ensureStudio() {
    if (G.studio) return G.studio;
    if (!window.MLGeoStudio || !$('geoCadCanvas') || !$('geoSatCanvas')) return null;
    G.studio = window.MLGeoStudio.createStudio({
      cadCanvas: $('geoCadCanvas'),
      satCanvas: $('geoSatCanvas'),
      onCadPick: (pt) => {
        G.pickedPt = { label: pt.label, x: pt.x, y: pt.y };
        if (pt.jn) $('geoJnSel').value = pt.jn.no;
        $('geoPickInfo').textContent = `CAD बिंदु: ${pt.label} (${f2(pt.x)}, ${f2(pt.y)})`;
      },
      onSatPick: (ll) => {
        $('geoLatLon').value = `${ll.lat.toFixed(6)}, ${ll.lon.toFixed(6)}`;
      },
      onGcpMove: (idx, ll) => {
        if (!G.draft || !G.draft.gcps || !G.draft.gcps[idx]) return;
        G.draft.gcps[idx].lat = ll.lat;
        G.draft.gcps[idx].lon = ll.lon;
        renderGeoModal();
      }
    });
    return G.studio;
  }

  function openGeoModal() {
    if (!S.base) { UI.toast('पहले base चाहिए', true); return; }
    G.draft = ensureDraft();
    G.pickedPt = null;
    G.unmatchedKml = [];
    $('geoKmlSel').hidden = true;
    fillJnSelect();

    const utmDet = ML.Geo.detectUtmCandidate(S.base);
    $('geoUtmHint').hidden = !utmDet.likely;
    if (utmDet.likely && (!S.geo || S.geo.mode === 'none')) {
      G.draft.utmZone = utmDet.suggestedZone;
      G.draft.utmHemi = utmDet.suggestedHemi;
    }

    geoModeRadio(G.draft.mode === 'utm' ? 'utm' : 'gcp');
    $('geoUtmZone').value = G.draft.utmZone || 44;
    $('geoUtmHemi').value = G.draft.utmHemi === 'S' ? 'S' : 'N';
    $('geoLatLon').value = '';
    $('geoPickInfo').textContent = 'CAD बिंदु: नहीं चुना';
    $('geoDlg').hidden = false;

    const st = ensureStudio();
    renderGeoModal();
    if (st) {
      setTimeout(() => {
        st.fitCad();
        st.fitOverlay();
      }, 30);
    }
  }

  function renderGeoModal() {
    const mode = geoModeRadio();
    G.draft.mode = mode;
    $('geoUtmBox').hidden = mode !== 'utm';
    $('geoGcpCtrl').hidden = mode !== 'gcp';
    $('geoSplit').hidden = mode !== 'gcp';

    if (mode === 'utm') {
      G.draft.utmZone = Number($('geoUtmZone').value) || 44;
      G.draft.utmHemi = $('geoUtmHemi').value === 'S' ? 'S' : 'N';
    }

    const fit = ML.Geo.solveCalibration(G.draft);
    const tbody = $('geoGcpTable').querySelector('tbody');
    const gcps = G.draft.gcps || [];
    tbody.innerHTML = gcps.map((p, idx) => {
      const errM = fit.ok && fit.residuals && fit.residuals[idx] ? fit.residuals[idx].errM : null;
      const bad = errM !== null && errM > 3;
      const res = errM !== null ? `${errM.toFixed(2)} m` : '—';
      return `<tr class="${bad ? 'bad-gcp' : ''}"><td>${idx + 1}</td><td>${esc(p.label || ('P-' + (idx + 1)))}</td><td class="num">${f2(p.x)}, ${f2(p.y)}</td><td class="num">${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}</td><td class="num">${res}</td><td><button class="btn small ghost danger" data-del-gcp="${idx}">✕</button></td></tr>`;
    }).join('');

    const stEl = $('geoStatus');
    const warnsEl = $('geoWarns');
    if (fit.ok) {
      if (fit.mode === 'gcp') {
        stEl.className = 'geo-status ' + (fit.rmsM > 3 ? 'warn' : 'ok');
        stEl.textContent = `GPS तैयार (${fit.count} बिंदु · स्केल ${fit.scale.toFixed(3)} · घुमाव ${fit.rotationDeg.toFixed(1)}° · औसत त्रुटि ${fit.rmsM.toFixed(2)} m)`;
      } else {
        const j = (S.base && S.base.junctions.find((x) => x.found && Number.isFinite(x.x))) || { x: 0, y: 0 };
        const ll = fit.localToLatLon(j.x, j.y);
        stEl.className = 'geo-status ok';
        stEl.textContent = `UTM Zone ${fit.zone}${fit.hemi} तैयार (उदाहरण केंद्र: ${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)})`;
      }
      const warns = ML.Geo.qualityWarnings(fit, G.draft, S.base);
      warnsEl.hidden = !warns.length;
      warnsEl.innerHTML = warns.map((w) => `<div>⚠ ${esc(w.msg)}</div>`).join('');
    } else {
      stEl.className = 'geo-status err';
      stEl.textContent = fit.error;
      warnsEl.hidden = true;
      warnsEl.innerHTML = '';
    }

    if (G.studio) {
      G.studio.updateData({
        base: S.base,
        gcps,
        fit,
        cadPick: G.pickedPt,
        mbRes: window.MLMB && window.MLMB.res ? window.MLMB.res : null,
        basemap: $('geoBasemap').value,
        overlayOn: $('geoOverlayOn').checked,
        overlayAlpha: Number($('geoOverlayAlpha').value) || 0.9
      });
    }
  }

  $('openGeo').addEventListener('click', openGeoModal);
  $('openGeoBase').addEventListener('click', openGeoModal);
  $('geoClose').addEventListener('click', () => { $('geoDlg').hidden = true; });
  document.querySelectorAll('input[name="geoMode"]').forEach((r) => r.addEventListener('change', renderGeoModal));
  $('geoUtmZone').addEventListener('input', renderGeoModal);
  $('geoUtmHemi').addEventListener('change', renderGeoModal);
  $('geoBasemap').addEventListener('change', renderGeoModal);
  $('geoOverlayOn').addEventListener('change', renderGeoModal);
  $('geoOverlayAlpha').addEventListener('input', renderGeoModal);
  $('geoCadFit').addEventListener('click', () => { if (G.studio) G.studio.fitCad(); });
  $('geoSatFit').addEventListener('click', () => { if (G.studio) G.studio.fitOverlay(); });

  $('geoSearchBtn').addEventListener('click', async () => {
    const st = ensureStudio();
    if (!st) return;
    const res = await st.searchPlace($('geoSearch').value);
    if (!res.ok) UI.toast(res.error, true);
    else UI.toast(`मैप केंद्र: ${res.label}`);
  });
  $('geoSearch').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('geoSearchBtn').click(); });

  $('geoJnSel').addEventListener('change', () => {
    const no = $('geoJnSel').value;
    if (!no || !S.base) return;
    const j = S.base.junctions.find((x) => x.no === no && x.found && Number.isFinite(x.x));
    if (j) {
      G.pickedPt = { label: j.no, x: j.x, y: j.y };
      $('geoPickInfo').textContent = `CAD बिंदु: ${j.no} (${f2(j.x)}, ${f2(j.y)})`;
      if (G.studio) G.studio.updateData({ cadPick: G.pickedPt });
    }
  });

  $('geoAddPt').addEventListener('click', () => {
    if (!G.pickedPt) { UI.toast('पहले बाईं ओर से CAD बिंदु या Junction चुनें', true); return; }
    const ll = ML.Geo.parseLatLon($('geoLatLon').value);
    if (!ll) { UI.toast('सही Lat, Lon / DMS / Google Maps लिंक लिखें', true); return; }
    G.draft.gcps = G.draft.gcps || [];
    G.draft.gcps.push({ label: G.pickedPt.label, x: G.pickedPt.x, y: G.pickedPt.y, lat: ll.lat, lon: ll.lon });
    G.pickedPt = null;
    $('geoJnSel').value = '';
    $('geoLatLon').value = '';
    $('geoPickInfo').textContent = 'CAD बिंदु: नहीं चुना';
    renderGeoModal();
    if (G.studio && ML.Geo.solveCalibration(G.draft).ok) G.studio.fitOverlay();
  });

  $('geoGcpTable').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-del-gcp]');
    if (!b) return;
    G.draft.gcps.splice(Number(b.dataset.delGcp), 1);
    renderGeoModal();
  });

  $('geoImportKml').addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f || !S.base) return;
    const text = await f.text();
    const pins = ML.Geo.parseKmlPlacemarks(text);
    if (!pins.length) { UI.toast('KML फ़ाइल में कोई पिन (Placemark Point) नहीं मिला', true); return; }
    const m = ML.Geo.autoMatchKmlPins(pins, S.base, ML.Tables.normLabel);
    G.draft.gcps = G.draft.gcps || [];
    for (const p of m.matched) {
      G.draft.gcps.push({ label: p.label, x: p.x, y: p.y, lat: p.lat, lon: p.lon });
    }
    G.unmatchedKml = m.unmatched;
    const kSel = $('geoKmlSel');
    if (m.unmatched.length) {
      kSel.hidden = false;
      kSel.innerHTML = `<option value="">बचे KML पिन (${m.unmatched.length})…</option>` +
        m.unmatched.map((u, i) => `<option value="${i}">${esc(u.name)} (${u.lat.toFixed(5)}, ${u.lon.toFixed(5)})</option>`).join('');
    } else {
      kSel.hidden = true;
    }
    renderGeoModal();
    if (G.studio) {
      if (ML.Geo.solveCalibration(G.draft).ok) G.studio.fitOverlay();
      else if (pins.length) G.studio.flyTo(pins[0].lat, pins[0].lon, 16);
    }
    UI.toast(`KML पिन: ${m.matched.length} अपने-आप जुड़े, ${m.unmatched.length} बाकी`);
  });

  $('geoKmlSel').addEventListener('change', () => {
    const idx = $('geoKmlSel').value;
    if (idx === '') return;
    const u = G.unmatchedKml[Number(idx)];
    if (!u) return;
    $('geoLatLon').value = `${u.lat.toFixed(6)}, ${u.lon.toFixed(6)}`;
    if (G.studio) G.studio.flyTo(u.lat, u.lon, 17);
  });

  function saveGeoDraft() {
    const fit = ML.Geo.solveCalibration(G.draft);
    if (!fit.ok) { UI.toast(fit.error, true); return false; }
    S.geo = JSON.parse(JSON.stringify(G.draft));
    UI.setDirty(true);
    refreshFieldSummary();
    UI.draw();
    return true;
  }

  $('geoSave').addEventListener('click', () => {
    if (!saveGeoDraft()) return;
    $('geoDlg').hidden = true;
    UI.toast('GPS कैलिब्रेशन सहेजा गया');
  });

  $('geoClear').addEventListener('click', () => {
    if (!confirm('GPS कैलिब्रेशन हटाएँ?')) return;
    S.geo = null;
    G.draft = { mode: 'gcp', gcps: [], utmZone: 44, utmHemi: 'N' };
    UI.setDirty(true);
    renderGeoModal();
    refreshFieldSummary();
    UI.draw();
    UI.toast('GPS कैलिब्रेशन हटाया गया');
  });

  function exportMobilePack() {
    if (!S.base) { UI.toast('पहले base चाहिए', true); return; }
    const linkedCount = S.base.lines.filter((l) => l.pts && l.pts.length >= 2).length;
    if (!linkedCount) { UI.toast('Mobile पैक के लिए कम से कम एक जुड़ी लाइन चाहिए', true); return; }
    if (!S.geo || !ML.Geo.solveCalibration(S.geo).ok) {
      if (!confirm('अभी GPS कैलिब्रेशन सेट नहीं है — मोबाइल ऐप में साइट पर 2 बिंदु से सेट करना होगा। फिर भी Mobile पैक बनाएँ?')) return;
    }
    const mbRes = window.MLMB && window.MLMB.res ? window.MLMB.res : null;
    const pack = ML.Field.buildMobilePack({
      fileName: S.fileName,
      unitScale: S.unitScale,
      base: S.base,
      mbRes,
      geo: S.geo,
      fieldRecords: S.fieldRecords
    });
    UI.download(`${UI.stem()}.maaplekh-mobile.json`, JSON.stringify(pack), 'application/json');
    UI.toast(`Mobile पैक तैयार (${pack.lines.length} lines, ${pack.junctions.length} junctions)`);
  }

  function exportKml(geoOverride) {
    if (!S.base) { UI.toast('पहले base चाहिए', true); return; }
    const geo = geoOverride || S.geo;
    const fit = geo ? ML.Geo.solveCalibration(geo) : null;
    if (!fit || !fit.ok) {
      UI.toast('KML बनाने से पहले GPS कैलिब्रेशन सेट करें', true);
      if ($('geoDlg').hidden) openGeoModal();
      return;
    }
    const mbRes = window.MLMB && window.MLMB.res ? window.MLMB.res : null;
    const out = ML.KmlOut.write({
      base: S.base,
      mbRes,
      geo,
      fieldRecords: S.fieldRecords,
      name: S.fileName || 'MaapLekh Network',
      opts: { roadOffset: Number($('outOffset') && $('outOffset').value) || 1.8 }
    });
    UI.download(`${UI.stem()}-georef.kml`, out.kml, 'application/vnd.google-earth.kml+xml');
    UI.toast(`Google Earth KML बनी (${out.stats.lines} lines, ${out.stats.laid} laid, ${out.stats.hsc} HSC)`);
  }

  $('exportMobilePack').addEventListener('click', exportMobilePack);
  $('exportKmlBtn').addEventListener('click', () => exportKml());
  $('geoExportPack').addEventListener('click', () => {
    if (G.draft && ML.Geo.solveCalibration(G.draft).ok) saveGeoDraft();
    exportMobilePack();
  });
  $('geoExportKml').addEventListener('click', () => {
    if (G.draft && ML.Geo.solveCalibration(G.draft).ok) saveGeoDraft();
    exportKml(S.geo || G.draft);
  });

  // ---------------- Field import & summary ----------------
  function refreshFieldSummary() {
    const geoInfo = $('fieldGeoInfo');
    const fit = S.geo ? ML.Geo.solveCalibration(S.geo) : null;
    if (geoInfo) {
      if (fit && fit.ok) {
        geoInfo.textContent = fit.mode === 'gcp'
          ? `GPS तैयार (${fit.count} बिंदु · औसत त्रुटि ${fit.rmsM.toFixed(2)} m)`
          : `GPS तैयार (UTM Zone ${fit.zone}${fit.hemi})`;
      } else {
        geoInfo.textContent = 'GPS कैलिब्रेशन सेट नहीं — Mobile पैक बनाने से पहले सेट करें।';
      }
    }
    const coordBar = $('geoCoordBar');
    if (coordBar && (!fit || !fit.ok)) coordBar.hidden = true;

    const recs = S.fieldRecords || [];
    const cntEl = $('fieldCount');
    if (cntEl) cntEl.textContent = recs.length ? `(${recs.length})` : '';

    const statsEl = $('fieldStats');
    if (statsEl) {
      if (!recs.length) {
        statsEl.innerHTML = '';
      } else {
        const hsc = recs.filter((r) => r.type === 'HSC').reduce((s, r) => s + (Number(r.count) > 0 ? Number(r.count) : 1), 0);
        const valve = recs.filter((r) => r.type === 'VALVE').length;
        const note = recs.filter((r) => r.type === 'NOTE').length;
        const photos = recs.reduce((s, r) => s + (r.photos ? r.photos.length : 0), 0);
        statsEl.innerHTML =
          (hsc ? `<span class="chip ok">HSC ${hsc}</span>` : '') +
          (valve ? `<span class="chip">Valve ${valve}</span>` : '') +
          (note ? `<span class="chip warn">Note ${note}</span>` : '') +
          (photos ? `<span class="chip">📷 ${photos}</span>` : '');
      }
    }

    const tabEl = $('mbTabField');
    if (tabEl) {
      if (!recs.length) {
        tabEl.innerHTML = '<div class="muted" style="padding:10px">अभी कोई फ़ील्ड / HSC डेटा नहीं। मोबाइल ऐप से प्राप्त फ़ाइल यहाँ डालें।</div>';
      } else {
        tabEl.innerHTML = `<table><thead><tr><th>दिनांक</th><th>प्रकार</th><th>Line</th><th>Ch (m)</th><th>विवरण</th><th>मापा</th><th>फ़ोटो</th></tr></thead><tbody>` +
          recs.map((r, i) => {
            const detail = r.type === 'HSC'
              ? `${r.consumer || r.houseNo || 'HSC'} (×${r.count ?? 1})`
              : r.type === 'VALVE'
                ? `${r.valveType || 'Valve'}${r.dia ? ' ' + r.dia + ' mm' : ''}`
                : (r.remarks || r.roadType || (r.length ? r.length + ' m' : ''));
            const ch = Number.isFinite(r.chainage) ? f2(r.chainage) : (r.chFrom !== null && r.chFrom !== undefined ? `${f2(r.chFrom)}–${f2(r.chTo)}` : '');
            const pCnt = r.photos ? r.photos.length : 0;
            return `<tr data-fidx="${i}"><td>${esc(r.date || '')}</td><td>${esc(r.type)}</td><td>${esc(r.line || '')}</td><td class="num">${esc(ch)}</td><td class="note">${esc(detail)}</td><td>${esc(r.measuredBy || '')}</td><td>${pCnt ? `<button class="photo-btn" data-photo-idx="${i}">📷 ${pCnt}</button>` : ''}</td></tr>`;
          }).join('') + `</tbody></table>`;
      }
    }
  }

  function recordPoint(rec) {
    if (Number.isFinite(rec.x) && Number.isFinite(rec.y)) return { x: rec.x, y: rec.y };
    if (!S.base || !rec.line) return null;
    const l = S.base.lines.find((x) => x.no === rec.line);
    if (!l || !l.pts || !l.pts.length) return null;
    const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
    const ch = Number.isFinite(rec.chainage) ? rec.chainage : (Number.isFinite(rec.chFrom) ? rec.chFrom : mLen / 2);
    const k = mLen > 0 ? l.geomLen / mLen : 1;
    return ML.Geom.pointAt(l.pts, Math.max(0, Math.min(l.geomLen, ch * k)));
  }

  $('mbTabField').addEventListener('click', (ev) => {
    const pbtn = ev.target.closest('button[data-photo-idx]');
    if (pbtn) {
      ev.stopPropagation();
      const rec = S.fieldRecords[Number(pbtn.dataset.photoIdx)];
      if (rec && rec.photos && rec.photos.length) openPhotoModal(rec, 0);
      return;
    }
    const tr = ev.target.closest('tr[data-fidx]');
    if (!tr) return;
    const rec = S.fieldRecords[Number(tr.dataset.fidx)];
    if (!rec) return;
    const pt = recordPoint(rec);
    if (pt) {
      UI.zoomTo(pt.x, pt.y, 40);
      UI.flashAt(pt.x, pt.y);
    }
  });

  function openPhotoModal(rec, idx) {
    const ph = rec.photos && rec.photos[idx];
    if (!ph) return;
    $('photoTitle').textContent = `${rec.type}${rec.line ? ' · ' + rec.line : ''} (${rec.date || ''})`;
    $('photoImg').src = ph.dataUrl || ph;
    const gpsTxt = rec.gps && Number.isFinite(rec.gps.lat) ? `GPS: ${rec.gps.lat.toFixed(6)}, ${rec.gps.lon.toFixed(6)}` : '';
    $('photoMeta').textContent = [rec.consumer || rec.valveType || '', rec.remarks || '', gpsTxt].filter(Boolean).join(' · ');
    $('photoDlg').hidden = false;
  }
  $('photoClose').addEventListener('click', () => { $('photoDlg').hidden = true; });

  $('fieldImportFile').addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    if (!S.base) { UI.toast('पहले base चाहिए', true); return; }
    await UI.busy(async () => {
      const doc = JSON.parse(await f.text());
      const v = ML.Field.validateFieldExport(doc);
      if (!v.ok) { UI.toast(v.error, true); return; }
      const M = window.MLMB;
      const res = ML.Field.mergeIntoProject({
        existingEntries: M ? M.entries : [],
        lockedBills: M ? M.lockedBills : [],
        existingFieldRecords: S.fieldRecords || [],
        existingGeo: S.geo,
        fieldDoc: doc
      });
      if (!res.addedMb.length && !res.addedField.length && !res.updatedGeo) {
        UI.toast(`कोई नया रिकॉर्ड नहीं जुड़ा (दोहराव: ${res.skippedDup}, lock बिल: ${res.skippedLocked})`);
        return;
      }
      if (M && res.addedMb.length) M.entries.push(...res.addedMb);
      if (res.addedField.length) {
        S.fieldRecords = (S.fieldRecords || []).concat(res.addedField);
      }
      if (res.updatedGeo) S.geo = res.updatedGeo;
      UI.setDirty(true);
      refreshFieldSummary();
      if (M && M.refresh) M.refresh(); else UI.draw();
      UI.toast(`फ़ील्ड डेटा जुड़ा: ${res.addedMb.length} MB entries, ${res.counts.hsc} HSC, ${res.counts.valve} Valve, ${res.counts.note} Note`);
    });
  });

  // Live Lat, Lon readout on main desktop map
  const mapEl = $('map');
  if (mapEl) {
    mapEl.addEventListener('mousemove', (ev) => {
      const bar = $('geoCoordBar');
      if (!bar) return;
      const fit = S.geo ? ML.Geo.solveCalibration(S.geo) : null;
      if (!fit || !fit.ok || !S.network) { bar.hidden = true; return; }
      const r = mapEl.getBoundingClientRect();
      const x = UI.wx(ev.clientX - r.left), y = UI.wy(ev.clientY - r.top);
      const ll = fit.localToLatLon(x, y);
      bar.textContent = `GPS: ${ll.lat.toFixed(6)}, ${ll.lon.toFixed(6)}`;
      bar.hidden = false;
    });
    mapEl.addEventListener('mouseleave', () => {
      const bar = $('geoCoordBar');
      if (bar) bar.hidden = true;
    });
  }

  // Draw GCP markers + HSC / Valve / Note markers on main map
  UI.hooks.draw.push(() => {
    const ctx = UI.ctx;
    if (S.geo && S.geo.mode === 'gcp' && Array.isArray(S.geo.gcps) && S.base) {
      ctx.save();
      S.geo.gcps.forEach((g, idx) => {
        if (!Number.isFinite(g.x) || !Number.isFinite(g.y)) return;
        const x = UI.sx(g.x), y = UI.sy(g.y);
        ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#16a34a'; ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`G${idx + 1}`, x, y - 11);
      });
      ctx.restore();
    }

    if (S.mode !== 'mb' || !S.fieldRecords || !S.fieldRecords.length) return;
    for (const r of S.fieldRecords) {
      if (r.type !== 'HSC' && r.type !== 'VALVE' && r.type !== 'NOTE') continue;
      const pt = recordPoint(r);
      if (!pt) continue;
      const x = UI.sx(pt.x), y = UI.sy(pt.y);
      ctx.save();
      if (r.type === 'HSC') {
        ctx.fillStyle = '#0284c7'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (r.type === 'VALVE') {
        ctx.fillStyle = '#7c3aed'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x, y - 6.5); ctx.lineTo(x + 6.5, y); ctx.lineTo(x, y + 6.5); ctx.lineTo(x - 6.5, y); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = '#d97706'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  });

  UI.hooks.baseChanged.push(refreshFieldSummary);
  refreshFieldSummary();
})();
