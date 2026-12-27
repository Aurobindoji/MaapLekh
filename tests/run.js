'use strict';
// MaapLekh tests (पड़ाव 1): node tests/run.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Dxf = require('../vendor/waterlite/src/io/dxf_parser.js');
const Geom = require('../src/geom.js');
const Tables = require('../src/tables.js');
const Linker = require('../src/linker.js');
const { sampleNetwork } = require('./make_dxf.js');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

function load(opts) {
  const parsed = Dxf.parseDXF(sampleNetwork(opts));
  const network = Dxf.buildNetworkFromDXF(parsed, {});
  return { parsed, network };
}
const PIPE_CSV = [
  'Label,Start Node,Stop Node,Length (m),Diameter (mm),Material',
  'P-1,J-1,J-2,100,150,DI',
  'P-2,J-2,J-3,113.14,100,HDPE',
  'P-3,J-2,J-7,50,150,DI',
  'P-6,J-7,J-4,50,150,DI',
  'P-4,J-4,J-5,90,110,HDPE',
  'P-5,J-6,J-7,60,110,HDPE'
].join('\n');
const JN_TSV = 'Label\tX\tY\tGL\nJ-1\t0\t0\t80.1\nJ-2\t100\t0\t80.4\nJ-3\t100\t80\t81\nJ-4\t200\t0\t79.9\nJ-5\t300\t0\t79.5\nJ-6\t150\t-60\t80\nJ-7\t150\t0\t80.2';
async function tables() {
  const p = (await Tables.readTableFile('pipes.csv', PIPE_CSV))[0];
  const j = (await Tables.readTableFile('jn.txt', JN_TSV))[0];
  return { pipes: p.items, junctions: j.items };
}
const byNo = (base) => new Map(base.lines.map((l) => [l.no, l]));
const pts = (l) => l.pts.map((q) => [q.x, q.y]);

// ---------- geometry ----------
test('geom: length, pointAt, substring keep bends', () => {
  const pl = [{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 30, y: 100 }];
  near(Geom.length(pl), 110);
  assert.deepStrictEqual(Geom.pointAt(pl, 25), { x: 15, y: 20 });
  const s = Geom.substring(pl, 25, 80);
  assert.deepStrictEqual(s.map((q) => [q.x, q.y]), [[15, 20], [30, 40], [30, 70]]);
  near(Geom.length(s), 55);
  near(Geom.distToPolyline(40, 60, pl).dist, 10);
  near(Geom.distToPolyline(40, 60, pl).chainage, 70);
});

// ---------- tables ----------
test('tables: label normalising', () => {
  assert.strictEqual(Tables.normLabel(' p 023 '), 'P-23');
  assert.strictEqual(Tables.normLabel('J14'), 'J-14');
  assert.strictEqual(Tables.normLabel('mh_12_3'), 'MH-12-3');
  assert.strictEqual(Tables.normLabel('P-1634(2)'), 'P-1634(2)');
  assert.strictEqual(Tables.normLabel('007'), '7');
});

test('tables: CSV pipe table and TSV junction table recognised', async () => {
  const { pipes, junctions } = await tables();
  assert.strictEqual(pipes.length, 6);
  assert.deepStrictEqual(pipes[0], { no: 'P-1', from: 'J-1', to: 'J-2', length: 100, dia: 150, material: 'DI', row: 2 });
  assert.strictEqual(junctions.length, 7);
  assert.deepStrictEqual(junctions[6], { no: 'J-7', x: 150, y: 0, gl: 80.2, row: 8 });
});

test('tables: Hindi headers, quoted cells, header not on row 1', async () => {
  const csv = 'नगर जल योजना\n\nलाइन सं,से,तक,लंबाई (मी),व्यास\n"P-9",J-1,J-2,"1,250.5",200\n';
  const t = (await Tables.readTableFile('h.csv', csv))[0];
  assert.strictEqual(t.kind, 'pipe');
  assert.deepStrictEqual(t.items[0], { no: 'P-9', from: 'J-1', to: 'J-2', length: 1250.5, dia: 200, material: '', row: 4 });
});

