'use strict';
// Hand corrections on a base: rename, move / add / delete junctions, delete lines, draw a new line, checked marks
const assert = require('assert');
const Linker = require('../src/linker.js');

module.exports = function (test, near, ctx) {
  const fresh = async () => { const { parsed, network } = ctx.load(); return { base: Linker.buildBase({ parsed, network }), network }; };
  const byNo = (b) => new Map(b.lines.map((l) => [l.no, l]));

  test('edit: rename a line and a junction (From / To follow), refuse duplicates', async () => {
    const { base } = await fresh();
    assert.ok(Linker.renameLine(base, 'P-3', 'p 33').ok);
    assert.ok(byNo(base).has('P-33') && !byNo(base).has('P-3'));
    assert.strictEqual(Linker.renameLine(base, 'P-33', 'P-1').ok, false);
    assert.ok(Linker.renameJunction(base, 'J-7', 'J-70').ok);
    const m = byNo(base);
    assert.ok([m.get('P-33').from, m.get('P-33').to].includes('J-70'));
    assert.ok([m.get('P-5').from, m.get('P-5').to].includes('J-70'));
    assert.strictEqual(Linker.renameJunction(base, 'J-70', 'J-1').ok, false);
    assert.ok(base.edited);
  });

  test('edit: a junction on the inside of a line is flagged; moving it to the joint clears it', async () => {
    const { base } = await fresh();
    assert.strictEqual(Linker.checkJunctions(base).length, 0);
    const j4 = base.junctions.find((j) => j.no === 'J-4');
    const at = { x: j4.x, y: j4.y };
    // put J-4 half way along P-4 (200..300, 0) -> mid
    j4.x = 250; j4.y = 0;
    const mid = Linker.checkJunctions(base);
    assert.deepStrictEqual(mid.map((j) => [j.no, j.midLine]), [['J-4', 'P-4']]);
    assert.ok(base.issues.some((i) => i.code === 'jn_mid' && i.jn === 'J-4'));
    assert.ok(Linker.moveJunction(base, 'J-4', at.x, at.y).ok);
    assert.strictEqual(Linker.checkJunctions(base).length, 0);
    assert.strictEqual(Linker.moveJunction(base, 'J-4', 0, 0).ok, false); // J-1 is there
  });

  test('edit: add / delete a junction and delete a line', async () => {
    const { base } = await fresh();
    assert.ok(Linker.addJunction(base, 'J-50', 250, 0).ok); // inside P-4 -> mid
    assert.ok(base.junctions.find((j) => j.no === 'J-50').mid);
    assert.ok(Linker.deleteJunction(base, 'J-50').ok);
    assert.ok(!base.junctions.some((j) => j.no === 'J-50'));
    const n = base.lines.length;
    assert.ok(Linker.deleteLine(base, 'P-2').ok);
    assert.strictEqual(base.lines.length, n - 1);
    assert.strictEqual(base.stats.lines, n - 1);
  });

  test('edit: draw a new line from a junction to the middle of a line — that line is split, the new one joins', async () => {
    const { base, network } = await fresh();
    const j3 = base.junctions.find((j) => j.no === 'J-3');
    const p1 = network.links.find((l) => l.pts.length === 2 && l.pts[0].x === 0 && l.pts[1].x === 100);
    const nodeJ3 = network.nodes.find((n) => n.x === j3.x && n.y === j3.y);
    const r = Linker.addDrawnLine(base, network, [{ x: 100, y: 80 }, { x: 40, y: 50 }, { x: 40, y: 0 }], { nodeId: nodeJ3.id }, { linkId: p1.id }, 'P-77');
    assert.ok(r.ok, r.msg);
    const m = byNo(base);
    near(m.get('P-77').geomLen, Math.hypot(60, 30) + 50, 1e-6);
    assert.strictEqual(m.get('P-77').from, 'J-3');
    assert.strictEqual(m.get('P-77').to, ''); // a new joint without a junction number
    // P-1 now runs over two links meeting at (40,0), still J-1 -> J-2 and 100 m
    const P1 = m.get('P-1');
    assert.strictEqual(P1.linkIds.length, 2);
    const parts = P1.linkIds.map((id) => network.links.find((l) => l.id === id));
    near(parts.reduce((s, l) => s + Math.hypot(l.pts[l.pts.length - 1].x - l.pts[0].x, l.pts[l.pts.length - 1].y - l.pts[0].y), 0), 100);
    assert.ok(parts.some((l) => l.pts.some((q) => q.x === 40 && q.y === 0)));
    // the new end at (40,0) is a joint now, not a junction label -> no "mid" junction
    assert.strictEqual(Linker.checkJunctions(base).length, 0);
    assert.strictEqual(Linker.addDrawnLine(base, network, [{ x: 0, y: 0 }, { x: 5, y: 5 }], null, null, 'P-77').ok, false);
  });

  test('edit: a junction label that cut a pipe in two is flagged; merging makes one line again', async () => {
    const { makeDxf } = require('./make_dxf.js');
    const Dxf = require('../vendor/waterlite/src/io/dxf_parser.js');
    const dxf = makeDxf({
      polylines: [{ pts: [[0, 0], [100, 0]] }, { pts: [[100, 0], [160, 0]] }, { pts: [[160, 0], [200, 0]] }, { pts: [[100, 0], [100, 60]] }],
      texts: [{ text: 'J-1', x: 1, y: 1.5 }, { text: 'J-2', x: 101, y: 1.5 }, { text: 'J-3', x: 201, y: 1.5 }, { text: 'J-4', x: 101, y: 61 },
        { text: 'J-9', x: 161, y: 1.5 }, // stray label on the break inside P-2
        { text: 'P-1', x: 50, y: -1.5 }, { text: 'P-2', x: 130, y: -1.5 }, { text: 'P-3', x: 101.5, y: 30 }]
    });
    const parsed = Dxf.parseDXF(dxf);
    const network = Dxf.buildNetworkFromDXF(parsed, {});
    const base = Linker.buildBase({ parsed, network });
    const j9 = base.junctions.find((j) => j.no === 'J-9');
    assert.ok(j9.suspect, JSON.stringify(base.junctions));
    assert.ok(base.issues.some((i) => i.code === 'jn_suspect' && i.jn === 'J-9'));
    assert.ok(!base.junctions.find((j) => j.no === 'J-2').suspect); // three lines meet at J-2
    const r = Linker.mergeAtJunction(base, 'J-9');
    assert.ok(r.ok, r.msg);
    const p2 = byNo(base).get('P-2');
    near(p2.geomLen, 100);
    assert.deepStrictEqual([p2.from, p2.to].sort(), ['J-2', 'J-3']);
    assert.ok(!base.junctions.some((j) => j.no === 'J-9'));
    assert.ok(!base.lines.some((l) => l.match === 'auto'));
    assert.ok(!base.issues.some((i) => i.code === 'jn_suspect'));
  });

  test('edit: hand link of broken pieces — gaps bridged, ends taken from the clicked junctions', async () => {
    const { makeDxf } = require('./make_dxf.js');
    const Dxf = require('../vendor/waterlite/src/io/dxf_parser.js');
    // a pipe drawn as 3 strokes with gaps (2 m and 3 m) between J-1 (0,0) and J-2 (60,0); no pipe label
    const dxf = makeDxf({
      polylines: [{ pts: [[1, 0], [20, 0]] }, { pts: [[42, 0], [59, 0]] }, { pts: [[22, 0], [39, 0]] }, { pts: [[60, 0], [60, 40]] }],
      texts: [{ text: 'J-1', x: 0.5, y: 1.5 }, { text: 'J-2', x: 61, y: 1.5 }, { text: 'J-3', x: 61, y: 41 }]
    });
    const parsed = Dxf.parseDXF(dxf);
    const network = Dxf.buildNetworkFromDXF(parsed, { snapTol: 0.2, splitTJunctions: false });
    const pipes = [{ no: 'P-1', from: 'J-1', to: 'J-2', length: 60, dia: 110, material: '' }];
    const base = Linker.buildBase({ parsed, network, pipes, junctions: [{ no: 'J-1', x: 0, y: 0 }, { no: 'J-2', x: 60, y: 0 }, { no: 'J-3', x: 60, y: 40 }] });
    const ids = network.links.filter((l) => l.pts.every((q) => q.y === 0)).map((l) => l.id);
    assert.strictEqual(ids.length, 3);
    const r = Linker.manualLink(base, network, 'P-1', ids.slice().reverse(), { fromJn: 'J-1', toJn: 'J-2' });
    assert.ok(r.ok, r.msg);
    const p1 = byNo(base).get('P-1');
    // J-1 (table 0,0) sits on the nearest piece end (1,0) within the 1 m tolerance; J-2 on (60,0)
    near(p1.geomLen, 59, 1e-6);                      // whole length, gaps bridged
    assert.strictEqual(r.gaps, 3);                    // 2 gaps between pieces, last piece -> J-2
    near(r.gapLen, 2 + 3 + 1, 1e-6);
    assert.deepStrictEqual([p1.pts[0], p1.pts[p1.pts.length - 1]], [{ x: 1, y: 0 }, { x: 60, y: 0 }]);
    assert.deepStrictEqual([p1.from, p1.to], ['J-1', 'J-2']);
    assert.strictEqual(p1.status, 'ok');
    assert.ok(p1.notes.some((n) => /खाली हिस्से/.test(n)));
  });

  test('edit: checked marks on lines and junctions', async () => {
    const { base } = await fresh();
    assert.ok(Linker.setChecked(base, 'line', 'P-1', true).ok);
    assert.ok(Linker.setChecked(base, 'junction', 'J-2', true).ok);
    assert.strictEqual(base.lines.find((l) => l.no === 'P-1').checked, true);
    assert.strictEqual(base.junctions.find((j) => j.no === 'J-2').checked, true);
    assert.ok(Linker.setChecked(base, 'line', 'P-1', false).ok);
    assert.strictEqual(base.lines.find((l) => l.no === 'P-1').checked, false);
  });
};
