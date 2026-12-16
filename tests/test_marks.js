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
    const P = m.layers.get('MB_PIPE_LAID'), R = m.layers.get('MB_ROAD_CC'), W = m.layers.get('MB_WARNING');
    assert.strictEqual(P.polys.length, 3);
    assert.deepStrictEqual(P.polys[0].map((p) => [p.x, p.y]), [[0, 0], [60, 0]]); // P-1 runs J-1 (0,0) -> J-2 (100,0)
    // band right of travel, from 2 m to 2 + max(width 1.2, min band 1.5) m; CC hatch across it every 1.5 m
    assert.deepStrictEqual(R.polys[0].map((p) => [p.x, p.y]), [[40, -2], [90, -2], [90, -3.5], [40, -3.5], [40, -2]]);
    assert.strictEqual(R.fills.length, 1);
    assert.strictEqual(R.polys.length - 1, 33);
    assert.deepStrictEqual(R.polys[1].map((p) => [p.x, p.y]), [[40.75, -2], [40.75, -3.5]]);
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
    for (const n of ['DESIGN', 'MB_PIPE_LAID', 'MB_ROAD_CC', 'MB_WARNING', 'MB_LABELS', 'MB_LEGEND']) assert.ok(names.includes(n), n + ' in ' + names);
    const laid = p.raw.lines.filter((l) => l.layer === 'MB_PIPE_LAID');
    assert.strictEqual(laid.length, 3 + 1); // three pieces + the legend sample
    assert.deepStrictEqual(laid[0].pts.map((q) => [q.x, q.y]), [[0, 0], [120, 0]]); // 60 m at unitScale 0.5
  });

  test('road kinds: each its own layer, colour and hatch; spellings grouped; one plain layer when asked', async () => {
    const base = await ctx.base();
    const res = MB.evaluate(base, [
      E({ page: '1', type: 'PIPE', line: 'P-1', length: 100 }),
      E({ page: '2', type: 'ROAD', line: 'P-1', chFrom: 0, chTo: 30, length: 30, roadType: 'C.C.', width: 3 }),
      E({ page: '3', type: 'ROAD', line: 'P-1', chFrom: 30, chTo: 60, length: 30, roadType: 'cc road', width: 3 }),
      E({ page: '4', type: 'ROAD', line: 'P-1', chFrom: 60, chTo: 90, length: 30, roadType: 'डामर', width: 2 }),
      E({ page: '5', type: 'ROAD', line: 'P-1', chFrom: 90, chTo: 100, length: 10, roadType: 'Interlocking', width: 2 })
    ]);
    assert.deepStrictEqual(Object.keys(res.bills[0].roadByType).sort(), ['BT (डामर)', 'CC', 'Interlocking']);
    assert.deepStrictEqual(res.bills[0].roadByType.CC, { len: 60, area: 180 });
    const m = Marks.build(base, res, {});
    assert.deepStrictEqual([...m.roadKinds.keys()].sort(), ['BT', 'CC', 'IL']);
    const bt = m.layers.get('MB_ROAD_BT'), il = m.layers.get('MB_ROAD_IL');
    assert.strictEqual(bt.aci, 32);
    // BT: diagonals from the inner edge to the outer one, 2 m apart over 30 m -> 15
    assert.strictEqual(bt.polys.length - 1, 15);
    assert.deepStrictEqual(bt.polys[1].map((p) => [p.x, p.y]), [[60, -2], [62, -4]]);
    // IL: both diagonals over 10 m -> 2 x 5
    assert.strictEqual(il.polys.length - 1, 10);
    const plain = Marks.build(base, res, { roadByType: false });
    assert.ok(plain.layers.has('MB_ROAD_REST') && !plain.layers.has('MB_ROAD_CC'));
    assert.strictEqual(plain.layers.get('MB_ROAD_REST').polys.length, 4); // outlines only, no hatch
    const txt = DxfOut.write(m, {});
    const back = Dxf.parseDXF(txt);
    const aci = (n) => (back.layers.find((l) => l.name === n) || {}).layerColor;
    assert.deepStrictEqual([aci('MB_ROAD_CC'), aci('MB_ROAD_BT'), aci('MB_ROAD_IL')], [30, 32, 1]);
  });

  test('RA bill abstract: previous / this bill / up to date per item, natural bill order, design balance', async () => {
    const base = await ctx.base();
    const res = MB.evaluate(base, [
      E({ page: '1', type: 'PIPE', line: 'P-1', length: 40, bill: 'RA-2' }),
      E({ page: '2', type: 'PIPE', line: 'P-1', length: 30, bill: 'RA-10' }),
      E({ page: '3', type: 'PIPE', line: 'P-1', length: 30, bill: 'RA-1' }),
      E({ page: '4', type: 'PIPE', line: 'P-5', length: 60, bill: 'RA-2' }),
      E({ page: '5', type: 'ROAD', line: 'P-1', chFrom: 0, chTo: 20, length: 20, roadType: 'CC', width: 1.5, bill: 'RA-1' }),
      E({ page: '6', type: 'ROAD', line: 'P-1', chFrom: 20, chTo: 50, length: 30, roadType: 'C.C.', width: 2, bill: 'RA-2' }),
      E({ page: '7', type: 'PIPE', line: 'P-99', length: 5, bill: 'RA-2' }) // error: never counted
    ]);
    assert.deepStrictEqual(MB.billOrder(['RA-10', 'RA-2', 'RA-1', MB.NOBILL]), ['RA-1', 'RA-2', 'RA-10', MB.NOBILL]);
    const ab = MB.billAbstract(res, 'RA-2');
    assert.deepStrictEqual(ab.prevBills, ['RA-1']);
    const row = (k) => ab.rows.find((r) => r.key === k);
    const p150 = row('PIPE|150'), p110 = row('PIPE|110'), cc = row('ROAD|CC');
    assert.deepStrictEqual([p150.prev, p150.now, p150.upto], [30, 40, 70]);
    assert.strictEqual(p150.design, 200); // 150 mm lines: P-1 100 + P-3 50 + P-6 50
    near(p150.balance, 130);
    assert.deepStrictEqual([p110.prev, p110.now], [0, 60]);
    assert.deepStrictEqual([cc.prev, cc.now, cc.upto, cc.prevLen, cc.nowLen], [30, 60, 90, 20, 30]);
    assert.strictEqual(ab.entries.length, 3);
    assert.ok(!ab.entries.some((e) => e.line === 'P-99'));
    assert.strictEqual(MB.billAbstract(res, 'RA-1').prevBills.length, 0);
    assert.strictEqual(MB.billAbstract(res, 'RA-7'), null);
  });

  test('bill drawing: this bill bright with labels, earlier bills on their own light layers', async () => {
    const base = await ctx.base();
    const res = MB.evaluate(base, [
      E({ page: '1', type: 'PIPE', line: 'P-1', length: 40, bill: 'RA-1' }),
      E({ page: '2', type: 'PIPE', line: 'P-1', length: 60, bill: 'RA-2' }),
      E({ page: '3', type: 'ROAD', line: 'P-1', chFrom: 0, chTo: 40, length: 40, roadType: 'BT', width: 2, bill: 'RA-1' }),
      E({ page: '4', type: 'PIPE', line: 'P-2', length: 20, bill: 'RA-3' })
    ]);
    const m = Marks.build(base, res, { bills: ['RA-1', 'RA-2'], current: 'RA-2' });
    assert.deepStrictEqual(m.layers.get('MB_PIPE_LAID').polys.map((p) => [p[0].x, p[p.length - 1].x]), [[40, 100]]);
    assert.deepStrictEqual(m.layers.get('MB_PIPE_PREV').polys.map((p) => [p[0].x, p[p.length - 1].x]), [[0, 40]]);
    assert.ok(m.layers.has('MB_ROAD_PREV') && !m.layers.has('MB_ROAD_BT'));
    assert.deepStrictEqual(m.layers.get('MB_LABELS').texts.map((t) => t.text), ['MB 1/2 60.0m']);
    const txt = DxfOut.write(m, {});
    const names = Dxf.parseDXF(txt).layers.map((l) => l.name);
    assert.ok(names.includes('MB_PIPE_PREV') && names.includes('MB_ROAD_PREV'));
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