test('tables: xlsx (Excel-saved, shared strings, title rows, two sheets)', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'watergems_tables.xlsx')));
  const got = await Tables.readTableFile('t.xlsx', bytes);
  assert.deepStrictEqual(got.map((g) => [g.sheet, g.kind, g.items.length]), [['Pipe Table', 'pipe', 6], ['Junction Table', 'junction', 7]]);
  assert.strictEqual(got[0].items[0].no, 'P-1'); // Label column, not the numeric ID
  assert.strictEqual(got[0].items[4].length, 90);
  assert.deepStrictEqual(got[1].items[2], { no: 'J-3', x: 100, y: 80, gl: 81, row: 4 });
});

test('tables: exportBaseXlsx produces round-trip Pipe Table and Junction Table', async () => {
  const { parsed, network } = load();
  const { pipes, junctions } = await tables();
  const base = Linker.buildBase({ parsed, network, pipes, junctions });
  Linker.setChecked(base, 'line', 'P-1', true);
  const bytes = Tables.exportBaseXlsx(base);
  const got = await Tables.readTableFile('base.xlsx', bytes);
  assert.deepStrictEqual(got.map((g) => [g.sheet, g.kind, g.items.length]), [['Pipe Table', 'pipe', 6], ['Junction Table', 'junction', 7]]);
  assert.strictEqual(got[0].items[0].no, 'P-1');
  assert.strictEqual(got[0].items[0].length, 100);
  const j3 = got[1].items.find((j) => j.no === 'J-3');
  assert.deepStrictEqual([j3.x, j3.y, j3.gl], [100, 80, 81]);
});

// ---------- linking ----------
test('drawing only: lines from labels, oriented, T split and two-piece pipe', () => {
  const { parsed, network } = load();
  const base = Linker.buildBase({ parsed, network });
  const m = byNo(base);
  assert.strictEqual(base.stats.mode, 'drawing');
  assert.strictEqual(base.lines.length, 6);
  assert.strictEqual(base.stats.ok, 6);
  assert.deepStrictEqual(pts(m.get('P-4')), [[200, 0], [250, 0], [300, 0]]);
  near(m.get('P-2').geomLen, 40 * Math.SQRT2 * 2, 1e-6);
  assert.deepStrictEqual([m.get('P-3').from, m.get('P-3').to].sort(), ['J-2', 'J-7']);
});

test('table + labels: all matched by label, direction From -> To, length warning', async () => {
  const { parsed, network } = load();
  const { pipes } = await tables();
  // turn P-5 round in the table: J-7 -> J-6
  pipes[5] = Object.assign({}, pipes[5], { from: 'J-7', to: 'J-6' });
  const base = Linker.buildBase({ parsed, network, pipes });
  const m = byNo(base);
  assert.strictEqual(base.stats.linked, 6);
  assert.ok(base.lines.every((l) => l.match === 'label'));
  assert.deepStrictEqual(pts(m.get('P-5')), [[150, 0], [150, -60]]);
  assert.strictEqual(m.get('P-4').status, 'warn'); // table 90 m, drawing 100 m
  assert.ok(base.issues.some((i) => i.code === 'len_diff' && i.line === 'P-4'));
  assert.strictEqual(m.get('P-1').status, 'ok');
});

test('table, drawing without pipe labels: path between junctions', async () => {
  const { parsed, network } = load({ withPipeLabels: false });
  const { pipes } = await tables();
  const base = Linker.buildBase({ parsed, network, pipes });
  const m = byNo(base);
  assert.strictEqual(base.stats.linked, 6);
  assert.ok(base.lines.every((l) => l.match === 'junctions'));
  assert.deepStrictEqual(pts(m.get('P-4')), [[200, 0], [250, 0], [300, 0]]);
  assert.deepStrictEqual(pts(m.get('P-2')), [[100, 0], [140, 40], [100, 80]]);
});

