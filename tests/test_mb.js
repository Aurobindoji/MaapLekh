'use strict';
// MaapLekh पड़ाव 2 tests (MB entries) — run by tests/run.js
const assert = require('assert');
const MB = require('../src/mb.js');
const Tables = require('../src/tables.js');

module.exports = function (test, near, ctx) {
  const hdr = MB.TEMPLATE_HEADERS.join('\t');
  const row = (o) => MB.TEMPLATE_HEADERS.map((h, i) => o[i] ?? '').join('\t');
  // columns: 0 MB 1 page 2 item 3 date 4 type 5 line 6 from 7 to 8 chFrom 9 chTo 10 len 11 dia 12 roadType 13 width 14 bill
  const E = (o) => row(o);
  async function evalRows(lines) {
    const base = await ctx.base();
    const got = await MB.readMbFile('mb.tsv', [hdr].concat(lines).join('\n'));
    return { base, res: MB.evaluate(base, got[0].items), items: got[0].items };
  }
  const pcs = (e) => e.pieces.map((p) => [p.line, +p.a.toFixed(3), +p.b.toFixed(3)]);

  test('mb: template headers recognised; dates (dd-mm-yyyy, Excel serial); types in Hindi', async () => {
    const t = await MB.readMbFile('mb.tsv', [hdr, E({ 0: '12', 1: '34', 2: '1', 3: '05-12-2026', 4: 'पाइप बिछाना', 5: 'p 1', 10: '45', 11: '150', 14: 'RA-1' }),
      E({ 0: '12', 1: '35', 3: 46361, 4: 'सड़क मरम्मत', 5: 'P-1', 8: '10', 9: '30', 12: 'CC', 13: '1.2' })].join('\n'));
    const [a, b] = t[0].items;
    assert.deepStrictEqual([a.mb, a.page, a.item, a.date, a.type, a.line, a.length, a.dia, a.bill], ['12', '34', '1', '2026-12-05', 'PIPE', 'P-1', 45, 150, 'RA-1']);
    assert.deepStrictEqual([b.date, b.type, b.chFrom, b.chTo, b.roadType, b.width], ['2026-12-05', 'ROAD', 10, 30, 'CC', 1.2]);
    assert.deepStrictEqual(Object.keys(t[0].det.cols).length, 18);
  });

  test('mb: line + length entries follow each other; line + chainage; From end of the line', async () => {
    const { res } = await evalRows([
      E({ 0: 1, 1: 1, 4: 'PIPE', 5: 'P-1', 10: 45 }), E({ 0: 1, 1: 2, 4: 'PIPE', 5: 'P-1', 10: 55 }),
      E({ 0: 1, 1: 3, 4: 'PIPE', 5: 'P-2', 8: 10, 9: 40 }),
      E({ 0: 1, 1: 4, 4: 'PIPE', 5: 'P-5', 6: 'J-7', 8: 0, 9: 20 }) // P-5 runs J-6 -> J-7 (60 m): from the J-7 end
    ]);
    assert.deepStrictEqual(res.entries.map(pcs), [[['P-1', 0, 45]], [['P-1', 45, 100]], [['P-2', 10, 40]], [['P-5', 40, 60]]]);
    assert.ok(res.entries.every((e) => e.status === 'ok'), JSON.stringify(res.entries.map((e) => e.msgs)));
    const p1 = res.lines.get('P-1');
    assert.deepStrictEqual([p1.laidLen, p1.balance, p1.pct], [100, 0, 100]);
  });

  test('mb: From Jn -> To Jn across several lines, both ways', async () => {
    const { res } = await evalRows([
      E({ 4: 'PIPE', 6: 'J-1', 7: 'J-4', 10: 200 }), // P-1 100 + P-3 50 + P-6 50
      E({ 4: 'ROAD', 6: 'J-4', 7: 'J-1', 8: 0, 9: 60, 12: 'BT', 13: 0.8 }) // back from J-4: P-6 whole, 10 m of P-3 at its J-7 end
    ]);
    assert.deepStrictEqual(pcs(res.entries[0]), [['P-1', 0, 100], ['P-3', 0, 50], ['P-6', 0, 50]]);
    assert.deepStrictEqual(pcs(res.entries[1]), [['P-6', 0, 50], ['P-3', 40, 50]]);
    assert.strictEqual(res.entries[1].status, 'ok');
    near(res.entries[1].area, 48);
  });

  test('mb: problems — over-measure, double measure, road before pipe, dia, unknown line, bad type', async () => {
    const { res } = await evalRows([
      E({ 0: 5, 1: 1, 3: '01-12-2026', 4: 'PIPE', 5: 'P-1', 10: 60 }),
      E({ 0: 5, 1: 2, 3: '02-12-2026', 4: 'PIPE', 5: 'P-1', 8: 50, 9: 100, 10: 50 }), // 50..60 already measured; total 110 > 100
      E({ 0: 5, 1: 3, 3: '03-12-2026', 4: 'ROAD', 5: 'P-2', 8: 0, 9: 20, 13: 1 }), // no pipe on P-2
      E({ 0: 5, 1: 4, 4: 'PIPE', 5: 'P-3', 10: 10, 11: 200 }), // P-3 is 150
      E({ 0: 5, 1: 5, 4: 'PIPE', 5: 'P-99', 10: 5 }),
      E({ 0: 5, 1: 6, 4: 'valve', 5: 'P-1', 10: 5 })
    ]);
    const m = res.entries.map((e) => [e.status, e.msgs.map((x) => x.msg).join(' | ')]);
    assert.ok(/दोहरा माप/.test(m[1][1]) && /अधिक माप/.test(m[1][1]), m[1][1]);
    assert.ok(/अधिक माप/.test(m[0][1]), m[0][1]);
    assert.ok(/सड़क मरम्मत वहाँ जहाँ pipe/.test(m[2][1]), m[2][1]);
    assert.ok(/Dia 200/.test(m[3][1]), m[3][1]);
    assert.deepStrictEqual([m[4][0], m[5][0]], ['error', 'error']);
    assert.strictEqual(res.stats.error, 2);
  });

  test('mb: RA bill sums by dia and road type; road inside laid pipe is fine', async () => {
    const { res } = await evalRows([
      E({ 3: '01-12-2026', 4: 'PIPE', 5: 'P-1', 10: 100, 14: 'RA-1' }),
      E({ 3: '01-12-2026', 4: 'PIPE', 5: 'P-2', 10: 50, 14: 'RA-1' }),
      E({ 3: '05-12-2026', 4: 'ROAD', 5: 'P-1', 8: 20, 9: 70, 12: 'CC', 13: 1.5, 14: 'RA-2' })
    ]);
    assert.ok(res.entries.every((e) => e.status === 'ok'), JSON.stringify(res.entries.map((e) => e.msgs)));
    const b1 = res.bills.find((b) => b.bill === 'RA-1'), b2 = res.bills.find((b) => b.bill === 'RA-2');
    assert.deepStrictEqual(b1.pipeByDia, { 150: 100, 100: 50 });
    assert.deepStrictEqual(b2.roadByType, { CC: { len: 50, area: 75 } });
    near(res.stats.laid, 150);
  });
};
