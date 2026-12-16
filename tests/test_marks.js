'use strict';
// MaapLekh पड़ाव 3 tests (marking, DXF, PDF wrapper)
const assert = require('assert');
const MB = require('../src/mb.js');
const Marks = require('../src/marks.js');
const DxfOut = require('../src/dxf_out.js');
const PdfOut = require('../src/pdf_out.js');
const Dxf = require('../vendor/waterlite/src/io/dxf_parser.js');
const Geom = require('../src/geom.js');

module.exports = function (test, near, ctx) {
  const E = (o) => Object.assign({ mb: '1', page: '1', item: '', date: '', line: '', fromJn: '', toJn: '', chFrom: null, chTo: null, length: null, dia: null, roadType: '', width: null, bill: 'RA-1' }, o);
  async function setup() {
    const base = await ctx.base();
    const res = MB.evaluate(base, [
      E({ page: '1', type: 'PIPE', line: 'P-1', chFrom: 0, chTo: 60, length: 60 }),
      E({ page: '2', type: 'PIPE', line: 'P-1', chFrom: 50, chTo: 80, length: 30, bill: 'RA-2' }), // 50..60 twice
      E({ page: '3', type: 'ROAD', line: 'P-1', chFrom: 40, chTo: 90, length: 50, roadType: 'CC', width: 1.2, bill: 'RA-2' }), // 80..90 without pipe
      E({ page: '4', type: 'PIPE', line: 'P-2', length: 113.14 })
    ]);
    return { base, res };
  }

  test('marks: pipe on the line, road offset beside it, warnings for double measure and road without pipe', async () => {
    const { base, res } = await setup();
    const m = Marks.build(base, res, { roadOffset: 2, textH: 1 });
    const P = m.layers.get('MB_PIPE_LAID'), R = m.layers.get('MB_ROAD_REST'), W = m.layers.get('MB_WARNING');
    assert.strictEqual(P.polys.length, 3);
    assert.deepStrictEqual(P.polys[0].map((p) => [p.x, p.y]), [[0, 0], [60, 0]]); // P-1 runs J-1 (0,0) -> J-2 (100,0)
    assert.deepStrictEqual(R.polys[0].map((p) => [p.x, p.y]), [[40, -2], [90, -2]]); // right of travel
    near(m.summary.dbl, 10); near(m.summary.roadNoPipe, 10);
    assert.strictEqual(W.polys.length, 2);
    near(m.summary.laidPaid, 60 + 30 + 113.14, 1e-6);
    near(m.summary.laidUnion, 80 + 113.14, 0.01);
    const lab = m.layers.get('MB_LABELS').texts.map((t) => t.text);
    assert.ok(lab.includes('MB 1/1 60.0m') && lab.some((t) => t.startsWith('MB 1/3 CC 50.0m x 1.2m')), JSON.stringify(lab));
  });

  test('marks: only chosen bills; bent line pieces follow the bend; labels upright', async () => {
    const { base, res } = await setup();
    const m = Marks.build(base, res, { bills: ['RA-2'] });
    assert.strictEqual(m.layers.get('MB_PIPE_LAID').polys.length, 1);
    assert.strictEqual(m.summary.entries, 2);
    const all = Marks.build(base, res, {});
    const p2 = all.layers.get('MB_PIPE_LAID').polys[2];
    assert.deepStrictEqual(p2.map((p) => [p.x, p.y]), [[100, 0], [140, 40], [100, 80]]);
    for (const t of all.layers.get('MB_LABELS').texts) assert.ok(t.rot <= 90 && t.rot >= -90, String(t.rot));
  });

  test('dxf: R12 file reads back with its layers; coordinates back in drawing units', async () => {
    const { base, res } = await setup();
    const m = Marks.build(base, res, {});
    const txt = DxfOut.write(m, { unitScale: 0.5, title: 'Test', lines: ['Laid 203.1 m', 'सड़क 50 m'] });
    assert.ok(txt.includes('AC1009') && txt.includes('\\U+0938')); // Hindi as \U+ escapes
    const p = Dxf.parseDXF(txt);
    const names = p.layers.map((l) => l.name).sort();
    for (const n of ['DESIGN', 'MB_PIPE_LAID', 'MB_ROAD_REST', 'MB_WARNING', 'MB_LABELS', 'MB_LEGEND']) assert.ok(names.includes(n), n + ' in ' + names);
    const laid = p.raw.lines.filter((l) => l.layer === 'MB_PIPE_LAID');
    assert.strictEqual(laid.length, 3 + 1); // three pieces + the legend sample
    assert.deepStrictEqual(laid[0].pts.map((q) => [q.x, q.y]), [[0, 0], [120, 0]]); // 60 m at unitScale 0.5
  });

  test('pdf: one-page JPEG PDF is well formed', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = PdfOut.jpegPdf(jpeg, 10, 5, 1190.55, 841.89, 'Test');
    const s = Buffer.from(pdf).toString('latin1');
    assert.ok(s.startsWith('%PDF-1.4') && s.trimEnd().endsWith('%%EOF'));
    const xref = Number(/startxref\n(\d+)/.exec(s)[1]);
    assert.strictEqual(s.slice(xref, xref + 4), 'xref');
    const off4 = Number(s.slice(xref).split('\n')[6].slice(0, 10));
    assert.strictEqual(s.slice(off4, off4 + 7), '4 0 obj');
    assert.ok(s.includes('/Width 10 /Height 5') && s.includes('/MediaBox [0 0 1190.55 841.89]'));
  });
};
