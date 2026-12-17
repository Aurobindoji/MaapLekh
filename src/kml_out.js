/**
 * MaapLekh — Google Earth KML 2.2 exporter.
 * Exports georeferenced Design Pipe Lines, Laid Pipe (MB), Road Restoration (MB, offset),
 * House Connections (HSC), Valves, Site Notes, Junctions, and GCP pins.
 */
(function (root, factory) {
  const Geom = (root.ML && root.ML.Geom) || (typeof require === 'function' ? require('./geom.js') : null);
  const Geo = (root.ML && root.ML.Geo) || (typeof require === 'function' ? require('./geo.js') : null);
  const MB = (root.ML && root.ML.MB) || (typeof require === 'function' ? require('./mb.js') : null);
  const Marks = (root.ML && root.ML.Marks) || (typeof require === 'function' ? require('./marks.js') : null);
  const api = factory(Geom, Geo, MB, Marks);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.KmlOut = api;
})(typeof self !== 'undefined' ? self : this, function (Geom, Geo, MB, Marks) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

  function hexToKmlColor(hex, alpha = 255) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
    const a = Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0');
    if (!m) return a + 'ff0000';
    return (a + m[3] + m[2] + m[1]).toLowerCase();
  }

  function coordsStr(pts, fit) {
    return pts.map((p) => {
      const ll = fit.localToLatLon(p.x, p.y);
      return `${ll.lon.toFixed(6)},${ll.lat.toFixed(6)},0`;
    }).join(' ');
  }

  function lineStyle(id, hex, width, alpha = 255) {
    return `  <Style id="${id}"><LineStyle><color>${hexToKmlColor(hex, alpha)}</color><width>${width}</width></LineStyle></Style>`;
  }

  function pointStyle(id, hex, scale = 0.8) {
    const col = hexToKmlColor(hex, 255);
    return `  <Style id="${id}"><IconStyle><color>${col}</color><scale>${scale}</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.75</scale></LabelStyle></Style>`;
  }

  function linePlacemark(name, desc, styleId, pts, fit) {
    return `    <Placemark><name>${esc(name)}</name><description>${esc(desc)}</description><styleUrl>#${styleId}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${coordsStr(pts, fit)}</coordinates></LineString></Placemark>`;
  }

  function pointPlacemark(name, desc, styleId, pt, fit) {
    const ll = fit.localToLatLon(pt.x, pt.y);
    return `    <Placemark><name>${esc(name)}</name><description>${esc(desc)}</description><styleUrl>#${styleId}</styleUrl><Point><coordinates>${ll.lon.toFixed(6)},${ll.lat.toFixed(6)},0</coordinates></Point></Placemark>`;
  }

  function folder(name, items) {
    if (!items.length) return '';
    return `  <Folder>\n    <name>${esc(name)}</name>\n${items.join('\n')}\n  </Folder>`;
  }

  function write({ base, mbRes, geo, fieldRecords, name, opts = {} }) {
    const fit = Geo.solveCalibration(geo);
    if (!fit.ok) throw new Error(fit.error || 'GPS कैलिब्रेशन सेट नहीं');

    const roadOffset = opts.roadOffset ?? 1.8;
    const roadStyles = (Marks && Marks.ROAD_STYLE) || {
      CC: { hex: '#f97316' }, BT: { hex: '#9a3412' }, IL: { hex: '#dc2626' },
      WBM: { hex: '#ca8a04' }, BRICK: { hex: '#c2410c' }, OTHER: { hex: '#fb923c' }
    };

    const styles = [
      lineStyle('designPipe', '#2563eb', 2.2, 210),
      lineStyle('laidPipe', '#16a34a', 4.5, 255),
      lineStyle('roadCC', roadStyles.CC.hex, 3.5, 240),
      lineStyle('roadBT', roadStyles.BT.hex, 3.5, 240),
      lineStyle('roadIL', roadStyles.IL.hex, 3.5, 240),
      lineStyle('roadWBM', roadStyles.WBM.hex, 3.5, 240),
      lineStyle('roadBRICK', roadStyles.BRICK.hex, 3.5, 240),
      lineStyle('roadOTHER', roadStyles.OTHER.hex, 3.5, 240),
      pointStyle('jnPin', '#334155', 0.65),
      pointStyle('hscPin', '#0284c7', 0.85),
      pointStyle('valvePin', '#7c3aed', 0.9),
      pointStyle('notePin', '#d97706', 0.8),
      pointStyle('gcpPin', '#d946ef', 1.0)
    ];

    const lineMap = new Map();
    const designItems = [];
    for (const l of (base && base.lines) || []) {
      if (!l || !Array.isArray(l.pts) || l.pts.length < 2) continue;
      lineMap.set(l.no, l);
      const len = l.designLen > 0 ? l.designLen : l.geomLen;
      const desc = `From: ${l.from || '-'} -> To: ${l.to || '-'}\nDia: ${l.dia ?? '-'} mm\nMaterial: ${l.material || '-'}\nLength: ${len ? len.toFixed(2) + ' m' : '-'}`;
      designItems.push(linePlacemark(l.no, desc, 'designPipe', l.pts, fit));
    }

    const laidItems = [];
    const roadItems = [];
    if (mbRes && Array.isArray(mbRes.entries)) {
      for (const e of mbRes.entries) {
        if (e.status === 'error' || !Array.isArray(e.pieces)) continue;
        const ref = [e.mb, e.page, e.item].filter(Boolean).join('/');
        for (const pc of e.pieces) {
          const l = lineMap.get(pc.line);
          if (!l || !l.pts || l.pts.length < 2) continue;
          const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
          const k = mLen > 0 ? l.geomLen / mLen : 1;
          const sub = Geom.substring(l.pts, pc.a * k, pc.b * k);
          if (sub.length < 2) continue;
          if (pc.type === 'PIPE') {
            const desc = `MB: ${ref || '-'}\nDate: ${e.date || '-'}\nLength: ${(pc.paid || (pc.b - pc.a)).toFixed(2)} m\nDia: ${e.dia || l.dia || '-'} mm\nBill: ${e.bill || '-'}`;
            laidItems.push(linePlacemark(`${pc.line} (${(pc.paid || (pc.b - pc.a)).toFixed(1)}m)`, desc, 'laidPipe', sub, fit));
          } else {
            const offPts = Marks && Marks.offset ? Marks.offset(sub, -roadOffset) : sub;
            const kind = MB && MB.roadKind ? MB.roadKind(e.roadType) : { key: 'OTHER', en: e.roadType || 'Road' };
            const stId = 'road' + (roadStyles[kind.key] ? kind.key : 'OTHER');
            const area = e.width > 0 ? ((pc.paid || (pc.b - pc.a)) * e.width).toFixed(2) : '-';
            const desc = `Road: ${kind.en || kind.title || e.roadType || '-'}\nLength: ${(pc.paid || (pc.b - pc.a)).toFixed(2)} m\nWidth: ${e.width || '-'} m\nArea: ${area} sq m\nBill: ${e.bill || '-'}`;
            roadItems.push(linePlacemark(`${pc.line} Road (${kind.key})`, desc, stId, offPts, fit));
          }
        }
      }
    }

    const ptOfRec = (r) => {
      if (Number.isFinite(r.x) && Number.isFinite(r.y)) return { x: r.x, y: r.y };
      const l = lineMap.get(r.line);
      if (!l) return null;
      const mLen = l.designLen > 0 ? l.designLen : l.geomLen;
      const ch = Number.isFinite(r.chainage) ? r.chainage : (Number.isFinite(r.chFrom) ? r.chFrom : mLen / 2);
      const k = mLen > 0 ? l.geomLen / mLen : 1;
      return Geom.pointAt(l.pts, Math.max(0, Math.min(l.geomLen, ch * k)));
    };

    const hscItems = [];
    const valveNoteItems = [];
    let valves = 0, notes = 0;
    for (const r of fieldRecords || []) {
      if (!r || (r.type !== 'HSC' && r.type !== 'VALVE' && r.type !== 'NOTE')) continue;
      const pt = ptOfRec(r);
      if (!pt) continue;
      if (r.type === 'HSC') {
        const desc = `Line: ${r.line || '-'}\nConsumer: ${r.consumer || r.houseNo || '-'}\nCount: ${r.count ?? 1}\nDate: ${r.date || '-'}\nRemarks: ${r.remarks || '-'}`;
        hscItems.push(pointPlacemark(r.consumer || `HSC ×${r.count ?? 1}`, desc, 'hscPin', pt, fit));
      } else if (r.type === 'VALVE') {
        valves++;
        const desc = `Line: ${r.line || '-'}\nType: ${r.valveType || 'Valve'}\nDia: ${r.dia ?? '-'} mm\nDate: ${r.date || '-'}\nRemarks: ${r.remarks || '-'}`;
        valveNoteItems.push(pointPlacemark(r.valveType || 'Valve', desc, 'valvePin', pt, fit));
      } else {
        notes++;
        const desc = `Line: ${r.line || '-'}\nDate: ${r.date || '-'}\nRemarks: ${r.remarks || '-'}`;
        valveNoteItems.push(pointPlacemark(`Note (${r.line || '-'})`, desc, 'notePin', pt, fit));
      }
    }

    const jnItems = [];
    for (const j of (base && base.junctions) || []) {
      if (!j || !j.found || !Number.isFinite(j.x) || !Number.isFinite(j.y)) continue;
      const desc = `GL: ${j.gl ?? '-'}\nCAD: (${j.x.toFixed(2)}, ${j.y.toFixed(2)})`;
      jnItems.push(pointPlacemark(j.no, desc, 'jnPin', j, fit));
    }

    const gcpItems = [];
    if (geo && geo.mode === 'gcp' && Array.isArray(geo.gcps)) {
      geo.gcps.forEach((g, idx) => {
        if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return;
        const err = fit.residuals && fit.residuals[idx] ? `${fit.residuals[idx].errM.toFixed(2)} m` : '-';
        const desc = `CAD: (${g.x.toFixed(2)}, ${g.y.toFixed(2)})\nGPS: ${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}\nError: ${err}`;
        gcpItems.push(pointPlacemark(`GCP-${idx + 1}: ${g.label || ''}`, desc, 'gcpPin', g, fit));
      });
    }

    const folders = [
      folder('Design Pipe Lines', designItems),
      folder('Pipe Laid (MB)', laidItems),
      folder('Road Restoration (MB)', roadItems),
      folder('House Connections (HSC)', hscItems),
      folder('Valves & Site Notes', valveNoteItems),
      folder('Junctions', jnItems),
      folder('GPS Control Points (GCP)', gcpItems)
    ].filter(Boolean);

    const kml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<kml xmlns="http://www.opengis.net/kml/2.2">',
      '<Document>',
      `  <name>${esc(name || 'MaapLekh Network')}</name>`,
      ...styles,
      ...folders,
      '</Document>',
      '</kml>'
    ].join('\n');

    return {
      kml,
      stats: {
        lines: designItems.length,
        laid: laidItems.length,
        road: roadItems.length,
        hsc: hscItems.length,
        valves,
        notes,
        junctions: jnItems.length,
        gcps: gcpItems.length
      }
    };
  }

  return { hexToKmlColor, write };
});
