/**
 * MaapLekh — GPS georeferencing (2/3+ control points Helmert fit + WGS84 UTM),
 * coordinate parsing, Haversine distance, and nearest-pipe / nearest-junction lookup.
 */
(function (root, factory) {
  const Geom = (root.ML && root.ML.Geom) || (typeof require === 'function' ? require('./geom.js') : null);
  const api = factory(Geom);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Geo = api;
})(typeof self !== 'undefined' ? self : this, function (Geom) {
  'use strict';

  const EARTH_R = 6371008.8;
  const WGS_A = 6378137.0;
  const WGS_F = 1 / 298.257223563;
  const WGS_E2 = WGS_F * (2 - WGS_F);
  const WGS_EP2 = WGS_E2 / (1 - WGS_E2);
  const UTM_K0 = 0.9996;
  const M_PER_DEG_LAT = 111319.49079327358;
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  function validLatLon(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat, lon };
  }

  function parseDmsPart(deg, min, sec, hemi) {
    const d = Number(deg);
    const m = min ? Number(min) : 0;
    const s = sec ? Number(sec) : 0;
    if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s)) return NaN;
    let val = Math.abs(d) + m / 60 + s / 3600;
    if (d < 0) val = -val;
    if (hemi && /[SW]/i.test(hemi)) val = -Math.abs(val);
    if (hemi && /[NE]/i.test(hemi)) val = Math.abs(val);
    return val;
  }

  function parseLatLon(str) {
    if (str === null || str === undefined) return null;
    if (typeof str === 'object' && Number.isFinite(str.lat) && Number.isFinite(str.lon)) {
      return validLatLon(str.lat, str.lon);
    }
    const s = String(str).trim();
    if (!s) return null;

    // 1. Google Maps URLs (exact pin !3d!4d first, then query ?q=/ll=/query=, then viewport @lat,lon)
    if (/https?:\/\/|maps\.google|goo\.gl|!3d|@\s*[+-]?\d/i.test(s)) {
      let m = /!3d([+-]?\d+(?:\.\d+)?)!4d([+-]?\d+(?:\.\d+)?)/.exec(s);
      if (m) return validLatLon(Number(m[1]), Number(m[2]));
      m = /[?&](?:q|ll|query)=([+-]?\d+(?:\.\d+)?)(?:\s*,\s*|%2C|\s+)([+-]?\d+(?:\.\d+)?)/i.exec(s);
      if (m) return validLatLon(Number(m[1]), Number(m[2]));
      m = /@([+-]?\d+(?:\.\d+)?),([+-]?\d+(?:\.\d+)?)/.exec(s);
      if (m) return validLatLon(Number(m[1]), Number(m[2]));
    }

    // 2. DMS / DM: 25°19'03.4"N 82°58'26.0"E  or  25°19.057'N, 82°58.433'E
    const dmsRe = /^\s*([+-]?\d{1,3})\s*[°d:\s]\s*(\d{1,2}(?:\.\d+)?)\s*['′m:\s]?(?:\s*(\d{1,2}(?:\.\d+)?)\s*["″s]?)?\s*([NS])?\s*[,;\s/]+\s*([+-]?\d{1,3})\s*[°d:\s]\s*(\d{1,2}(?:\.\d+)?)\s*['′m:\s]?(?:\s*(\d{1,2}(?:\.\d+)?)\s*["″s]?)?\s*([EW])?\s*$/i;
    const dm = dmsRe.exec(s);
    if (dm) {
      const lat = parseDmsPart(dm[1], dm[2], dm[3], dm[4]);
      const lon = parseDmsPart(dm[5], dm[6], dm[7], dm[8]);
      return validLatLon(lat, lon);
    }

    // 3. Decimal: "25.3176, 82.9739" or "25.3176°N 82.9739°E"
    const re = /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:°|deg)?\s*([NS])?\s*[,;\s/]+\s*([+-]?\d+(?:\.\d+)?)\s*(?:°|deg)?\s*([EW])?\s*$/i;
    const m = re.exec(s);
    if (!m) return null;
    let lat = Number(m[1]);
    let lon = Number(m[3]);
    if (m[2] && m[2].toUpperCase() === 'S') lat = -Math.abs(lat);
    if (m[2] && m[2].toUpperCase() === 'N') lat = Math.abs(lat);
    if (m[4] && m[4].toUpperCase() === 'W') lon = -Math.abs(lon);
    if (m[4] && m[4].toUpperCase() === 'E') lon = Math.abs(lon);
    return validLatLon(lat, lon);
  }

  function distanceMeters(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * RAD, p2 = lat2 * RAD;
    const dp = (lat2 - lat1) * RAD, dl = (lon2 - lon1) * RAD;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * (Math.sin(dl / 2) ** 2);
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function utmZoneFor(lat, lon) {
    let z = Math.floor((lon + 180) / 6) + 1;
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) z = 32;
    if (lat >= 72 && lat < 84) {
      if (lon >= 0 && lon < 9) z = 31;
      else if (lon >= 9 && lon < 21) z = 33;
      else if (lon >= 21 && lon < 33) z = 35;
      else if (lon >= 33 && lon < 42) z = 37;
    }
    return Math.max(1, Math.min(60, z));
  }

  function meridionalArc(phi) {
    const e2 = WGS_E2, e4 = e2 * e2, e6 = e4 * e2;
    return WGS_A * (
      (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi
      - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi)
      + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi)
      - (35 * e6 / 3072) * Math.sin(6 * phi)
    );
  }

  function latLonToUtm(lat, lon, forceZone) {
    const zone = forceZone ? Math.max(1, Math.min(60, Math.round(forceZone))) : utmZoneFor(lat, lon);
    const hemi = lat >= 0 ? 'N' : 'S';
    const phi = lat * RAD;
    const lam = lon * RAD;
    const lam0 = ((zone - 1) * 6 - 180 + 3) * RAD;
    const sinP = Math.sin(phi), cosP = Math.cos(phi), tanP = Math.tan(phi);
    const N = WGS_A / Math.sqrt(1 - WGS_E2 * sinP * sinP);
    const T = tanP * tanP;
    const C = WGS_EP2 * cosP * cosP;
    const A = cosP * (lam - lam0);
    const M = meridionalArc(phi);

    const easting = UTM_K0 * N * (
      A
      + (1 - T + C) * (A ** 3) / 6
      + (5 - 18 * T + T * T + 72 * C - 58 * WGS_EP2) * (A ** 5) / 120
    ) + 500000;

    let northing = UTM_K0 * (
      M + N * tanP * (
        (A * A) / 2
        + (5 - T + 9 * C + 4 * C * C) * (A ** 4) / 24
        + (61 - 58 * T + T * T + 600 * C - 330 * WGS_EP2) * (A ** 6) / 720
      )
    );
    if (lat < 0) northing += 10000000;
    return { easting, northing, zone, hemi };
  }

  function utmToLatLon(easting, northing, zone, hemi) {
    const x = easting - 500000;
    const y = (hemi === 'S' || hemi === 's') ? northing - 10000000 : northing;
    const lam0 = ((zone - 1) * 6 - 180 + 3) * RAD;
    const M = y / UTM_K0;
    const mu = M / (WGS_A * (1 - WGS_E2 / 4 - 3 * WGS_E2 * WGS_E2 / 64 - 5 * (WGS_E2 ** 3) / 256));
    const e1 = (1 - Math.sqrt(1 - WGS_E2)) / (1 + Math.sqrt(1 - WGS_E2));
    const e1_2 = e1 * e1, e1_3 = e1_2 * e1, e1_4 = e1_2 * e1_2;

    const phi1 = mu
      + (3 * e1 / 2 - 27 * e1_3 / 32) * Math.sin(2 * mu)
      + (21 * e1_2 / 16 - 55 * e1_4 / 32) * Math.sin(4 * mu)
      + (151 * e1_3 / 96) * Math.sin(6 * mu)
      + (1097 * e1_4 / 512) * Math.sin(8 * mu);

    const sinP1 = Math.sin(phi1), cosP1 = Math.cos(phi1), tanP1 = Math.tan(phi1);
    const C1 = WGS_EP2 * cosP1 * cosP1;
    const T1 = tanP1 * tanP1;
    const N1 = WGS_A / Math.sqrt(1 - WGS_E2 * sinP1 * sinP1);
    const R1 = WGS_A * (1 - WGS_E2) / Math.pow(1 - WGS_E2 * sinP1 * sinP1, 1.5);
    const D = x / (N1 * UTM_K0);
    const D2 = D * D, D3 = D2 * D, D4 = D2 * D2, D5 = D4 * D, D6 = D4 * D2;

    const lat = (phi1 - (N1 * tanP1 / R1) * (
      D2 / 2
      - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * WGS_EP2) * D4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * WGS_EP2 - 3 * C1 * C1) * D6 / 720
    )) * DEG;

    const lon = (lam0 + (
      D
      - (1 + 2 * T1 + C1) * D3 / 6
      + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * WGS_EP2 + 24 * T1 * T1) * D5 / 120
    ) / cosP1) * DEG;

    return { lat, lon };
  }

  function solveCalibration(geo) {
    if (!geo || !geo.mode || geo.mode === 'none') {
      return { ok: false, error: 'GPS कैलिब्रेशन सेट नहीं' };
    }
    if (geo.mode === 'utm') {
      const zone = Number(geo.utmZone);
      const hemi = geo.utmHemi === 'S' ? 'S' : 'N';
      if (!Number.isInteger(zone) || zone < 1 || zone > 60) {
        return { ok: false, error: 'सही UTM Zone (1–60) चुनें' };
      }
      const ox = Number(geo.offsetX) || 0;
      const oy = Number(geo.offsetY) || 0;
      return {
        ok: true,
        mode: 'utm',
        zone,
        hemi,
        scale: 1,
        rotationDeg: 0,
        rmsM: 0,
        residuals: [],
        localToLatLon: (x, y) => utmToLatLon(x + ox, y + oy, zone, hemi),
        latLonToLocal: (lat, lon) => {
          const u = latLonToUtm(lat, lon, zone);
          return { x: u.easting - ox, y: u.northing - oy };
        }
      };
    }
    if (geo.mode === 'gcp') {
      const pts = (Array.isArray(geo.gcps) ? geo.gcps : []).filter(
        (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.lat) && Number.isFinite(p.lon)
      );
      if (pts.length < 2) {
        return { ok: false, error: 'कम से कम 2 कंट्रोल बिंदु (Control Points) जोड़ें' };
      }
      const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
      const lon0 = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
      const cosLat = Math.max(1e-6, Math.cos(lat0 * RAD));
      const mPerLon = M_PER_DEG_LAT * cosLat;

      const enu = pts.map((p) => ({
        x: p.x,
        y: p.y,
        E: (p.lon - lon0) * mPerLon,
        N: (p.lat - lat0) * M_PER_DEG_LAT
      }));
      const mx = enu.reduce((s, p) => s + p.x, 0) / enu.length;
      const my = enu.reduce((s, p) => s + p.y, 0) / enu.length;
      const mE = enu.reduce((s, p) => s + p.E, 0) / enu.length;
      const mN = enu.reduce((s, p) => s + p.N, 0) / enu.length;

      let denom = 0, numA = 0, numB = 0;
      for (const p of enu) {
        const dx = p.x - mx, dy = p.y - my;
        const dE = p.E - mE, dN = p.N - mN;
        denom += dx * dx + dy * dy;
        numA += dx * dE + dy * dN;
        numB += dx * dN - dy * dE;
      }
      if (denom < 1.0) {
        return { ok: false, error: 'चुने हुए बिंदु बहुत पास हैं (कम से कम 2 m दूरी रखें)' };
      }
      const a = numA / denom;
      const b = numB / denom;
      const scale = Math.hypot(a, b);
      if (scale < 1e-6) {
        return { ok: false, error: 'GPS बिंदुओं की दूरी बहुत कम है' };
      }
      const tx = mE - (a * mx - b * my);
      const ty = mN - (b * mx + a * my);
      const det = a * a + b * b;

      const residuals = enu.map((p, idx) => {
        const E = a * p.x - b * p.y + tx;
        const N = b * p.x + a * p.y + ty;
        return { idx, label: pts[idx].label || '', errM: Math.hypot(E - p.E, N - p.N) };
      });
      const rmsM = Math.sqrt(residuals.reduce((s, r) => s + r.errM * r.errM, 0) / residuals.length);

      return {
        ok: true,
        mode: 'gcp',
        scale,
        rotationDeg: Math.atan2(b, a) * DEG,
        rmsM,
        residuals,
        count: pts.length,
        localToLatLon: (x, y) => {
          const E = a * x - b * y + tx;
          const N = b * x + a * y + ty;
          return { lat: lat0 + N / M_PER_DEG_LAT, lon: lon0 + E / mPerLon };
        },
        latLonToLocal: (lat, lon) => {
          const dE = (lon - lon0) * mPerLon - tx;
          const dN = (lat - lat0) * M_PER_DEG_LAT - ty;
          return { x: (a * dE + b * dN) / det, y: (-b * dE + a * dN) / det };
        }
      };
    }
    return { ok: false, error: 'अज्ञात कैलिब्रेशन मोड' };
  }

  function nearestLines(lines, x, y, maxCount = 5) {
    if (!Array.isArray(lines) || !Number.isFinite(x) || !Number.isFinite(y)) return [];
    const out = [];
    for (const l of lines) {
      if (!l || !l.pts || l.pts.length < 2) continue;
      const gLen = l.geomLen > 0 ? l.geomLen : Geom.length(l.pts);
      const mLen = l.designLen > 0 ? l.designLen : gLen;
      const res = Geom.distToPolyline(x, y, l.pts);
      const mCh = gLen > 0 ? (res.chainage / gLen) * mLen : res.chainage;
      const foot = Geom.pointAt(l.pts, res.chainage);
      out.push({
        line: l,
        no: l.no,
        dist: res.dist,
        geomChainage: res.chainage,
        chainage: mCh,
        geomLen: gLen,
        measureLen: mLen,
        pct: gLen > 0 ? (res.chainage / gLen) * 100 : 0,
        foot
      });
    }
    out.sort((p, q) => p.dist - q.dist);
    return out.slice(0, maxCount);
  }

  function nearestJunctions(junctions, x, y, maxCount = 3) {
    if (!Array.isArray(junctions) || !Number.isFinite(x) || !Number.isFinite(y)) return [];
    const out = [];
    for (const j of junctions) {
      if (!j || !Number.isFinite(j.x) || !Number.isFinite(j.y)) continue;
      out.push({ junction: j, no: j.no, dist: Math.hypot(x - j.x, y - j.y) });
    }
    out.sort((p, q) => p.dist - q.dist);
    return out.slice(0, maxCount);
  }

  function makeDemoGeo(items, centerLat = 25.3176, centerLon = 82.9739) {
    const pts = [];
    for (const it of items || []) {
      if (it && Number.isFinite(it.x) && Number.isFinite(it.y)) pts.push({ x: it.x, y: it.y });
      else if (it && Array.isArray(it.pts)) for (const p of it.pts) pts.push({ x: p.x, y: p.y });
    }
    if (!pts.length) pts.push({ x: 0, y: 0 }, { x: 100, y: 0 });
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const mPerLon = M_PER_DEG_LAT * Math.cos(centerLat * RAD);
    const pt = (label, dx, dy) => ({
      label,
      x: cx + dx,
      y: cy + dy,
      lat: centerLat + dy / M_PER_DEG_LAT,
      lon: centerLon + dx / mPerLon
    });
    return {
      mode: 'gcp',
      gcps: [pt('DEMO-1', -50, -30), pt('DEMO-2', 50, 30)]
    };
  }

  const MAX_MERC_LAT = 85.05112878;

  function latLonToMerc(lat, lon) {
    const clamped = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
    const s = Math.sin(clamped * RAD);
    const mx = (lon + 180) / 360;
    const my = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    return { mx, my };
  }

  function mercToLatLon(mx, my) {
    const lon = mx * 360 - 180;
    const n = Math.PI - 2 * Math.PI * my;
    const lat = Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))) * DEG;
    return { lat, lon };
  }

  function detectUtmCandidate(base) {
    const pts = [];
    for (const l of (base && base.lines) || []) {
      for (const p of l.pts || []) if (Number.isFinite(p.x) && Number.isFinite(p.y)) pts.push(p);
    }
    if (!pts.length) {
      for (const j of (base && base.junctions) || []) {
        if (j.found && Number.isFinite(j.x) && Number.isFinite(j.y)) pts.push(j);
      }
    }
    if (!pts.length) return { likely: false };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const likely = cx >= 100000 && cx <= 900000 && cy >= 500000 && cy <= 9500000;
    return likely ? { likely: true, cx, cy, suggestedZone: 44, suggestedHemi: 'N' } : { likely: false };
  }

  function qualityWarnings(fit, geo, base) {
    const warns = [];
    if (!fit || !fit.ok || fit.mode !== 'gcp') return warns;

    // 1. Control point spread vs drawing diagonal
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of (base && base.lines) || []) {
      for (const p of l.pts || []) {
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
      }
    }
    const drawDiag = Number.isFinite(x0) ? Math.hypot(x1 - x0, y1 - y0) : 0;
    const gcps = (geo && Array.isArray(geo.gcps) ? geo.gcps : []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    let gcpSpan = 0;
    for (let i = 0; i < gcps.length; i++) {
      for (let j = i + 1; j < gcps.length; j++) {
        gcpSpan = Math.max(gcpSpan, Math.hypot(gcps[i].x - gcps[j].x, gcps[i].y - gcps[j].y));
      }
    }
    if (drawDiag > 20 && gcpSpan < Math.max(30, drawDiag * 0.15)) {
      warns.push({
        level: 'warn',
        code: 'narrow_span',
        msg: 'कंट्रोल बिंदु बहुत पास-पास हैं — बेहतर सटीकता के लिए नक्शे के विपरीत कोनों से बिंदु चुनें'
      });
    }

    // 2. Scale mismatch > 5%
    if (Math.abs(fit.scale - 1) > 0.05) {
      warns.push({
        level: 'warn',
        code: 'scale_diff',
        msg: `ड्रॉइंग स्केल और GPS दूरी में ${(Math.abs(fit.scale - 1) * 100).toFixed(1)} % अंतर है (स्केल ${fit.scale.toFixed(3)}) — बिंदु या Drawing scale जाँचें`
      });
    }

    // 3. RMS error > 3 m
    if (fit.rmsM > 3 && Array.isArray(fit.residuals) && fit.residuals.length) {
      const worst = fit.residuals.reduce((a, b) => (b.errM > a.errM ? b : a), fit.residuals[0]);
      warns.push({
        level: 'warn',
        code: 'high_rms',
        msg: `औसत त्रुटि अधिक है (${fit.rmsM.toFixed(2)} m) — बिंदु ${worst.label || ('#' + (worst.idx + 1))} (${worst.errM.toFixed(2)} m) दोबारा जाँचें`
      });
    }
    return warns;
  }

  function parseKmlPlacemarks(kmlText) {
    if (!kmlText || typeof kmlText !== 'string') return [];
    const out = [];
    const pmRe = /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi;
    let m;
    while ((m = pmRe.exec(kmlText))) {
      const body = m[1];
      if (!/<Point\b/i.test(body)) continue;
      const nameM = /<name[^>]*>([\s\S]*?)<\/name>/i.exec(body);
      const rawName = nameM ? nameM[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').replace(/<[^>]+>/g, '').trim() : '';
      const coordM = /<Point\b[\s\S]*?<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i.exec(body);
      if (!coordM) continue;
      const parts = coordM[1].trim().split(/[\s,]+/);
      if (parts.length < 2) continue;
      const lon = Number(parts[0]), lat = Number(parts[1]);
      if (!validLatLon(lat, lon)) continue;
      out.push({ name: rawName || `KML-${out.length + 1}`, lat, lon });
    }
    return out;
  }

  function autoMatchKmlPins(placemarks, base, normFn) {
    const norm = normFn || ((s) => String(s ?? '').trim().toUpperCase().replace(/^([A-Z]+)\s*[-_]?\s*0*(\d+)/, '$1-$2'));
    const byKey = new Map();
    for (const j of (base && base.junctions) || []) {
      if (!j || !j.found || !Number.isFinite(j.x) || !Number.isFinite(j.y)) continue;
      const r = String(j.no).trim().toUpperCase();
      const n = norm(j.no);
      if (r && !byKey.has(r)) byKey.set(r, j);
      if (n && !byKey.has(n)) byKey.set(n, j);
    }
    const matched = [], unmatched = [];
    for (const p of placemarks || []) {
      const k1 = String(p.name || '').trim().toUpperCase();
      const k2 = norm(p.name);
      const jn = byKey.get(k1) || byKey.get(k2);
      if (jn) matched.push({ label: jn.no, x: jn.x, y: jn.y, lat: p.lat, lon: p.lon, jn });
      else unmatched.push({ name: p.name, lat: p.lat, lon: p.lon });
    }
    return { matched, unmatched };
  }

  return {
    parseLatLon,
    distanceMeters,
    utmZoneFor,
    latLonToUtm,
    utmToLatLon,
    latLonToMerc,
    mercToLatLon,
    detectUtmCandidate,
    qualityWarnings,
    parseKmlPlacemarks,
    autoMatchKmlPins,
    solveCalibration,
    nearestLines,
    nearestJunctions,
    makeDemoGeo
  };
});