test('table + junction XY, drawing with no labels at all', async () => {
  const { parsed, network } = load({ withPipeLabels: false, withJnLabels: false });
  const { pipes, junctions } = await tables();
  const base = Linker.buildBase({ parsed, network, pipes, junctions });
  assert.strictEqual(base.stats.linked, 6);
  assert.strictEqual(base.stats.junctionsFound, 7);
  const j3 = base.junctions.find((j) => j.no === 'J-3');
  assert.strictEqual(j3.source, 'xy');
  assert.strictEqual(j3.gl, 81);
});

test('drawing only, no pipe labels: temporary X- numbers, flagged', () => {
  const { parsed, network } = load({ withPipeLabels: false });
  const base = Linker.buildBase({ parsed, network });
  assert.strictEqual(base.lines.length, 6);
  assert.ok(base.lines.every((l) => l.match === 'auto' && /^X-\d+$/.test(l.no) && l.status === 'warn'));
  const p4 = base.lines.find((l) => (l.from === 'J-4' && l.to === 'J-5') || (l.from === 'J-5' && l.to === 'J-4'));
  near(p4.geomLen, 100);
});

test('problems reported: missing junction, duplicate row, unused drawing line', async () => {
  const { parsed, network } = load();
  const { pipes } = await tables();
  const rows = pipes.filter((p) => p.no !== 'P-2');
  rows.push({ no: 'P-9', from: 'J-5', to: 'J-99', length: 40, dia: 110, material: '' });
  rows.push(Object.assign({}, rows[0]));
  const base = Linker.buildBase({ parsed, network, pipes: rows });
  const m = byNo(base);
  assert.strictEqual(m.get('P-9').status, 'error');
  assert.ok(base.issues.some((i) => i.code === 'unlinked' && i.line === 'P-9'));
  assert.ok(base.issues.some((i) => i.code === 'dup_line_row' && i.line === 'P-1'));
  assert.ok(base.issues.some((i) => i.code === 'unused'));
  assert.strictEqual(base.unused.length, 1);
  near(base.unused[0].geomLen, 80 * Math.SQRT2);
});

test('manual link: chosen drawing links become the line, From end first', async () => {
  const { parsed, network } = load({ withPipeLabels: false });
  const { pipes } = await tables();
  const rows = pipes.map((p) => (p.no === 'P-4' ? Object.assign({}, p, { from: 'J-5', to: 'J-77', length: 100 }) : p));
  const base = Linker.buildBase({ parsed, network, pipes: rows });
  assert.strictEqual(byNo(base).get('P-4').status, 'error');
  const ids = network.links.filter((l) => l.pts.every((q) => q.y === 0 && q.x >= 200)).map((l) => l.id);
  assert.strictEqual(ids.length, 2);
  const r = Linker.manualLink(base, network, 'P-4', ids.slice().reverse());
  assert.ok(r.ok, r.msg);
  const p4 = byNo(base).get('P-4');
  assert.deepStrictEqual(pts(p4), [[300, 0], [250, 0], [200, 0]]); // From J-5 end
  assert.strictEqual(p4.status, 'ok');
  assert.ok(!base.issues.some((i) => i.line === 'P-4' && i.code === 'unlinked'));
});

test('manual link onto a piece another line already has: warned', async () => {
  const { parsed, network } = load();
  const { pipes } = await tables();
  const rows = pipes.concat([{ no: 'P-9', from: 'J-5', to: 'J-99', length: 50, dia: 110, material: '' }]);
  const base = Linker.buildBase({ parsed, network, pipes: rows });
  const p4ids = byNo(base).get('P-4').linkIds;
  assert.ok(Linker.manualLink(base, network, 'P-9', [p4ids[1]]).ok);
  const p9 = byNo(base).get('P-9');
  assert.strictEqual(p9.status, 'warn');
  assert.ok(p9.notes.some((n) => n.includes('P-4')));
  assert.ok(base.issues.some((i) => i.code === 'overlap' && i.line === 'P-9'));
  assert.strictEqual(base.stats.byMatch.manual, 1);
});

