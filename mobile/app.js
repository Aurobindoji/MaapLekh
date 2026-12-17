/* MaapLekh Field — Offline Mobile PWA & Native Bridge App */
(function () {
  'use strict';
  const ML = window.ML;
  const Platform = window.MLPlatform;
  const Store = window.MLStore;
  const $ = (id) => document.getElementById(id);

  // Compact Hindi <-> English strings for mobile UI
  const EN = {
    'कोई पैक नहीं खुला': 'No pack opened',
    'GPS बंद': 'GPS off',
    'GPS चालू': 'GPS on',
    'टेस्ट GPS': 'Test GPS',
    'GPS अभी सेट नहीं है — लाइव लोकेशन के लिए 2 बिंदु मिलाएँ।': 'GPS not calibrated yet — match 2 points for live location.',
    '📍 GPS मिलाएँ': '📍 Calibrate GPS',
    '＋ यहाँ मार्क करें': '＋ Mark here',
    '📋 रिकॉर्ड': '📋 Records',
    'पूरी लाइन': 'Full line',
    'बचा हिस्सा': 'Remaining',
    'GPS Ch तक': 'To GPS Ch',
    '✔ सहेजें (ऑफलाइन)': '✔ Save (offline)',
    'फ़ील्ड रिकॉर्ड': 'Field records',
    'फ़ोन में सुरक्षित': 'Saved on device',
    '📤 Desktop के लिए भेजें (.json)': '📤 Export for Desktop (.json)',
    '🎯 साइट पर GPS मिलाएँ (2–3 बिंदु)': '🎯 Calibrate GPS on site (2–3 pts)',
    'नक्शे के किसी जंक्शन पर खड़े होकर "वर्तमान GPS लें" दबाएँ। कम से कम 2 दूर-दूर के जंक्शन जोड़ें।': 'Stand at a junction on the map and tap "Use current GPS". Add at least 2 well-separated junctions.',
    '📍 वर्तमान GPS लें': '📍 Use current GPS',
    'बिंदु जोड़ें': 'Add point',
    'लागू करें': 'Apply',
    'हटाएँ': 'Clear',
    'बिछी पाइप': 'Laid pipe',
    'सड़क': 'Road',
    'आप (GPS)': 'You (GPS)',
    'पाइप': 'Pipe',
    'वाल्व': 'Valve',
    'नोट': 'Note',
    'सभी': 'All',
    '🎯 टेस्ट GPS': '🎯 Test GPS'
  };

  const state = {
    pack: null,
    geo: null,
    fit: null,
    records: [],
    gpsWatch: null,
    gpsOn: false,
    simMode: false,
    gpsFix: null,      // { lat, lon, accuracy, ts }
    userPt: null,      // { x, y }
    nearest: [],       // ML.Geo.nearestLines(...)
    selLineNo: null,
    view: { cx: 0, cy: 0, k: 2 },
    activeType: 'PIPE',
    roadKind: 'CC',
    photos: [],
    recFilter: '',
    calDraft: [],
    lang: 'hi',
    theme: 'light'
  };

  const tr = (s) => (state.lang === 'en' && EN[s] ? EN[s] : s);

  let toastTimer = null;
  function toast(msg, isErr) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (isErr ? ' err' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, isErr ? 4500 : 2500);
  }

  // ---------------- Theme & Language ----------------
  function applyTheme(t) {
    state.theme = t === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = state.theme;
    $('themeBtn').textContent = state.theme === 'dark' ? '☀' : '☾';
    Store.setMeta('theme', state.theme);
    draw();
  }

  function applyLang(l) {
    state.lang = l === 'en' ? 'en' : 'hi';
    $('langBtn').textContent = state.lang === 'en' ? 'हि' : 'EN';
    Store.setMeta('lang', state.lang);
    $('bannerCalibBtn').textContent = tr('📍 GPS मिलाएँ');
    $('calibBannerTxt').textContent = tr('GPS अभी सेट नहीं है — लाइव लोकेशन के लिए 2 बिंदु मिलाएँ।');
    $('markCurrentBtn').textContent = tr('＋ यहाँ मार्क करें');
    $('saveRecBtn').textContent = tr('✔ सहेजें (ऑफलाइन)');
    $('exportFieldBtn').textContent = tr('📤 Desktop के लिए भेजें (.json)');
    $('simGpsBtn').textContent = tr('🎯 टेस्ट GPS');
    updateHud();
    draw();
  }

  // ---------------- Built-in Demo Pack ----------------
  function makeDemoPack() {
    const lines = [
      { no: 'P-1', from: 'J-1', to: 'J-2', dia: 150, material: 'DI', designLen: 100, geomLen: 100, pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
      { no: 'P-2', from: 'J-2', to: 'J-3', dia: 110, material: 'HDPE', designLen: 113.14, geomLen: 113.14, pts: [{ x: 100, y: 0 }, { x: 140, y: 40 }, { x: 100, y: 80 }] },
      { no: 'P-3', from: 'J-2', to: 'J-7', dia: 150, material: 'DI', designLen: 50, geomLen: 50, pts: [{ x: 100, y: 0 }, { x: 150, y: 0 }] },
      { no: 'P-6', from: 'J-7', to: 'J-4', dia: 150, material: 'DI', designLen: 50, geomLen: 50, pts: [{ x: 150, y: 0 }, { x: 200, y: 0 }] },
      { no: 'P-4', from: 'J-4', to: 'J-5', dia: 110, material: 'HDPE', designLen: 100, geomLen: 100, pts: [{ x: 200, y: 0 }, { x: 300, y: 0 }] },
      { no: 'P-5', from: 'J-6', to: 'J-7', dia: 110, material: 'HDPE', designLen: 60, geomLen: 60, pts: [{ x: 150, y: -60 }, { x: 150, y: 0 }] }
    ];
    const junctions = [
      { no: 'J-1', x: 0, y: 0, gl: 80.1 },
      { no: 'J-2', x: 100, y: 0, gl: 80.4 },
      { no: 'J-3', x: 100, y: 80, gl: 81.0 },
      { no: 'J-4', x: 200, y: 0, gl: 79.9 },
      { no: 'J-5', x: 300, y: 0, gl: 79.5 },
      { no: 'J-6', x: 150, y: -60, gl: 80.0 },
      { no: 'J-7', x: 150, y: 0, gl: 80.2 }
    ];
    return {
      app: 'MaapLekh',
      kind: 'mobile-pack',
      version: 1,
      created: new Date().toISOString(),
      projectName: 'नमूना वार्ड नेटवर्क (Demo)',
      unitScale: 1,
      geo: ML.Geo.makeDemoGeo(junctions, 25.3176, 82.9739),
      lines,
      junctions,
      existingProgress: {
        'P-1': { laidLen: 60, roadLen: 30, laid: [[0, 60]], road: [[0, 30]], hscCount: 2 }
      },
      existingField: []
    };
  }

  // ---------------- Pack Loading & Calibration ----------------
  function refreshCalibration() {
    state.fit = state.geo ? ML.Geo.solveCalibration(state.geo) : null;
    const ok = !!(state.fit && state.fit.ok);
    $('calibBanner').hidden = !state.pack || ok;
    $('calibBtn').classList.toggle('on', ok);
  }

  async function setPack(pack, siteGeo) {
    state.pack = pack;
    state.geo = siteGeo || pack.geo || null;
    await Store.setMeta('pack', pack);
    if (siteGeo) await Store.setMeta('siteGeo', siteGeo);
    $('welcomeCard').hidden = true;
    $('gpsHud').hidden = false;
    $('mapLegend').hidden = false;
    $('bottomBar').hidden = false;
    $('projTitle').textContent = pack.projectName || 'MaapLekh';
    refreshCalibration();
    fitView();
    if (state.fit && state.fit.ok && !state.gpsOn) startGps();
    draw();
  }

  async function handlePackFile(file) {
    if (!file) return;
    try {
      const doc = JSON.parse(await file.text());
      const v = ML.Field.validateMobilePack(doc);
      if (!v.ok) { toast(v.error, true); return; }
      await Store.setMeta('siteGeo', null);
      await setPack(doc, null);
      toast(state.lang === 'en' ? `Loaded: ${doc.lines.length} lines` : `पैक खुला: ${doc.lines.length} lines`);
    } catch (e) {
      toast((state.lang === 'en' ? 'Invalid file: ' : 'अमान्य फ़ाइल: ') + (e.message || e), true);
    }
  }

  $('packFile').addEventListener('change', (ev) => { handlePackFile(ev.target.files[0]); ev.target.value = ''; });
  $('packFileWelcome').addEventListener('change', (ev) => { handlePackFile(ev.target.files[0]); ev.target.value = ''; });
  $('demoBtn').addEventListener('click', async () => {
    const demo = makeDemoPack();
    await setPack(demo, null);
    // Turn on simulated GPS standing near P-3 / J-2
    enableSimAtPoint({ x: 122, y: 4 });
    toast(state.lang === 'en' ? 'Demo loaded — tap anywhere in Test GPS mode' : 'नमूना खुला — टेस्ट GPS से नक्शे पर कहीं भी टैप करें');
  });

  // ---------------- Canvas Map & Touch/Mouse Navigation ----------------
  const cv = $('mapCanvas');
  const ctx = cv.getContext('2d');
  const W = () => cv.getBoundingClientRect().width;
  const H = () => cv.getBoundingClientRect().height;
  const sx = (x) => (x - state.view.cx) * state.view.k + W() / 2;
  const sy = (y) => H() / 2 - (y - state.view.cy) * state.view.k;
  const wx = (px) => (px - W() / 2) / state.view.k + state.view.cx;
  const wy = (py) => state.view.cy - (py - H() / 2) / state.view.k;

  function resize() {
    const r = cv.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.round(r.width * dpr));
    cv.height = Math.max(1, Math.round(r.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  window.addEventListener('resize', resize);

  function fitView() {
    if (!state.pack || !state.pack.lines.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l of state.pack.lines) {
      for (const p of l.pts) {
        if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y;
        if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y;
      }
    }
    const w = Math.max(1, W()), h = Math.max(1, H());
    state.view.cx = (x0 + x1) / 2;
    state.view.cy = (y0 + y1) / 2;
    state.view.k = Math.min((w * 0.84) / Math.max(x1 - x0, 10), (h * 0.65) / Math.max(y1 - y0, 10));
    draw();
  }

  function strokePts(pts, col, lw, offsetPx = 0) {
    if (!pts || pts.length < 2) return;
    const P = pts.map((p) => ({ x: sx(p.x), y: sy(p.y) }));
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = 0; i < P.length; i++) {
      let x = P[i].x, y = P[i].y;
      if (offsetPx) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
        let nx = -(b.y - a.y), ny = b.x - a.x;
        const n = Math.hypot(nx, ny) || 1;
        x += (nx / n) * offsetPx;
        y += (ny / n) * offsetPx;
      }
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }

  function recordLocalPoint(r) {
    if (Number.isFinite(r.x) && Number.isFinite(r.y)) return { x: r.x, y: r.y };
    if (!state.pack || !r.line) return null;
    const l = state.pack.lines.find((x) => x.no === r.line);
    if (!l || !l.pts || !l.pts.length) return null;
    const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
    const ch = Number.isFinite(r.chainage) ? r.chainage : (Number.isFinite(r.chFrom) ? r.chFrom : mLen / 2);
    const k = mLen > 0 ? l.geomLen / mLen : 1;
    return ML.Geom.pointAt(l.pts, Math.max(0, Math.min(l.geomLen, ch * k)));
  }

  function draw() {
    const w = W(), h = H();
    ctx.clearRect(0, 0, w, h);
    if (!state.pack) return;
    const dark = state.theme === 'dark';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Design lines
    for (const l of state.pack.lines) {
      strokePts(l.pts, dark ? '#475569' : '#94a3b8', 3);
    }

    // 2. Existing progress from desktop pack
    const prog = state.pack.existingProgress || {};
    for (const l of state.pack.lines) {
      const pr = prog[l.no];
      if (!pr) continue;
      const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
      const k = mLen > 0 ? l.geomLen / mLen : 1;
      for (const [a, b] of pr.laid || []) {
        strokePts(ML.Geom.substring(l.pts, a * k, b * k), '#16a34a', 5.5);
      }
      for (const [a, b] of pr.road || []) {
        strokePts(ML.Geom.substring(l.pts, a * k, b * k), '#f97316', 3.5, 5);
      }
    }

    // 3. New mobile field records (PIPE & ROAD)
    const lineMap = new Map(state.pack.lines.map((l) => [l.no, l]));
    for (const r of state.records) {
      if (r.type !== 'PIPE' && r.type !== 'ROAD') continue;
      const l = lineMap.get(r.line);
      if (!l) continue;
      const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
      const k = mLen > 0 ? l.geomLen / mLen : 1;
      let a = 0, b = mLen;
      if (Number.isFinite(r.chFrom) && Number.isFinite(r.chTo)) {
        a = Math.min(r.chFrom, r.chTo);
        b = Math.max(r.chFrom, r.chTo);
      } else if (Number.isFinite(r.length)) {
        a = 0; b = Math.min(mLen, r.length);
      }
      const sub = ML.Geom.substring(l.pts, a * k, b * k);
      if (r.type === 'PIPE') strokePts(sub, '#22c55e', 6.5);
      else strokePts(sub, '#fb923c', 4.2, 6);
    }

    // 4. Selected pipe highlight
    if (state.selLineNo && lineMap.has(state.selLineNo)) {
      const sl = lineMap.get(state.selLineNo);
      strokePts(sl.pts, '#d946ef55', 14);
      strokePts(sl.pts, '#d946ef', 4.5);
    }

    // 5. HSC / Valve / Note pins (existing + new)
    const pins = (state.pack.existingField || []).concat(state.records.filter((r) => r.type === 'HSC' || r.type === 'VALVE' || r.type === 'NOTE'));
    for (const p of pins) {
      const pt = recordLocalPoint(p);
      if (!pt) continue;
      const x = sx(pt.x), y = sy(pt.y);
      if (p.type === 'HSC') {
        ctx.fillStyle = '#0284c7'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (p.type === 'VALVE') {
        ctx.fillStyle = '#7c3aed'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = '#d97706'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    // 6. Junctions & readable labels
    ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
    const visJns = state.pack.junctions.filter((j) => {
      const x = sx(j.x), y = sy(j.y);
      return x > -20 && x < w + 20 && y > -20 && y < h + 20;
    });
    for (const j of visJns) {
      ctx.beginPath(); ctx.arc(sx(j.x), sy(j.y), 3.2, 0, Math.PI * 2); ctx.fill();
    }
    if (visJns.length < 180) {
      ctx.font = '11px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      for (const j of visJns) ctx.fillText(j.no, sx(j.x) + 5, sy(j.y) - 5);
    }
    ctx.textAlign = 'center';
    ctx.font = '600 11.5px "Segoe UI", sans-serif';
    for (const l of state.pack.lines) {
      if (l.geomLen * state.view.k < 46) continue;
      const m = ML.Geom.pointAt(l.pts, l.geomLen / 2);
      const x = sx(m.x), y = sy(m.y);
      if (x < -30 || x > w + 30 || y < -30 || y > h + 30) continue;
      const tw = ctx.measureText(l.no).width + 8;
      ctx.fillStyle = dark ? '#0f172ad8' : '#ffffffd8';
      ctx.fillRect(x - tw / 2, y - 8, tw, 16);
      ctx.fillStyle = l.no === state.selLineNo ? '#d946ef' : (dark ? '#93c5fd' : '#1d4ed8');
      ctx.fillText(l.no, x, y + 4);
    }

    // 7. Live GPS location + dashed snap line to nearest pipe
    if (state.userPt) {
      const ux = sx(state.userPt.x), uy = sy(state.userPt.y);
      const accM = state.gpsFix && Number.isFinite(state.gpsFix.accuracy) ? state.gpsFix.accuracy : 6;
      const accPx = Math.max(12, accM * state.view.k);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.14)';
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(ux, uy, accPx, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      if (state.nearest.length && state.nearest[0].foot) {
        const ft = state.nearest[0].foot;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(ux, uy); ctx.lineTo(sx(ft.x), sy(ft.y)); ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(ux, uy, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  // Touch + Mouse pan/zoom/tap
  let touchState = null;
  function hitLineAt(px, py) {
    if (!state.pack) return null;
    const x = wx(px), y = wy(py), tol = 22 / state.view.k;
    let best = null, bd = Infinity;
    for (const l of state.pack.lines) {
      const d = ML.Geom.distToPolyline(x, y, l.pts).dist;
      if (d < bd) { bd = d; best = l; }
    }
    return bd <= tol ? best : null;
  }

  function handleMapTap(px, py) {
    if (!state.pack) return;
    if (state.simMode) {
      const pt = { x: wx(px), y: wy(py) };
      enableSimAtPoint(pt);
      return;
    }
    const l = hitLineAt(px, py);
    if (l) {
      state.selLineNo = l.no;
      draw();
      openMarkSheet(l.no);
    }
  }

  cv.addEventListener('touchstart', (ev) => {
    if (ev.touches.length === 1) {
      const t = ev.touches[0];
      touchState = { mode: 'pan', x: t.clientX, y: t.clientY, cx: state.view.cx, cy: state.view.cy, moved: false };
    } else if (ev.touches.length === 2) {
      const [a, b] = ev.touches;
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
      const r = cv.getBoundingClientRect();
      touchState = { mode: 'pinch', dist, k: state.view.k, wx: wx(mx - r.left), wy: wy(my - r.top), moved: true };
    }
  }, { passive: true });

  cv.addEventListener('touchmove', (ev) => {
    if (!touchState) return;
    ev.preventDefault();
    if (touchState.mode === 'pan' && ev.touches.length === 1) {
      const t = ev.touches[0];
      const dx = t.clientX - touchState.x, dy = t.clientY - touchState.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) touchState.moved = true;
      state.view.cx = touchState.cx - dx / state.view.k;
      state.view.cy = touchState.cy + dy / state.view.k;
      draw();
    } else if (touchState.mode === 'pinch' && ev.touches.length === 2) {
      const [a, b] = ev.touches;
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const r = cv.getBoundingClientRect();
      const px = (a.clientX + b.clientX) / 2 - r.left, py = (a.clientY + b.clientY) / 2 - r.top;
      state.view.k = Math.max(0.05, Math.min(200, touchState.k * (dist / Math.max(10, touchState.dist))));
      state.view.cx = touchState.wx - (px - W() / 2) / state.view.k;
      state.view.cy = touchState.wy + (py - H() / 2) / state.view.k;
      draw();
    }
  }, { passive: false });

  cv.addEventListener('touchend', (ev) => {
    if (touchState && touchState.mode === 'pan' && !touchState.moved && ev.changedTouches.length) {
      const r = cv.getBoundingClientRect();
      const t = ev.changedTouches[0];
      handleMapTap(t.clientX - r.left, t.clientY - r.top);
    }
    if (ev.touches.length === 0) touchState = null;
  });

  // Mouse pan / wheel / click for desktop testing
  let mouseDrag = null;
  cv.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    mouseDrag = { x: e.clientX, y: e.clientY, cx: state.view.cx, cy: state.view.cy, moved: false };
  });
  window.addEventListener('mousemove', (e) => {
    if (!mouseDrag) return;
    const dx = e.clientX - mouseDrag.x, dy = e.clientY - mouseDrag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) mouseDrag.moved = true;
    state.view.cx = mouseDrag.cx - dx / state.view.k;
    state.view.cy = mouseDrag.cy + dy / state.view.k;
    draw();
  });
  window.addEventListener('mouseup', (e) => {
    if (mouseDrag && !mouseDrag.moved && e.target === cv) {
      const r = cv.getBoundingClientRect();
      handleMapTap(e.clientX - r.left, e.clientY - r.top);
    }
    mouseDrag = null;
  });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const x = wx(px), y = wy(py);
    state.view.k = Math.max(0.05, Math.min(200, state.view.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    state.view.cx = x - (px - W() / 2) / state.view.k;
    state.view.cy = y + (py - H() / 2) / state.view.k;
    draw();
  }, { passive: false });

  // ---------------- Live GPS & Nearest Pipe HUD ----------------
  function updateLocationFromFix(fix) {
    state.gpsFix = fix;
    if (state.fit && state.fit.ok && state.pack) {
      state.userPt = state.fit.latLonToLocal(fix.lat, fix.lon);
      state.nearest = ML.Geo.nearestLines(state.pack.lines, state.userPt.x, state.userPt.y, 3);
      if (state.nearest.length && !state.selLineNo) state.selLineNo = state.nearest[0].no;
    } else {
      state.userPt = null;
      state.nearest = [];
    }
    updateHud();
    draw();
  }

  function enableSimAtPoint(pt) {
    state.simMode = true;
    $('simGpsBtn').hidden = false;
    $('simGpsBtn').classList.add('on');
    let lat = 25.3176, lon = 82.9739;
    if (state.fit && state.fit.ok) {
      const ll = state.fit.localToLatLon(pt.x, pt.y);
      lat = ll.lat; lon = ll.lon;
    }
    updateLocationFromFix({ lat, lon, accuracy: 3, ts: Date.now() });
    if (state.nearest.length) state.selLineNo = state.nearest[0].no;
    updateHud();
    draw();
  }

  function updateHud() {
    const pill = $('gpsDot');
    const acc = $('gpsAcc');
    const main = $('hudNearest');
    const alts = $('hudAlts');
    $('gpsBtn').classList.toggle('on', state.gpsOn);

    if (state.simMode) {
      pill.textContent = state.lang === 'en' ? 'Simulated GPS' : 'टेस्ट GPS';
      pill.className = 'gps-pill sim';
      acc.textContent = '±3 m';
    } else if (state.gpsOn && state.gpsFix) {
      pill.textContent = tr('GPS चालू');
      pill.className = 'gps-pill';
      acc.textContent = `±${Math.round(state.gpsFix.accuracy || 5)} m`;
    } else if (state.gpsOn) {
      pill.textContent = state.lang === 'en' ? 'Searching GPS…' : 'GPS खोज रहा है…';
      pill.className = 'gps-pill';
      acc.textContent = '';
    } else {
      pill.textContent = tr('GPS बंद');
      pill.className = 'gps-pill off';
      acc.textContent = '';
    }

    if (!Platform.isSecureForGps()) {
      $('simGpsBtn').hidden = false;
    }

    if (!state.pack) { main.textContent = ''; alts.innerHTML = ''; return; }
    if (!state.fit || !state.fit.ok) {
      main.textContent = state.lang === 'en' ? 'Tap any pipe on map to mark, or calibrate GPS.' : 'मार्क करने के लिए नक्शे पर किसी पाइप को छुएँ, या GPS मिलाएँ।';
      alts.innerHTML = '';
      return;
    }
    if (!state.nearest.length) {
      main.textContent = state.lang === 'en' ? 'Waiting for GPS fix or tap any pipe…' : 'GPS लोकेशन की प्रतीक्षा… या नक्शे पर कोई पाइप छुएँ।';
      alts.innerHTML = '';
      return;
    }
    const top = state.nearest[0];
    const dia = top.line.dia ? ` · ${top.line.dia} mm` : '';
    main.textContent = state.lang === 'en'
      ? `Near ${top.no}${dia} · ${top.dist.toFixed(1)} m away · Ch ${top.chainage.toFixed(1)} m`
      : `आप ${top.no}${dia} के पास हैं · ${top.dist.toFixed(1)} m · Ch ${top.chainage.toFixed(1)} m`;

    alts.innerHTML = state.nearest.map((n) =>
      `<button type="button" class="alt-chip ${n.no === state.selLineNo ? 'sel' : ''}" data-pick-line="${n.no}">${n.no} (${n.dist.toFixed(1)}m)</button>`
    ).join('');
  }

  $('hudAlts').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-pick-line]');
    if (!b) return;
    state.selLineNo = b.dataset.pickLine;
    updateHud();
    draw();
    openMarkSheet(state.selLineNo);
  });

  async function startGps() {
    if (!Platform.isSecureForGps()) {
      $('simGpsBtn').hidden = false;
      toast(state.lang === 'en' ? 'HTTPS needed for live GPS; use Test GPS button' : 'HTTP पर फोन GPS ब्लॉक रहता है — "🎯 टेस्ट GPS" आज़माएँ', true);
      return;
    }
    if (state.gpsWatch) return;
    state.simMode = false;
    $('simGpsBtn').classList.remove('on');
    state.gpsOn = true;
    Platform.setWakeLock(true);
    updateHud();
    state.gpsWatch = await Platform.watchLocation(
      (fix) => updateLocationFromFix(fix),
      (err) => {
        $('simGpsBtn').hidden = false;
        $('gpsDot').textContent = state.lang === 'en' ? 'GPS Error' : 'GPS त्रुटि';
        $('gpsDot').className = 'gps-pill err';
        toast(err && err.message ? err.message : 'GPS error', true);
      }
    );
  }

  async function stopGps() {
    state.gpsOn = false;
    state.simMode = false;
    $('simGpsBtn').classList.remove('on');
    if (state.gpsWatch) {
      await Platform.stopWatch(state.gpsWatch);
      state.gpsWatch = null;
    }
    Platform.setWakeLock(false);
    updateHud();
  }

  $('gpsBtn').addEventListener('click', () => {
    if (state.gpsOn) stopGps(); else startGps();
  });
  $('simGpsBtn').addEventListener('click', () => {
    if (state.simMode) {
      state.simMode = false;
      state.userPt = null;
      state.nearest = [];
      $('simGpsBtn').classList.remove('on');
      updateHud();
      draw();
    } else if (state.pack && state.pack.lines.length) {
      const m = state.pack.lines[0].pts[0];
      enableSimAtPoint({ x: m.x + 20, y: m.y + 4 });
      toast(state.lang === 'en' ? 'Test GPS active: tap map to move' : 'टेस्ट GPS चालू: नक्शे पर जहाँ छुएँगे, लोकेशन वहाँ जाएगी');
    }
  });
  $('fitBtn').addEventListener('click', fitView);
  $('recenterBtn').addEventListener('click', () => {
    if (state.userPt) {
      state.view.cx = state.userPt.x;
      state.view.cy = state.userPt.y;
      state.view.k = Math.max(state.view.k, 3.5);
      draw();
    } else fitView();
  });

  // ---------------- Quick-Mark Bottom Sheet ----------------
  function lineStats(lineNo) {
    const l = state.pack.lines.find((x) => x.no === lineNo);
    const pr = (state.pack.existingProgress && state.pack.existingProgress[lineNo]) || { laidLen: 0, roadLen: 0, hscCount: 0 };
    let newPipe = 0, newRoad = 0, newHsc = 0;
    for (const r of state.records) {
      if (r.line !== lineNo) continue;
      if (r.type === 'PIPE') newPipe += Number(r.length) || 0;
      else if (r.type === 'ROAD') newRoad += Number(r.length) || 0;
      else if (r.type === 'HSC') newHsc += Number(r.count) || 1;
    }
    const len = l ? (l.designLen > 0 ? l.designLen : l.geomLen) : 0;
    return { line: l, len, laid: (pr.laidLen || 0) + newPipe, road: (pr.roadLen || 0) + newRoad, hsc: (pr.hscCount || 0) + newHsc };
  }

  function setSheetType(type) {
    state.activeType = type;
    document.querySelectorAll('#typeTabs button').forEach((b) => b.classList.toggle('on', b.dataset.ftype === type));
    $('fPipe').hidden = type !== 'PIPE';
    $('fRoad').hidden = type !== 'ROAD';
    $('fHsc').hidden = type !== 'HSC';
    $('fValve').hidden = type !== 'VALVE';
    $('fNote').hidden = type !== 'NOTE';
  }

  function renderPhotoStrip() {
    $('photoStrip').innerHTML = state.photos.map((p, idx) =>
      `<div class="p-thumb"><img src="${p.dataUrl}" alt=""><button type="button" data-rm-photo="${idx}">✕</button></div>`
    ).join('');
  }

  function openMarkSheet(lineNo) {
    if (!state.pack) return;
    const targetNo = lineNo || state.selLineNo || (state.nearest[0] && state.nearest[0].no) || state.pack.lines[0].no;
    state.selLineNo = targetNo;
    const st = lineStats(targetNo);
    const l = st.line;
    if (!l) return;

    $('msLineTitle').textContent = l.no;
    $('msLineSub').textContent = `${l.from || '?'} → ${l.to || '?'} · ${l.dia ? l.dia + ' mm · ' : ''}${st.len.toFixed(1)} m`;
    $('msProgress').textContent = state.lang === 'en'
      ? `Laid: ${st.laid.toFixed(1)}/${st.len.toFixed(1)} m · Road: ${st.road.toFixed(1)} m · HSC: ${st.hsc}`
      : `बिछी: ${st.laid.toFixed(1)}/${st.len.toFixed(1)} m · सड़क: ${st.road.toFixed(1)} m · HSC: ${st.hsc}`;

    const gpsMatch = state.nearest.find((n) => n.no === l.no);
    const gpsCh = gpsMatch ? Math.round(gpsMatch.chainage * 10) / 10 : Math.round(st.len / 2);

    const rem = Math.max(0, Math.round((st.len - st.laid) * 100) / 100);
    $('inPipeLen').value = rem > 0 ? rem : Math.round(st.len * 100) / 100;
    $('inPipeDia').value = l.dia || '';
    $('inPipeChFrom').value = '';
    $('inPipeChTo').value = '';

    $('inRoadLen').value = rem > 0 ? rem : Math.round(st.len * 100) / 100;
    $('inRoadWidth').value = $('inRoadWidth').value || '1.0';
    $('inRoadChFrom').value = '';
    $('inRoadChTo').value = '';
    updateRoadArea();

    $('inHscCount').value = '1';
    $('inHscCh').value = gpsCh;
    $('inHscConsumer').value = '';

    $('inValveDia').value = l.dia || '';
    $('inValveCh').value = gpsCh;

    $('inDate').value = new Date().toISOString().slice(0, 10);
    $('inBill').value = $('cfgBill').value || '';
    $('inRemarks').value = '';
    state.photos = [];
    renderPhotoStrip();
    setSheetType(state.activeType || 'PIPE');
    $('markSheet').hidden = false;
  }

  function updateRoadArea() {
    const L = Number($('inRoadLen').value) || 0;
    const W = Number($('inRoadWidth').value) || 0;
    $('roadAreaPreview').textContent = L > 0 && W > 0 ? `${(L * W).toFixed(2)} m²` : '';
  }

  $('markCurrentBtn').addEventListener('click', () => openMarkSheet(state.selLineNo));
  $('msClose').addEventListener('click', () => { $('markSheet').hidden = true; });
  $('markBackdrop').addEventListener('click', () => { $('markSheet').hidden = true; });
  $('typeTabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-ftype]');
    if (b) setSheetType(b.dataset.ftype);
  });

  document.querySelectorAll('[data-qpipe]').forEach((b) => b.addEventListener('click', () => {
    const st = lineStats(state.selLineNo);
    const kind = b.dataset.qpipe;
    if (kind === 'full') {
      $('inPipeChFrom').value = 0;
      $('inPipeChTo').value = st.len.toFixed(2);
      $('inPipeLen').value = st.len.toFixed(2);
    } else if (kind === 'rem') {
      const a = Math.min(st.len, st.laid);
      $('inPipeChFrom').value = a.toFixed(2);
      $('inPipeChTo').value = st.len.toFixed(2);
      $('inPipeLen').value = Math.max(0, st.len - a).toFixed(2);
    } else if (kind === 'gps') {
      const m = state.nearest.find((n) => n.no === state.selLineNo);
      const ch = m ? m.chainage : st.len;
      const a = Math.min(ch, st.laid);
      $('inPipeChFrom').value = a.toFixed(2);
      $('inPipeChTo').value = ch.toFixed(2);
      $('inPipeLen').value = Math.max(0, ch - a).toFixed(2);
    }
  }));

  $('roadKindPills').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-rk]');
    if (!b) return;
    state.roadKind = b.dataset.rk;
    $('roadKindPills').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('inRoadLen').addEventListener('input', updateRoadArea);
  $('inRoadWidth').addEventListener('input', updateRoadArea);

  $('noteQuickPills').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-qnote]');
    if (b) $('inRemarks').value = b.dataset.qnote;
  });

  $('inPhoto').addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    try {
      const c = await Platform.compressPhoto(f, 960, 0.72);
      state.photos.push(c);
      renderPhotoStrip();
    } catch (e) {
      toast('फ़ोटो पढ़ने में त्रुटि', true);
    }
  });
  $('photoStrip').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-rm-photo]');
    if (!b) return;
    state.photos.splice(Number(b.dataset.rmPhoto), 1);
    renderPhotoStrip();
  });

  $('saveRecBtn').addEventListener('click', async () => {
    const l = state.pack && state.pack.lines.find((x) => x.no === state.selLineNo);
    if (!l) return;
    const type = state.activeType;
    const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
    const rec = {
      id: ML.Field.newId(),
      createdAt: new Date().toISOString(),
      date: $('inDate').value || new Date().toISOString().slice(0, 10),
      type,
      line: l.no,
      fromJn: l.from || '',
      toJn: l.to || '',
      bill: ($('inBill').value || '').trim(),
      measuredBy: ($('cfgInspector').value || '').trim(),
      remarks: ($('inRemarks').value || '').trim(),
      gps: state.gpsFix ? { lat: state.gpsFix.lat, lon: state.gpsFix.lon, accuracy: state.gpsFix.accuracy } : null,
      photos: state.photos.slice()
    };

    if (type === 'PIPE') {
      const cf = $('inPipeChFrom').value === '' ? null : Number($('inPipeChFrom').value);
      const ct = $('inPipeChTo').value === '' ? null : Number($('inPipeChTo').value);
      let len = $('inPipeLen').value === '' ? null : Number($('inPipeLen').value);
      if (cf !== null && ct !== null && len === null) len = Math.abs(ct - cf);
      if (!(len > 0)) { toast('लंबाई दर्ज करें', true); return; }
      rec.chFrom = cf; rec.chTo = ct; rec.length = len;
      rec.dia = $('inPipeDia').value === '' ? l.dia : Number($('inPipeDia').value);
    } else if (type === 'ROAD') {
      const cf = $('inRoadChFrom').value === '' ? null : Number($('inRoadChFrom').value);
      const ct = $('inRoadChTo').value === '' ? null : Number($('inRoadChTo').value);
      let len = $('inRoadLen').value === '' ? null : Number($('inRoadLen').value);
      if (cf !== null && ct !== null && len === null) len = Math.abs(ct - cf);
      if (!(len > 0)) { toast('सड़क की लंबाई दर्ज करें', true); return; }
      rec.chFrom = cf; rec.chTo = ct; rec.length = len;
      rec.roadType = state.roadKind;
      rec.width = Number($('inRoadWidth').value) || 1;
    } else if (type === 'HSC' || type === 'VALVE' || type === 'NOTE') {
      const ch = type === 'HSC' ? Number($('inHscCh').value) : type === 'VALVE' ? Number($('inValveCh').value) : null;
      const useCh = Number.isFinite(ch) ? ch : (mLen / 2);
      const k = mLen > 0 ? l.geomLen / mLen : 1;
      const pt = ML.Geom.pointAt(l.pts, Math.max(0, Math.min(l.geomLen, useCh * k)));
      rec.chainage = useCh;
      rec.x = pt.x; rec.y = pt.y;
      if (type === 'HSC') {
        rec.count = Math.max(1, parseInt($('inHscCount').value, 10) || 1);
        rec.consumer = ($('inHscConsumer').value || '').trim();
      } else if (type === 'VALVE') {
        rec.valveType = $('inValveType').value;
        rec.dia = $('inValveDia').value === '' ? l.dia : Number($('inValveDia').value);
      } else if (!rec.remarks && !rec.photos.length) {
        toast('टिप्पणी या फ़ोटो जोड़ें', true);
        return;
      }
    }

    await Store.putRecord(rec);
    state.records = await Store.getAllRecords();
    $('recBadge').textContent = state.records.length;
    $('markSheet').hidden = true;
    Platform.vibrate(25);
    draw();
    toast(`${type} सहेजा गया (${l.no})`);
  });

  // ---------------- Records Drawer & Export ----------------
  function renderRecords() {
    $('recBadge').textContent = state.records.length;
    const list = state.records.filter((r) => !state.recFilter || r.type === state.recFilter);
    if (!list.length) {
      $('recList').innerHTML = '<div class="muted" style="padding:12px;text-align:center">अभी कोई रिकॉर्ड नहीं।</div>';
      return;
    }
    $('recList').innerHTML = list.map((r) => {
      const sub = r.type === 'PIPE' ? `${r.length} m${r.dia ? ' · ' + r.dia + ' mm' : ''}`
        : r.type === 'ROAD' ? `${r.roadType} · ${r.length} m × ${r.width} m`
          : r.type === 'HSC' ? `HSC ×${r.count || 1}${r.consumer ? ' · ' + r.consumer : ''}`
            : r.type === 'VALVE' ? `${r.valveType}${r.dia ? ' ' + r.dia + ' mm' : ''}`
              : (r.remarks || 'Note');
      const pCnt = r.photos ? r.photos.length : 0;
      return `<div class="rec-item" data-rline="${r.line || ''}"><div class="r-main"><div class="r-title">${r.type} · ${r.line || ''}</div><div class="r-sub">${r.date || ''} · ${sub}${pCnt ? ' · 📷' + pCnt : ''}</div></div><button class="btn small danger" data-del-rec="${r.id}">✕</button></div>`;
    }).join('');
  }

  $('recordsBtn').addEventListener('click', () => { renderRecords(); $('recordsDrawer').hidden = false; });
  $('recClose').addEventListener('click', () => { $('recordsDrawer').hidden = true; });
  $('recBackdrop').addEventListener('click', () => { $('recordsDrawer').hidden = true; });
  $('recFilterTabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-rf]');
    if (!b) return;
    state.recFilter = b.dataset.rf;
    $('recFilterTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderRecords();
  });
  $('recList').addEventListener('click', async (ev) => {
    const del = ev.target.closest('button[data-del-rec]');
    if (del) {
      ev.stopPropagation();
      if (!confirm('यह रिकॉर्ड हटाएँ?')) return;
      await Store.deleteRecord(del.dataset.delRec);
      state.records = await Store.getAllRecords();
      renderRecords();
      draw();
      return;
    }
    const row = ev.target.closest('.rec-item[data-rline]');
    if (row && row.dataset.rline && state.pack) {
      const l = state.pack.lines.find((x) => x.no === row.dataset.rline);
      if (l && l.pts.length) {
        const m = ML.Geom.pointAt(l.pts, l.geomLen / 2);
        state.selLineNo = l.no;
        state.view.cx = m.x; state.view.cy = m.y;
        $('recordsDrawer').hidden = true;
        draw();
      }
    }
  });
  $('cfgInspector').addEventListener('change', () => Store.setMeta('inspector', $('cfgInspector').value.trim()));
  $('cfgBill').addEventListener('change', () => Store.setMeta('bill', $('cfgBill').value.trim()));

  $('exportFieldBtn').addEventListener('click', async () => {
    if (!state.records.length) { toast('भेजने के लिए कम से कम 1 रिकॉर्ड जोड़ें', true); return; }
    const doc = ML.Field.buildFieldExport({
      projectName: state.pack ? state.pack.projectName : 'MaapLekh',
      inspector: $('cfgInspector').value.trim(),
      geo: state.geo,
      records: state.records
    });
    const stem = (state.pack && state.pack.projectName ? state.pack.projectName : 'maaplekh').replace(/[^A-Za-z0-9_-]+/g, '_');
    const fname = `${stem}-${new Date().toISOString().slice(0, 10)}.maaplekh-field.json`;
    const res = await Platform.shareOrDownload(fname, JSON.stringify(doc), 'application/json');
    if (res !== 'cancelled') toast(`Export तैयार: ${state.records.length} रिकॉर्ड`);
  });

  // ---------------- On-site 2-Point GPS Calibration ----------------
  function renderCalModal() {
    const sel = $('calJnSel');
    const jns = state.pack ? state.pack.junctions : [];
    sel.innerHTML = jns.map((j) => `<option value="${j.no}">${j.no} (${j.x.toFixed(1)}, ${j.y.toFixed(1)})</option>`).join('');
    const fit = ML.Geo.solveCalibration({ mode: 'gcp', gcps: state.calDraft });
    $('calPtsList').innerHTML = state.calDraft.map((p, i) =>
      `<div class="cal-pt"><span>${p.label} → ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</span><button class="btn small danger" data-rm-cal="${i}">✕</button></div>`
    ).join('');
    const st = $('calStatus');
    st.textContent = fit.ok
      ? `तैयार: ${fit.count} बिंदु · स्केल ${fit.scale.toFixed(3)} · त्रुटि ${fit.rmsM.toFixed(2)} m`
      : fit.error;
  }

  function openCalModal() {
    if (!state.pack) { toast('पहले Mobile पैक खोलें', true); return; }
    state.calDraft = (state.geo && state.geo.mode === 'gcp' && Array.isArray(state.geo.gcps)) ? JSON.parse(JSON.stringify(state.geo.gcps)) : [];
    $('calLatLon').value = '';
    renderCalModal();
    $('calibModal').hidden = false;
  }

  $('calibBtn').addEventListener('click', openCalModal);
  $('bannerCalibBtn').addEventListener('click', openCalModal);
  $('calClose').addEventListener('click', () => { $('calibModal').hidden = true; });
  $('calUseGpsBtn').addEventListener('click', async () => {
    try {
      const fix = await Platform.getCurrentLocation();
      $('calLatLon').value = `${fix.lat.toFixed(6)}, ${fix.lon.toFixed(6)}`;
      toast(`GPS मिला (±${Math.round(fix.accuracy || 5)} m)`);
    } catch (e) {
      toast('GPS नहीं मिला: ' + (e && e.message ? e.message : e), true);
    }
  });
  $('calAddBtn').addEventListener('click', () => {
    const jno = $('calJnSel').value;
    const j = state.pack && state.pack.junctions.find((x) => x.no === jno);
    if (!j) return;
    const ll = ML.Geo.parseLatLon($('calLatLon').value);
    if (!ll) { toast('सही Lat, Lon लिखें', true); return; }
    state.calDraft.push({ label: j.no, x: j.x, y: j.y, lat: ll.lat, lon: ll.lon });
    $('calLatLon').value = '';
    renderCalModal();
  });
  $('calPtsList').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-rm-cal]');
    if (!b) return;
    state.calDraft.splice(Number(b.dataset.rmCal), 1);
    renderCalModal();
  });
  $('calSaveBtn').addEventListener('click', async () => {
    const geo = { mode: 'gcp', gcps: state.calDraft };
    const fit = ML.Geo.solveCalibration(geo);
    if (!fit.ok) { toast(fit.error, true); return; }
    state.geo = geo;
    await Store.setMeta('siteGeo', geo);
    refreshCalibration();
    $('calibModal').hidden = true;
    if (!state.gpsOn) startGps();
    draw();
    toast('साइट GPS कैलिब्रेशन लागू हुआ');
  });
  $('calResetBtn').addEventListener('click', async () => {
    state.calDraft = [];
    state.geo = (state.pack && state.pack.geo) || null;
    await Store.setMeta('siteGeo', null);
    refreshCalibration();
    renderCalModal();
    draw();
  });

  // ---------------- Boot & Offline Service Worker ----------------
  $('themeBtn').addEventListener('click', () => applyTheme(state.theme === 'dark' ? 'light' : 'dark'));
  $('langBtn').addEventListener('click', () => applyLang(state.lang === 'hi' ? 'en' : 'hi'));

  async function init() {
    resize();
    const [theme, lang, insp, bill, pack, siteGeo, recs] = await Promise.all([
      Store.getMeta('theme'),
      Store.getMeta('lang'),
      Store.getMeta('inspector'),
      Store.getMeta('bill'),
      Store.getMeta('pack'),
      Store.getMeta('siteGeo'),
      Store.getAllRecords()
    ]);
    if (insp) $('cfgInspector').value = insp;
    if (bill) $('cfgBill').value = bill;
    state.records = recs || [];
    $('recBadge').textContent = state.records.length;
    applyTheme(theme || 'light');
    applyLang(lang || 'hi');
    if (pack) await setPack(pack, siteGeo || null);

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  init();
})();
