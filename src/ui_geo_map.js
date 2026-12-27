/* MaapLekh — Interactive Split-Screen Georeferencing Studio (CAD Drawing + Satellite Slippy Tiles + Live Overlay). */
(function () {
  'use strict';
  const ML = window.ML;

  function createStudio(opts) {
    const cadCv = opts.cadCanvas;
    const satCv = opts.satCanvas;
    const cadCtx = cadCv.getContext('2d');
    const satCtx = satCv.getContext('2d');

    const st = {
      base: null,
      gcps: [],
      fit: null,
      cadPick: null,   // { label, x, y }
      satPin: null,    // { lat, lon }
      cadView: { cx: 0, cy: 0, k: 1 },
      satView: { lat: 25.3176, lon: 82.9739, z: 5 }, // India default until calibrated or searched
      basemap: 'sat',
      overlayOn: true,
      overlayAlpha: 0.9,
      mbRes: null,
      tileErrors: 0,
      tileLoaded: 0
    };

    const TILE_CACHE = new Map();
    const MAX_TILES = 250;

    function getTile(url) {
      if (TILE_CACHE.has(url)) {
        const entry = TILE_CACHE.get(url);
        TILE_CACHE.delete(url);
        TILE_CACHE.set(url, entry);
        return entry;
      }
      if (TILE_CACHE.size >= MAX_TILES) {
        const oldest = TILE_CACHE.keys().next().value;
        TILE_CACHE.delete(oldest);
      }
      const img = new Image();
      const entry = { img, status: 'loading' };
      img.onload = () => {
        entry.status = 'ok';
        st.tileLoaded++;
        drawSat();
      };
      img.onerror = () => {
        entry.status = 'err';
        st.tileErrors++;
        drawSat();
      };
      img.src = url;
      TILE_CACHE.set(url, entry);
      return entry;
    }

    function tileUrls(z, x, y) {
      if (st.basemap === 'osm') {
        return [`https://tile.openstreetmap.org/${z}/${x}/${y}.png`];
      }
      const sat = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
      if (st.basemap === 'hybrid') {
        return [
          sat,
          `https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`,
          `https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`
        ];
      }
      return [sat];
    }

    function resizeCanvas(cv, ctx) {
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return { w: 0, h: 0 };
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.max(1, Math.round(r.width * dpr));
      const ch = Math.max(1, Math.round(r.height * dpr));
      if (cv.width !== cw || cv.height !== ch) {
        cv.width = cw;
        cv.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: r.width, h: r.height };
    }

    // ---------------- CAD Pane ----------------
    const cadW = () => cadCv.getBoundingClientRect().width;
    const cadH = () => cadCv.getBoundingClientRect().height;
    const cadSx = (x) => (x - st.cadView.cx) * st.cadView.k + cadW() / 2;
    const cadSy = (y) => cadH() / 2 - (y - st.cadView.cy) * st.cadView.k;
    const cadWx = (px) => (px - cadW() / 2) / st.cadView.k + st.cadView.cx;
    const cadWy = (py) => st.cadView.cy - (py - cadH() / 2) / st.cadView.k;

    function fitCad() {
      if (!st.base) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const l of st.base.lines || []) {
        for (const p of l.pts || []) {
          if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y;
          if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y;
        }
      }
      if (!Number.isFinite(x0)) {
        for (const j of st.base.junctions || []) {
          if (!j.found || !Number.isFinite(j.x)) continue;
          if (j.x < x0) x0 = j.x; if (j.y < y0) y0 = j.y;
          if (j.x > x1) x1 = j.x; if (j.y > y1) y1 = j.y;
        }
      }
      if (!Number.isFinite(x0)) return;
      const w = Math.max(100, cadW()), h = Math.max(100, cadH());
      st.cadView.cx = (x0 + x1) / 2;
      st.cadView.cy = (y0 + y1) / 2;
      st.cadView.k = Math.min((w * 0.85) / Math.max(x1 - x0, 10), (h * 0.85) / Math.max(y1 - y0, 10));
      drawCad();
    }

    function drawCad() {
      const { w, h } = resizeCanvas(cadCv, cadCtx);
      if (!w || !h) return;
      const dark = document.documentElement.dataset.theme === 'dark';
      cadCtx.fillStyle = dark ? '#0b1220' : '#ffffff';
      cadCtx.fillRect(0, 0, w, h);
      if (!st.base) return;

      cadCtx.lineCap = 'round';
      cadCtx.lineJoin = 'round';
      cadCtx.strokeStyle = dark ? '#60a5fa' : '#2563eb';
      cadCtx.lineWidth = 2;
      for (const l of st.base.lines || []) {
        if (!l.pts || l.pts.length < 2) continue;
        cadCtx.beginPath();
        l.pts.forEach((p, i) => (i ? cadCtx.lineTo(cadSx(p.x), cadSy(p.y)) : cadCtx.moveTo(cadSx(p.x), cadSy(p.y))));
        cadCtx.stroke();
      }

      const jns = (st.base.junctions || []).filter((j) => j.found && Number.isFinite(j.x) && Number.isFinite(j.y));
      cadCtx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      for (const j of jns) {
        const x = cadSx(j.x), y = cadSy(j.y);
        if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;
        cadCtx.beginPath(); cadCtx.arc(x, y, 2.8, 0, Math.PI * 2); cadCtx.fill();
      }
      if (jns.length < 220) {
        cadCtx.font = '11px "Segoe UI", sans-serif';
        cadCtx.textAlign = 'left';
        cadCtx.fillStyle = dark ? '#cbd5e1' : '#334155';
        for (const j of jns) {
          const x = cadSx(j.x), y = cadSy(j.y);
          if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
          cadCtx.fillText(j.no, x + 5, y - 4);
        }
      }

      // Active picked point
      if (st.cadPick) {
        const x = cadSx(st.cadPick.x), y = cadSy(st.cadPick.y);
        cadCtx.strokeStyle = '#d946ef';
        cadCtx.lineWidth = 2.5;
        cadCtx.beginPath(); cadCtx.arc(x, y, 9, 0, Math.PI * 2); cadCtx.stroke();
        cadCtx.fillStyle = '#d946ef';
        cadCtx.beginPath(); cadCtx.arc(x, y, 3.5, 0, Math.PI * 2); cadCtx.fill();
      }

      // Numbered GCP pins
      st.gcps.forEach((g, idx) => {
        const x = cadSx(g.x), y = cadSy(g.y);
        drawPin(cadCtx, x, y, String(idx + 1), '#16a34a');
      });
    }

    function drawPin(ctx, x, y, text, color) {
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    }

    let cadDrag = null;
    cadCv.addEventListener('mousedown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      if (e.button === 1) e.preventDefault();
      cadDrag = { x: e.clientX, y: e.clientY, cx: st.cadView.cx, cy: st.cadView.cy, moved: false, middle: e.button === 1 };
    });
    cadCv.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
    window.addEventListener('mousemove', (e) => {
      if (!cadDrag) return;
      const dx = e.clientX - cadDrag.x, dy = e.clientY - cadDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) cadDrag.moved = true;
      st.cadView.cx = cadDrag.cx - dx / st.cadView.k;
      st.cadView.cy = cadDrag.cy + dy / st.cadView.k;
      drawCad();
    });
    window.addEventListener('mouseup', (e) => {
      if (cadDrag && !cadDrag.moved && !cadDrag.middle && e.target === cadCv && st.base) {
        const r = cadCv.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        let jn = null, bd = 12;
        for (const j of st.base.junctions || []) {
          if (!j.found || !Number.isFinite(j.x)) continue;
          const d = Math.hypot(cadSx(j.x) - px, cadSy(j.y) - py);
          if (d < bd) { bd = d; jn = j; }
        }
        const pt = jn
          ? { label: jn.no, x: jn.x, y: jn.y, jn }
          : { label: `PT-${st.gcps.length + 1}`, x: cadWx(px), y: cadWy(py), jn: null };
        st.cadPick = { label: pt.label, x: pt.x, y: pt.y };
        drawCad();
        if (opts.onCadPick) opts.onCadPick(pt);
      }
      cadDrag = null;
    });
    cadCv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cadCv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      const x = cadWx(px), y = cadWy(py);
      st.cadView.k *= e.deltaY < 0 ? 1.2 : 1 / 1.2;
      st.cadView.cx = x - (px - cadW() / 2) / st.cadView.k;
      st.cadView.cy = y + (py - cadH() / 2) / st.cadView.k;
      drawCad();
    }, { passive: false });

    // ---------------- Satellite / Street Slippy Tile Pane ----------------
    const satW = () => satCv.getBoundingClientRect().width;
    const satH = () => satCv.getBoundingClientRect().height;
    const worldSize = () => 256 * Math.pow(2, st.satView.z);

    function latLonToSatPx(lat, lon) {
      const m = ML.Geo.latLonToMerc(lat, lon);
      const c = ML.Geo.latLonToMerc(st.satView.lat, st.satView.lon);
      const ws = worldSize();
      return {
        x: (m.mx - c.mx) * ws + satW() / 2,
        y: (m.my - c.my) * ws + satH() / 2
      };
    }

    function satPxToLatLon(px, py) {
      const c = ML.Geo.latLonToMerc(st.satView.lat, st.satView.lon);
      const ws = worldSize();
      const mx = Math.max(0, Math.min(1, c.mx + (px - satW() / 2) / ws));
      const my = Math.max(0, Math.min(1, c.my + (py - satH() / 2) / ws));
      return ML.Geo.mercToLatLon(mx, my);
    }

    function drawSat() {
      const { w, h } = resizeCanvas(satCv, satCtx);
      if (!w || !h) return;

      satCtx.fillStyle = '#0f172a';
      satCtx.fillRect(0, 0, w, h);

      const zInt = Math.max(2, Math.min(18, Math.round(st.satView.z)));
      const nTiles = Math.pow(2, zInt);
      const scale = Math.pow(2, st.satView.z - zInt);
      const tilePx = 256 * scale;
      const c = ML.Geo.latLonToMerc(st.satView.lat, st.satView.lon);
      const ws = worldSize();

      const leftMx = c.mx - (w / 2) / ws;
      const topMy = c.my - (h / 2) / ws;
      const tx0 = Math.floor(leftMx * nTiles);
      const ty0 = Math.floor(topMy * nTiles);
      const tx1 = Math.floor((c.mx + (w / 2) / ws) * nTiles);
      const ty1 = Math.floor((c.my + (h / 2) / ws) * nTiles);

      for (let ty = ty0; ty <= ty1; ty++) {
        if (ty < 0 || ty >= nTiles) continue;
        for (let tx = tx0; tx <= tx1; tx++) {
          const wrapX = ((tx % nTiles) + nTiles) % nTiles;
          const dx = (tx - leftMx * nTiles) * tilePx;
          const dy = (ty - topMy * nTiles) * tilePx;
          const urls = tileUrls(zInt, wrapX, ty);
          for (const url of urls) {
            const entry = getTile(url);
            if (entry.status === 'ok') {
              satCtx.drawImage(entry.img, dx, dy, tilePx + 0.6, tilePx + 0.6);
            }
          }
          satCtx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
          satCtx.lineWidth = 1;
          satCtx.strokeRect(dx, dy, tilePx, tilePx);
        }
      }

      if (st.tileErrors > 0 && st.tileLoaded === 0) {
        satCtx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        satCtx.fillRect(10, 10, Math.min(w - 20, 360), 34);
        satCtx.fillStyle = '#fde68a';
        satCtx.font = '12px "Segoe UI", sans-serif';
        satCtx.textAlign = 'left';
        satCtx.fillText(ML.I18n.t('सैटेलाइट टाइल्स लोड नहीं हुईं (ऑफलाइन?) — Lat/Lon या KML से जोड़ें'), 18, 31);
      }

      // Live CAD pipe overlay
      if (st.overlayOn && st.fit && st.fit.ok && st.base) {
        satCtx.save();
        satCtx.globalAlpha = st.overlayAlpha;
        satCtx.lineCap = 'round';
        satCtx.lineJoin = 'round';
        satCtx.strokeStyle = st.basemap === 'osm' ? '#2563eb' : '#38bdf8';
        satCtx.lineWidth = 2.6;
        for (const l of st.base.lines || []) {
          if (!l.pts || l.pts.length < 2) continue;
          satCtx.beginPath();
          l.pts.forEach((p, i) => {
            const ll = st.fit.localToLatLon(p.x, p.y);
            const px = latLonToSatPx(ll.lat, ll.lon);
            if (i) satCtx.lineTo(px.x, px.y); else satCtx.moveTo(px.x, px.y);
          });
          satCtx.stroke();
        }
        // Highlight laid pipes if MB evaluated
        if (st.mbRes && Array.isArray(st.mbRes.entries)) {
          const lineMap = new Map((st.base.lines || []).map((l) => [l.no, l]));
          satCtx.strokeStyle = '#22c55e';
          satCtx.lineWidth = 4;
          for (const e of st.mbRes.entries) {
            if (e.status === 'error' || e.type !== 'PIPE') continue;
            for (const pc of e.pieces || []) {
              const l = lineMap.get(pc.line);
              if (!l || !l.pts || l.pts.length < 2) continue;
              const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
              const k = mLen > 0 ? l.geomLen / mLen : 1;
              const sub = ML.Geom.substring(l.pts, pc.a * k, pc.b * k);
              satCtx.beginPath();
              sub.forEach((p, i) => {
                const ll = st.fit.localToLatLon(p.x, p.y);
                const px = latLonToSatPx(ll.lat, ll.lon);
                if (i) satCtx.lineTo(px.x, px.y); else satCtx.moveTo(px.x, px.y);
              });
              satCtx.stroke();
            }
          }
        }
        satCtx.restore();
      }

      // Active clicked pin on satellite map
      if (st.satPin) {
        const p = latLonToSatPx(st.satPin.lat, st.satPin.lon);
        satCtx.strokeStyle = '#f59e0b';
        satCtx.lineWidth = 2.5;
        satCtx.beginPath(); satCtx.arc(p.x, p.y, 10, 0, Math.PI * 2); satCtx.stroke();
        satCtx.fillStyle = '#f59e0b';
        satCtx.beginPath(); satCtx.arc(p.x, p.y, 4, 0, Math.PI * 2); satCtx.fill();
      }

      // Draggable numbered GCP pins
      st.gcps.forEach((g, idx) => {
        const p = latLonToSatPx(g.lat, g.lon);
        drawPin(satCtx, p.x, p.y, String(idx + 1), '#16a34a');
      });
    }

    let satDrag = null;
    satCv.addEventListener('mousedown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      if (e.button === 1) e.preventDefault();
      const r = satCv.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      // Check if grabbing an existing GCP pin (within 13px) on left button only
      let hitIdx = -1;
      if (e.button === 0) {
        st.gcps.forEach((g, idx) => {
          const p = latLonToSatPx(g.lat, g.lon);
          if (Math.hypot(p.x - px, p.y - py) <= 13) hitIdx = idx;
        });
      }
      const c = ML.Geo.latLonToMerc(st.satView.lat, st.satView.lon);
      satDrag = { x: e.clientX, y: e.clientY, mx: c.mx, my: c.my, moved: false, gcpIdx: hitIdx, middle: e.button === 1 };
    });
    satCv.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

    window.addEventListener('mousemove', (e) => {
      if (!satDrag) return;
      const dx = e.clientX - satDrag.x, dy = e.clientY - satDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) satDrag.moved = true;
      if (satDrag.gcpIdx >= 0) {
        const r = satCv.getBoundingClientRect();
        const ll = satPxToLatLon(e.clientX - r.left, e.clientY - r.top);
        if (opts.onGcpMove) opts.onGcpMove(satDrag.gcpIdx, ll);
      } else {
        const ws = worldSize();
        const nmx = Math.max(0, Math.min(1, satDrag.mx - dx / ws));
        const nmy = Math.max(0, Math.min(1, satDrag.my - dy / ws));
        const ll = ML.Geo.mercToLatLon(nmx, nmy);
        st.satView.lat = ll.lat;
        st.satView.lon = ll.lon;
        drawSat();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (satDrag && !satDrag.moved && !satDrag.middle && satDrag.gcpIdx < 0 && e.target === satCv) {
        const r = satCv.getBoundingClientRect();
        const ll = satPxToLatLon(e.clientX - r.left, e.clientY - r.top);
        st.satPin = ll;
        drawSat();
        if (opts.onSatPick) opts.onSatPick(ll);
      }
      satDrag = null;
    });

    satCv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = satCv.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const before = satPxToLatLon(px, py);
      st.satView.z = Math.max(2, Math.min(19, st.satView.z + (e.deltaY < 0 ? 0.65 : -0.65)));
      const after = satPxToLatLon(px, py);
      st.satView.lat = Math.max(-85, Math.min(85, st.satView.lat + (before.lat - after.lat)));
      st.satView.lon = st.satView.lon + (before.lon - after.lon);
      drawSat();
    }, { passive: false });

    function flyTo(lat, lon, z = 16) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      st.satView.lat = lat;
      st.satView.lon = lon;
      if (z) st.satView.z = Math.max(2, Math.min(19, z));
      drawSat();
    }

    function fitOverlay() {
      if (st.fit && st.fit.ok && st.base) {
        let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
        for (const l of st.base.lines || []) {
          for (const p of l.pts || []) {
            const ll = st.fit.localToLatLon(p.x, p.y);
            if (ll.lat < minLat) minLat = ll.lat; if (ll.lat > maxLat) maxLat = ll.lat;
            if (ll.lon < minLon) minLon = ll.lon; if (ll.lon > maxLon) maxLon = ll.lon;
          }
        }
        if (minLat <= maxLat) {
          const m0 = ML.Geo.latLonToMerc(maxLat, minLon);
          const m1 = ML.Geo.latLonToMerc(minLat, maxLon);
          const spanM = Math.max(m1.mx - m0.mx, m1.my - m0.my, 1e-6);
          const px = Math.min(satW() || 450, satH() || 400) * 0.72;
          const z = Math.max(3, Math.min(18, Math.log2(px / (256 * spanM))));
          flyTo((minLat + maxLat) / 2, (minLon + maxLon) / 2, z);
          return;
        }
      }
      if (st.gcps.length) {
        const lat = st.gcps.reduce((s, g) => s + g.lat, 0) / st.gcps.length;
        const lon = st.gcps.reduce((s, g) => s + g.lon, 0) / st.gcps.length;
        flyTo(lat, lon, 16);
      }
    }

    async function searchPlace(query) {
      const q = String(query || '').trim();
      if (!q) return { ok: false, error: 'खोजने के लिए नाम या निर्देशांक लिखें' };
      const ll = ML.Geo.parseLatLon(q);
      if (ll) {
        st.satPin = ll;
        flyTo(ll.lat, ll.lon, 17);
        if (opts.onSatPick) opts.onSatPick(ll);
        return { ok: true, lat: ll.lat, lon: ll.lon, label: `${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)}` };
      }
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const arr = await res.json();
        if (!arr || !arr.length) return { ok: false, error: 'यह जगह नहीं मिली' };
        const lat = Number(arr[0].lat), lon = Number(arr[0].lon);
        flyTo(lat, lon, 16);
        return { ok: true, lat, lon, label: arr[0].display_name || q };
      } catch (e) {
        return { ok: false, error: 'ऑनलाइन खोज उपलब्ध नहीं — सीधे Lat, Lon या Maps लिंक डालें' };
      }
    }

    function updateData({ base, gcps, fit, cadPick, mbRes, basemap, overlayOn, overlayAlpha }) {
      if (base !== undefined) st.base = base;
      if (gcps !== undefined) st.gcps = gcps;
      if (fit !== undefined) st.fit = fit;
      if (cadPick !== undefined) st.cadPick = cadPick;
      if (mbRes !== undefined) st.mbRes = mbRes;
      if (basemap !== undefined) st.basemap = basemap;
      if (overlayOn !== undefined) st.overlayOn = overlayOn;
      if (overlayAlpha !== undefined) st.overlayAlpha = overlayAlpha;
      drawCad();
      drawSat();
    }

    return {
      updateData,
      fitCad,
      fitOverlay,
      flyTo,
      searchPlace,
      draw: () => { drawCad(); drawSat(); }
    };
  }

  window.MLGeoStudio = { createStudio };
})();