test('vector PDF: texts read right (CMap fix), lines linked, scale hint from the table', async () => {
  const Pdf = require('../vendor/waterlite/src/io/pdf_parser.js');
  const parsed = await Pdf.parsePDF(new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample_matplotlib.pdf'))));
  const labels = parsed.raw.texts.map((t) => t.text).sort();
  assert.deepStrictEqual(labels, ['J-1', 'J-2', 'J-3', 'J-4', 'J-5', 'J-6', 'J-7', 'P-1', 'P-2', 'P-3', 'P-4', 'P-5', 'P-6']);
  const network = Dxf.buildNetworkFromDXF(parsed, {});
  const { pipes } = await tables();
  const base = Linker.buildBase({ parsed, network, pipes });
  assert.strictEqual(base.stats.linked, 6);
  assert.ok(base.lines.every((l) => l.match === 'label'));
  const h = base.stats.scaleHint;
  assert.ok(h && h.agree >= 5, JSON.stringify(h));
  // rebuild with the hinted scale: lengths agree with the table
  const net2 = Dxf.buildNetworkFromDXF(parsed, { unitScale: h.ratio });
  const base2 = Linker.buildBase({ parsed, network: net2, unitScale: h.ratio, pipes });
  const m = byNo(base2);
  near(m.get('P-1').geomLen, 100, 0.5);
  near(m.get('P-2').geomLen, 113.14, 0.6);
});

test('vector PDF: wide-polyline ribbon triangle strip extracts continuous centerline without bend gaps', () => {
  const PdfCore = require('../vendor/waterlite/src/io/pdf_core.js');
  const tri = (a, b, c) => ({ closed: true, pts: [{ x: a[0], y: a[1], z: 0 }, { x: b[0], y: b[1], z: 0 }, { x: c[0], y: c[1], z: 0 }] });
  const A = [[0, -0.5], [20, -0.5], [22.5, -0.5], [22, 15]], B = [[0, 0.5], [20, 0.5], [22.5, 0.5], [23, 15]];
  const strip = [tri(A[0], B[0], A[1]), tri(B[0], A[1], B[1]), tri(A[1], B[1], A[2]), tri(B[1], A[2], B[2]), tri(A[2], B[2], A[3]), tri(B[2], A[3], B[3])];
  const r1 = PdfCore.tryExtractRibbonCenterline(strip);
  assert.strictEqual(r1.length, 1);
  assert.deepStrictEqual(r1[0].map((p) => [p.x, p.y]), [[0, 0], [20, 0], [22.5, 0], [22.5, 15]]);
  const r2 = PdfCore.tryExtractRibbonCenterline([tri([0, -0.5], [0, 0.5], [10, -0.5]), tri([0, 0.5], [10, -0.5], [10, 0.5])]);
  assert.strictEqual(r2.length, 1);
  assert.deepStrictEqual(r2[0].map((p) => [p.x, p.y]), [[0, 0], [10, 0]]);
  assert.strictEqual(PdfCore.tryExtractRibbonCenterline([tri([0, 0], [0, 20], [20, 0]), tri([0, 20], [20, 0], [20, 20])]), null);
});

test('drawing only: written L- / D- texts become design length and dia; a stub mid-pipe does not cut the line', () => {
  const { makeDxf } = require('./make_dxf.js');
  const dxf = makeDxf({
    polylines: [{ pts: [[0, 0], [40, 0]] }, { pts: [[40, 0], [100, 0]] }, { pts: [[40, 0], [40, 3]] }, { pts: [[100, 0], [100, 50]] }],
    texts: [
      { text: 'J-1', x: 1.5, y: 1.5 }, { text: 'J-2', x: 101.5, y: 1.5 }, { text: 'J-3', x: 101.5, y: 51.5 },
      { text: 'P-1', x: 70, y: 1.2 }, { text: 'L-100m', x: 70, y: -1.5 }, { text: 'D-150mm', x: 70, y: -3.5 },
      { text: 'P-2', x: 101.2, y: 25 }, { text: 'L-50m', x: 103, y: 25 }, { text: '110HD', x: 105, y: 25 }
    ]
  });
  const parsed = Dxf.parseDXF(dxf);
  const network = Dxf.buildNetworkFromDXF(parsed, {});
  const base = Linker.buildBase({ parsed, network });
  const m = byNo(base);
  near(m.get('P-1').geomLen, 100);
  assert.strictEqual(m.get('P-1').designLen, 100);
  assert.strictEqual(m.get('P-1').dia, 150);
  assert.strictEqual(m.get('P-1').status, 'ok');
  assert.deepStrictEqual([m.get('P-2').designLen, m.get('P-2').dia, m.get('P-2').material], [50, 110, 'HDPE']);
  assert.ok(base.lines.some((l) => l.match === 'auto' && Math.abs(l.geomLen - 3) < 1e-6)); // the stub alone
});

test('short pipe: a junction label nearer a break mid-pipe moves to the true end (by the written length)', () => {
  const { makeDxf } = require('./make_dxf.js');
  const dxf = makeDxf({
    polylines: [{ pts: [[0, 0], [5, 0]] }, { pts: [[5, 0], [8, 0]] }, { pts: [[8, 0], [8, 30]] }, { pts: [[8, 0], [40, 0]] }],
    texts: [
      { text: 'J-1', x: 0.5, y: 1.5 }, { text: 'J-2', x: 5.6, y: 1.4 }, { text: 'J-3', x: 9, y: 31 }, { text: 'J-4', x: 41, y: 1.5 },
      { text: 'P-1', x: 2.5, y: -1.2 }, { text: 'L-8m', x: 2.5, y: -2.6 },
      { text: 'P-2', x: 9.2, y: 15 }, { text: 'L-30m', x: 9.2, y: 13.5 },
      { text: 'P-3', x: 25, y: -1.2 }, { text: 'L-32m', x: 25, y: -2.6 }
    ]
  });
  const parsed = Dxf.parseDXF(dxf);
  const network = Dxf.buildNetworkFromDXF(parsed, {});
  const base = Linker.buildBase({ parsed, network });
  const m = byNo(base);
  near(m.get('P-1').geomLen, 8);
  assert.deepStrictEqual([m.get('P-1').from, m.get('P-1').to].sort(), ['J-1', 'J-2']);
  const j2 = base.junctions.find((j) => j.no === 'J-2');
  assert.deepStrictEqual([j2.x, j2.y], [8, 0]);
  assert.ok(base.lines.every((l) => l.status === 'ok'), JSON.stringify(base.lines.map((l) => [l.no, l.status, l.notes])));
});

test('junction labels prefer real joints (deg != 2 / circle marker) over mid-pipe bends', () => {
  const { makeDxf } = require('./make_dxf.js');
  const dxf = makeDxf({
    polylines: [
      { pts: [[0, 0], [10, 0]] }, { pts: [[10, 0], [30, 0]] }, // break at (10,0), deg=2
      { pts: [[30, 0], [30, 25]] }, { pts: [[30, 0], [60, 0]] } // real T-joint at (30,0), deg=3
    ],
    texts: [
      { text: 'J-1', x: 0.5, y: 1.5 }, { text: 'J-2', x: 14, y: 3 }, // closer to (10,0) break (5m) than T-joint (16.3m), still within textRadius
      { text: 'J-3', x: 31, y: 26 }, { text: 'J-4', x: 61, y: 1.5 },
      { text: 'P-1', x: 15, y: -2 }, { text: 'L-30m', x: 15, y: -4 },
      { text: 'P-2', x: 32, y: 12 }, { text: 'P-3', x: 45, y: -2 }
    ]
  });
  const parsed = Dxf.parseDXF(dxf);
  const network = Dxf.buildNetworkFromDXF(parsed, {});
  const base = Linker.buildBase({ parsed, network, opts: { textRadius: 20 } });
  const j2 = base.junctions.find((j) => j.no === 'J-2');
  assert.deepStrictEqual([j2.x, j2.y], [30, 0]);
  assert.strictEqual(byNo(base).get('P-1').status, 'ok');
});

test('pin: SHA-256 equals Node crypto; PIN salted, checked, only 4 digits; wait grows after 3 wrong tries', () => {
  const Pin = require('../src/pin.js');
  const crypto = require('crypto');
  for (const t of ['', 'abc', 'माप लेख 1234', 'x'.repeat(200)]) assert.strictEqual(Pin.sha256(t), crypto.createHash('sha256').update(t).digest('hex'));
  const a = Pin.make('0482'), b = Pin.make('0482');
  assert.notStrictEqual(a.hash, b.hash); // own salt each time
  assert.ok(!JSON.stringify(a).includes('0482'));
  assert.ok(Pin.check('0482', a) && !Pin.check('0483', a) && !Pin.check('482', a) && !Pin.check('04821', a));
  assert.throws(() => Pin.make('12a4'));
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 12].map(Pin.backoff), [0, 0, 0, 30, 60, 120, 900]);
});

