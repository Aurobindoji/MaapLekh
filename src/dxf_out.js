/**
 * MaapLekh — DXF (R12, ASCII) of the marking. Coordinates go back to the original drawing's units (÷ unitScale),
 * so the file lies exactly on the designer's drawing (insert / xref at 0,0). Legend and summary to the right.
 */
(function (root, factory) {
  const Marks = (root.ML && root.ML.Marks) || (typeof require === 'function' ? require('./marks.js') : null);
  const api = factory(Marks);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.DxfOut = api;
})(typeof self !== 'undefined' ? self : this, function (Marks) {
  'use strict';

  // Non-ASCII as \U+XXXX (AutoCAD reads these in TEXT); control characters dropped
  function dxfText(s) {
    let out = '';
    for (const ch of String(s ?? '')) {
      const c = ch.codePointAt(0);
      if (c < 32) continue;
      out += c < 128 ? ch : '\\U+' + c.toString(16).toUpperCase().padStart(4, '0');
    }
    return out;
  }
  const num = (v) => (Math.abs(v) < 1e-9 ? '0' : String(+v.toFixed(4)));

  /**
   * @param marks  ML.Marks.build result
   * @param info   { unitScale, title, subtitle, lines: [text] (summary) }
   */
  function write(marks, info = {}) {
    const k = 1 / (Number(info.unitScale) || 1);
    const out = [];
    const g = (code, v) => { out.push(String(code)); out.push(String(v)); };
    const L = [...marks.layers.values()];
    const { x0, y0, x1, y1 } = marks.bounds;
    const W = Number.isFinite(x1 - x0) ? x1 - x0 : 100, H = Number.isFinite(y1 - y0) ? y1 - y0 : 100;
    const th = marks.opts.textH;
    // legend block, right of the drawing (base coordinates, scaled on write)
    const legend = [];
    const lx = (Number.isFinite(x1) ? x1 : 0) + Math.max(W, H) * 0.04, lyTop = Number.isFinite(y1) ? y1 : 0;
    const big = Math.max(th * 2, Math.max(W, H) / 120);
    let ly = lyTop;
    legend.push({ text: { x: lx, y: ly, h: big * 1.4, rot: 0, text: info.title || 'MaapLekh - MB marking', left: true }, layer: 'MB_LEGEND' });
    ly -= big * 2.2;
    if (info.subtitle) { legend.push({ text: { x: lx, y: ly, h: big, rot: 0, text: info.subtitle, left: true }, layer: 'MB_LEGEND' }); ly -= big * 1.8; }
    const items = [['MB_PIPE_LAID', Marks.LAYERS.MB_PIPE_LAID]];
    if (marks.roadKinds && marks.roadKinds.size) for (const [k, def] of marks.roadKinds) items.push([`MB_ROAD_${k}`, def]);
    else if (marks.layers.has('MB_ROAD_REST')) items.push(['MB_ROAD_REST', Marks.LAYERS.MB_ROAD_REST]);
    for (const pv of ['MB_PIPE_PREV', 'MB_ROAD_PREV']) if (marks.layers.has(pv)) items.push([pv, Marks.LAYERS[pv]]);
    items.push(['MB_WARNING', Marks.LAYERS.MB_WARNING], ['DESIGN', Marks.LAYERS.DESIGN]);
    for (const [name, def] of items) {
      if (/^MB_ROAD_/.test(name) && def.pattern) {
        const sample = [{ x: lx, y: ly + big * 0.35 }, { x: lx + big * 4, y: ly + big * 0.35 }];
        const band = Marks.roadBand(sample, -big * 0.35, big * 0.35, def.pattern);
        legend.push({ poly: band.outline, layer: name });
        for (const h of band.hatch) legend.push({ poly: h, layer: name });
      } else legend.push({ poly: [{ x: lx, y: ly + big * 0.35 }, { x: lx + big * 4, y: ly + big * 0.35 }], layer: name });
      legend.push({ text: { x: lx + big * 5, y: ly, h: big, rot: 0, text: def.en, left: true }, layer: 'MB_LEGEND' });
      ly -= big * 1.7;
    }
    ly -= big * 0.6;
    for (const t of info.lines || []) { legend.push({ text: { x: lx, y: ly, h: big * 0.9, rot: 0, text: t, left: true }, layer: 'MB_LEGEND' }); ly -= big * 1.5; }

    // HEADER
    g(0, 'SECTION'); g(2, 'HEADER');
    g(9, '$ACADVER'); g(1, 'AC1009');
    g(9, '$INSUNITS'); g(70, 6);
    g(9, '$EXTMIN'); g(10, num(x0 * k)); g(20, num(y0 * k)); g(30, 0);
    g(9, '$EXTMAX'); g(10, num((lx + big * 30) * k)); g(20, num(y1 * k)); g(30, 0);
    g(0, 'ENDSEC');
    // TABLES
    g(0, 'SECTION'); g(2, 'TABLES');
    g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
    g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
    g(0, 'ENDTAB');
    const names = new Set(L.map((x) => x.name).concat(['MB_LEGEND']));
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, names.size);
    for (const n of names) {
      const def = marks.layers.get(n) || Marks.LAYERS[n] || (marks.roadKinds && marks.roadKinds.get(n.replace(/^MB_ROAD_/, ''))) || { aci: 7 };
      g(0, 'LAYER'); g(2, n); g(70, 0); g(62, def.aci || 7); g(6, 'CONTINUOUS');
    }
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1);
    g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, '');
    g(0, 'ENDTAB');
    g(0, 'ENDSEC');
    // ENTITIES
    g(0, 'SECTION'); g(2, 'ENTITIES');
    const poly = (layer, pts) => {
      if (!pts || pts.length < 2) return;
      g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 0);
      for (const p of pts) { g(0, 'VERTEX'); g(8, layer); g(10, num(p.x * k)); g(20, num(p.y * k)); g(30, 0); }
      g(0, 'SEQEND'); g(8, layer);
    };
    const text = (layer, t) => {
      g(0, 'TEXT'); g(8, layer); g(10, num(t.x * k)); g(20, num(t.y * k)); g(30, 0); g(40, num(t.h * k)); g(1, dxfText(t.text));
      if (t.rot) g(50, num(t.rot));
      if (!t.left) { g(72, 1); g(73, 2); g(11, num(t.x * k)); g(21, num(t.y * k)); g(31, 0); }
    };
    for (const ly2 of L) {
      for (const p of ly2.polys) poly(ly2.name, p);
      for (const t of ly2.texts) text(ly2.name, t);
    }
    for (const it of legend) { if (it.poly) poly(it.layer, it.poly); else text(it.layer, it.text); }
    g(0, 'ENDSEC'); g(0, 'EOF');
    return out.join('\r\n') + '\r\n';
  }

  return { write, dxfText };
});
