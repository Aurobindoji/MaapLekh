/**
 * MaapLekh — a small made-up network to learn the app with (no real place): drawing (DXF text), pipe table and a
 * few MB entries. The guide's "नमूने से आज़माएँ" loads them through the same paths as real files.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Sample = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function dxf() {
    const out = [];
    const g = (c, v) => { out.push(String(c)); out.push(String(v)); };
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$INSUNITS'); g(70, 6); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    const pl = (layer, pts) => { g(0, 'LWPOLYLINE'); g(8, layer); g(90, pts.length); g(70, 0); for (const [x, y] of pts) { g(10, x); g(20, y); } };
    const tx = (layer, t, x, y, h = 2) => { g(0, 'TEXT'); g(8, layer); g(10, x); g(20, y); g(30, 0); g(40, h); g(1, t); };
    // roads and a few houses for the background
    pl('ROAD', [[-20, 9], [330, 9]]); pl('ROAD', [[-20, -9], [330, -9]]); pl('ROAD', [[141, -90], [141, -9]]); pl('ROAD', [[159, -90], [159, -9]]);
    for (const [x, y] of [[20, 20], [60, 20], [220, 20], [260, -40], [40, -40]]) pl('HOUSE', [[x, y], [x + 25, y], [x + 25, y + 15], [x, y + 15], [x, y]]);
    // pipes
    pl('PIPE150', [[0, 0], [100, 0]]); pl('PIPE150', [[100, 0], [150, 0]]); pl('PIPE150', [[150, 0], [200, 0]]);
    pl('PIPE110', [[200, 0], [250, 0]]); pl('PIPE110', [[250, 0], [300, 0]]);
    pl('PIPE100', [[100, 0], [130, 35], [100, 80]]); pl('PIPE110', [[150, -80], [150, 0]]);
    const jn = [['J-1', 0, 0], ['J-2', 100, 0], ['J-3', 100, 80], ['J-4', 200, 0], ['J-5', 300, 0], ['J-6', 150, -80], ['J-7', 150, 0]];
    for (const [t, x, y] of jn) tx('NODE', t, x + 2, y + 2);
    const pp = [['P-1', 50, 1.5, 'L-100m', 'D-150mm'], ['P-2', 131, 40, 'L-106m', 'D-100mm'], ['P-3', 125, 1.5, 'L-50m', 'D-150mm'], ['P-6', 175, 1.5, 'L-50m', 'D-150mm'], ['P-4', 250, 1.5, 'L-100m', 'D-110mm'], ['P-5', 151.5, -40, 'L-80m', 'D-110mm']];
    for (const [t, x, y, l, d] of pp) { tx('PIPE TEXT', t, x, y); tx('PIPE TEXT', l, x, y - 2.6); tx('PIPE TEXT', d, x, y - 5.2); }
    g(0, 'ENDSEC'); g(0, 'EOF');
    return out.join('\r\n');
  }
  const pipeTable = 'Label\tStart Node\tStop Node\tLength (m)\tDiameter (mm)\tMaterial\nP-1\tJ-1\tJ-2\t100\t150\tDI\nP-2\tJ-2\tJ-3\t106\t100\tHDPE\nP-3\tJ-2\tJ-7\t50\t150\tDI\nP-6\tJ-7\tJ-4\t50\t150\tDI\nP-4\tJ-4\tJ-5\t100\t110\tHDPE\nP-5\tJ-6\tJ-7\t80\t110\tHDPE';
  function mbRows(headers) {
    const R = (o) => headers.map((h, i) => o[i] ?? '').join('\t');
    return [headers.join('\t'),
      R({ 0: 1, 1: 1, 2: 1, 3: '02-11-2026', 4: 'PIPE', 5: 'P-1', 10: 60, 11: 150, 14: 'RA-1', 15: 'JE' }),
      R({ 0: 1, 1: 1, 2: 2, 3: '03-11-2026', 4: 'PIPE', 5: 'P-1', 10: 40, 11: 150, 14: 'RA-1', 15: 'JE' }),
      R({ 0: 1, 1: 2, 2: 1, 3: '05-11-2026', 4: 'PIPE', 6: 'J-2', 7: 'J-4', 10: 100, 14: 'RA-1', 15: 'JE' }),
      R({ 0: 1, 1: 3, 2: 1, 3: '10-11-2026', 4: 'ROAD', 5: 'P-1', 8: 10, 9: 70, 10: 60, 12: 'CC', 13: 1.2, 14: 'RA-1', 15: 'JE' }),
      R({ 0: 2, 1: 1, 2: 1, 3: '01-12-2026', 4: 'PIPE', 5: 'P-4', 10: 70, 11: 110, 14: 'RA-2', 15: 'JE' }),
      R({ 0: 2, 1: 1, 2: 2, 3: '03-12-2026', 4: 'PIPE', 5: 'P-5', 6: 'J-7', 10: 50, 11: 110, 14: 'RA-2', 15: 'JE' }),
      R({ 0: 2, 1: 2, 2: 1, 3: '06-12-2026', 4: 'ROAD', 5: 'P-3', 8: 0, 9: 50, 10: 50, 12: 'डामर', 13: 1.5, 14: 'RA-2', 15: 'JE' }),
      R({ 0: 2, 1: 2, 2: 2, 3: '07-12-2026', 4: 'ROAD', 5: 'P-2', 8: 0, 9: 30, 10: 30, 12: 'खड़ंजा', 13: 2, 14: 'RA-2', 15: 'JE', 17: 'जाँच: यहाँ pipe मापी नहीं गई' })
    ].join('\n');
  }
  return { dxf, pipeTable, mbRows };
});