test('pipe layers guessed from where the pipe labels sit (layers named by colour, not "pipe")', () => {
  const { makeDxf } = require('./make_dxf.js');
  const dxf = makeDxf({
    polylines: [{ pts: [[0, 0], [100, 0]], layer: 'COLOUR_A' }, { pts: [[100, 0], [100, 80]], layer: 'COLOUR_A' }, { pts: [[100, 80], [200, 80]], layer: 'COLOUR_A' },
      { pts: [[0, 6], [200, 6]], layer: 'COLOUR_B' }, { pts: [[0, -30], [200, -30]], layer: 'COLOUR_B' }],
    texts: [{ text: 'P-1', x: 50, y: 1.2 }, { text: 'P-2', x: 101.2, y: 40 }, { text: 'P-3', x: 150, y: 81.2 }, { text: 'P-4', x: 30, y: -1 }, { text: 'P-5', x: 160, y: 79 }, { text: 'SCHOOL', x: 60, y: 8 }]
  });
  const g = Linker.guessPipeLayers(Dxf.parseDXF(dxf));
  assert.deepStrictEqual(g.pick, ['COLOUR_A']);
  assert.strictEqual(g.labels, 5);
});

test('vendored WaterLite files are byte-for-byte the recorded ones', () => {
  const crypto = require('crypto');
  const want = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'vendor_sha256.json'), 'utf8'));
  for (const [f, h] of Object.entries(want)) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', f))).digest('hex');
    assert.strictEqual(got, h, f);
  }
});

const ctxBase = {
  base: async () => {
    const { parsed, network } = load();
    const { pipes } = await tables();
    return Linker.buildBase({ parsed, network, pipes });
  }
};
require('./test_marks.js')(test, near, ctxBase);
require('./test_i18n.js')(test);
require('./test_edit.js')(test, near, { load });
require('./test_road.js')(test, near, { load });
require('./test_field.js')(test, near, ctxBase);
require('./test_mb.js')(test, near, {
  base: async () => {
    const { parsed, network } = load();
    const { pipes } = await tables();
    return Linker.buildBase({ parsed, network, pipes });
  }
});

(async () => {
  let fail = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('ok   ' + t.name); } catch (e) { fail++; console.log('FAIL ' + t.name + '\n     ' + (e && e.stack ? e.stack.split('\n').slice(0, 12).join('\n     ') : e)); }
  }
  console.log(`\n${tests.length - fail} / ${tests.length} pass`);
  process.exit(fail ? 1 : 0);
})();
