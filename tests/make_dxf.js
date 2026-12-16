'use strict';
// Builds a small ASCII DXF (R12-style entities) for tests: polylines on a pipe layer, texts on label layers.

function makeDxf({ polylines = [], texts = [], insunits = 6 }) {
  const out = [];
  const g = (code, val) => { out.push(String(code)); out.push(String(val)); };
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$INSUNITS'); g(70, insunits); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const pl of polylines) {
    g(0, 'LWPOLYLINE'); g(8, pl.layer || 'WATER PIPE'); g(62, pl.color || 5);
    g(90, pl.pts.length); g(70, 0);
    for (const [x, y] of pl.pts) { g(10, x); g(20, y); }
  }
  for (const t of texts) {
    g(0, 'TEXT'); g(8, t.layer || 'LABELS'); g(62, t.color || 7);
    g(10, t.x); g(20, t.y); g(30, 0); g(40, t.h || 1.5); g(1, t.text);
    if (t.rot) g(50, t.rot);
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\r\n');
}

// The sample network used across tests and samples/:
//  J-1 --P-1-- J-2 --P-3-- J-7 --P-6-- J-4 --P-4 (two pieces, one label)-- J-5
//  J-2 --P-2 (bent)-- J-3 ;  J-6 --P-5-- J-7 (a T on the straight run 100..200)
function sampleNetwork({ withPipeLabels = true, withJnLabels = true } = {}) {
  const polylines = [
    { pts: [[0, 0], [100, 0]] },                       // P-1  100 m
    { pts: [[100, 0], [140, 40], [100, 80]] },         // P-2  113.137 m
    { pts: [[100, 0], [200, 0]] },                     // P-3 + P-6, one stroke split by the T at 150,0
    { pts: [[200, 0], [250, 0]] },                     // P-4 piece 1
    { pts: [[250, 0], [300, 0]] },                     // P-4 piece 2
    { pts: [[150, -60], [150, 0]] }                    // P-5  60 m
  ];
  const texts = [];
  if (withJnLabels) {
    const jn = [['J-1', 0, 0], ['J-2', 100, 0], ['J-3', 100, 80], ['J-4', 200, 0], ['J-5', 300, 0], ['J-6', 150, -60], ['J-7', 150, 0]];
    for (const [t, x, y] of jn) texts.push({ text: t, x: x + 1.5, y: y + 1.5, layer: 'NODE LABEL' });
  }
  if (withPipeLabels) {
    const pl = [['P-1', 50, 1.2], ['P-2', 141.5, 40], ['P-3', 125, 1.2], ['P-6', 175, 1.2], ['P-4', 250, 1.2], ['P-5', 151.2, -30]];
    for (const [t, x, y] of pl) texts.push({ text: t, x, y, layer: 'PIPE LABEL' });
  }
  return makeDxf({ polylines, texts });
}

module.exports = { makeDxf, sampleNetwork };
