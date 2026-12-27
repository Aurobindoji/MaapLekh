'use strict';
// MaapLekh tests: parallel road-edge filtering, survey centerline extraction, and drawing GL extraction.
const assert = require('assert');
const Dxf = require('../vendor/waterlite/src/io/dxf_parser.js');
const Road = require('../src/road_extract.js');
const Linker = require('../src/linker.js');
const { makeDxf } = require('./make_dxf.js');

module.exports = function (test, near) {
  test('road: analyzeLayers identifies flanking parallel road edges vs center pipe layer', () => {
    const rawLines = [];
    // 6 segments of center pipe + parallel road edges flanking at +-2.5 m
    for (let i = 0; i < 6; i++) {
      const x0 = i * 40, x1 = (i + 1) * 40;
      rawLines.push({ layer: 'PIPE_CENTER', pts: [{ x: x0, y: 0 }, { x: x1, y: 0 }] });
      rawLines.push({ layer: 'ROAD_EDGE', pts: [{ x: x0, y: 2.5 }, { x: x1, y: 2.5 }] });
      rawLines.push({ layer: 'ROAD_EDGE', pts: [{ x: x0, y: -2.5 }, { x: x1, y: -2.5 }] });
    }
    // Add T-branch at x=80 on PIPE_CENTER
    rawLines.push({ layer: 'PIPE_CENTER', pts: [{ x: 80, y: 0 }, { x: 80, y: 50 }] });
    const rawPoints = [
      { x: 0, y: 0, block: 'CIRCLE_NODE' },
      { x: 80, y: 0, block: 'CIRCLE_NODE' },
      { x: 160, y: 0, block: 'CIRCLE_NODE' },
      { x: 240, y: 0, block: 'CIRCLE_NODE' }
    ];

    const info = Road.analyzeLayers(rawLines, rawPoints);
    assert.strictEqual(info.get('ROAD_EDGE').isRoadEdge, true);
    assert.strictEqual(info.get('PIPE_CENTER').isRoadEdge, false);
    assert.ok(info.get('PIPE_CENTER').circleHitRatio > 0.5);
  });

  test('road: stripFlankingRoadEdges removes same-layer road borders while preserving T-junction pipes', () => {
    const rawLines = [
      // Center pipe forming a T-junction at (50, 0)
      { layer: 'MIXED', pts: [{ x: 0, y: 0 }, { x: 50, y: 0 }] },
      { layer: 'MIXED', pts: [{ x: 50, y: 0 }, { x: 100, y: 0 }] },
      { layer: 'MIXED', pts: [{ x: 50, y: 0 }, { x: 50, y: 40 }] },
      // Flanking road edges on the SAME layer (deg <= 2, no CIRCLE_NODE)
      { layer: 'MIXED', pts: [{ x: 0, y: 2.2 }, { x: 47.8, y: 2.2 }, { x: 47.8, y: 40 }] },
      { layer: 'MIXED', pts: [{ x: 52.2, y: 40 }, { x: 52.2, y: 2.2 }, { x: 100, y: 2.2 }] },
      { layer: 'MIXED', pts: [{ x: 0, y: -2.2 }, { x: 100, y: -2.2 }] }
    ];
    const pts = [
      { x: 0, y: 0, block: 'CIRCLE_NODE' },
      { x: 50, y: 0, block: 'CIRCLE_NODE' },
      { x: 100, y: 0, block: 'CIRCLE_NODE' }
    ];
    const res = Road.stripFlankingRoadEdges(rawLines, pts);
    assert.strictEqual(res.kept.length, 3);
    assert.strictEqual(res.removed.length, 3);
  });

  test('road: stripFlankingRoadEdges keeps real pipes that run beside the main (rising main, lane pipe, PIPE layers)', () => {
    const L = (layer, ...xy) => ({ layer, pts: xy.map(([x, y]) => ({ x, y })) });
    const main = (ly) => [L(ly, [0, 0], [50, 0]), L(ly, [50, 0], [100, 0]), L(ly, [50, 0], [50, -40])];
    const removed = (lines) => Road.stripFlankingRoadEdges(lines, []).removed.length;
    assert.strictEqual(removed([...main('PDF_Blue'), L('PDF_Red', [0, 3], [100, 3])]), 0);
    assert.strictEqual(removed([...main('PDF_Blue'), L('PDF_Blue', [10, 6], [90, 6])]), 0);
    // both sides, but on layers named as pipes
    assert.strictEqual(removed([...main('PIPE200'), L('PIPE110', [0, 3], [100, 3]), L('PIPE110', [0, -3], [45, -3])]), 0);
    // a real pair of road edges goes, the rising main between them stays
    const r = Road.stripFlankingRoadEdges([...main('PDF_Blue'), L('PDF_Red', [0, 1.5], [100, 1.5]), L('ROAD', [0, 4], [100, 4]), L('ROAD', [0, -4], [100, -4])], []);
    assert.deepStrictEqual(r.removed.map((l) => l.layer), ['ROAD', 'ROAD']);
  });

  test('road: extractRoadCenterlines generates welded T-junction centerlines and road widths from survey edges', () => {
    // T-shaped road corridor (4 m wide): horizontal y = -2..+2, vertical x = 48..52 going up to y = 60
    const roadLines = [
      { layer: 'ROAD_SURVEY', pts: [{ x: 0, y: -2 }, { x: 100, y: -2 }] },
      { layer: 'ROAD_SURVEY', pts: [{ x: 0, y: 2 }, { x: 48, y: 2 }] },
      { layer: 'ROAD_SURVEY', pts: [{ x: 52, y: 2 }, { x: 100, y: 2 }] },
      { layer: 'ROAD_SURVEY', pts: [{ x: 48, y: 2 }, { x: 48, y: 60 }] },
      { layer: 'ROAD_SURVEY', pts: [{ x: 52, y: 2 }, { x: 52, y: 60 }] }
    ];
    const texts = [
      { text: 'CC ROAD', x: 25, y: 0, layer: 'TEXT' },
      { text: '74.538', x: 51, y: 1, layer: 'Jn_Elevation' }
    ];
    const ext = Road.extractRoadCenterlines(roadLines, texts, { unitScale: 1 });
    assert.ok(ext.lines.length >= 3, 'Expected welded T-junction centerline segments');
    near(ext.stats.avgWidth, 4, 0.2);
    assert.ok(ext.lines.some((l) => l.roadType === 'CC'));
    assert.strictEqual(ext.glTexts.length, 1);
    near(ext.glTexts[0].value, 74.538, 1e-6);

    // Feed into WaterLite network builder -> T-junction must be a deg=3 node!
    const net = Dxf.buildNetworkFromDXF({ layers: [{ name: 'SURVEY_CENTERLINE', lines: ext.lines.length, suggestedRole: 'pipe' }], raw: { lines: ext.lines, texts: [], points: [] } }, { pipeLayers: ['SURVEY_CENTERLINE'], unitScale: 1 });
    assert.ok(net.ok);
    const tNode = net.nodes.find((n) => Math.hypot(n.x - 50, n.y - 0) < 0.5);
    assert.ok(tNode, 'T-junction node should exist at (50, 0)');
  });

  test('road: extractGlTexts and buildBase attach drawing GL elevations (e.g. 74.538) to junctions', () => {
    const dxf = makeDxf({
      polylines: [
        { pts: [[0, 0], [50, 0]], layer: 'PIPE100' },
        { pts: [[50, 0], [100, 0]], layer: 'PIPE100' }
      ],
      texts: [
        { text: 'J-1', x: 1, y: 1.5 },
        { text: '74.538', x: 2, y: -1.5, layer: 'Jn_Elevation' },
        { text: 'J-2', x: 50, y: 1.5 },
        { text: 'GL 75.120', x: 51, y: -1.5 },
        { text: 'J-3', x: 100, y: 1.5 },
        { text: 'P-1', x: 25, y: 1 },
        { text: 'P-2', x: 75, y: 1 }
      ]
    });
    const parsed = Dxf.parseDXF(dxf);
    const network = Dxf.buildNetworkFromDXF(parsed, { pipeLayers: ['PIPE100'] });
    const base = Linker.buildBase({ parsed, network });
    const j1 = base.junctions.find((j) => j.no === 'J-1');
    const j2 = base.junctions.find((j) => j.no === 'J-2');
    near(j1.gl, 74.538, 1e-6);
    assert.strictEqual(j1.glSource, 'drawing');
    near(j2.gl, 75.12, 1e-6);
    assert.strictEqual(base.stats.glFound, 2);
  });

  test('linker: guessPipeLayers picks center pipe layer even when pipe labels sit closer to road edge', () => {
    const polylines = [];
    const texts = [];
    for (let i = 0; i < 6; i++) {
      const x0 = i * 40, x1 = (i + 1) * 40;
      polylines.push({ pts: [[x0, 0], [x1, 0]], layer: 'CENTER_PIPE' });
      polylines.push({ pts: [[x0, 2.5], [x1, 2.5]], layer: 'ROAD_W0' });
      polylines.push({ pts: [[x0, -2.5], [x1, -2.5]], layer: 'ROAD_W0' });
      // Place P-label closer to upper ROAD_W0 (y=3.0 is 0.5m from ROAD_W0 vs 3.0m from CENTER_PIPE!)
      texts.push({ text: `P-${i + 1}`, x: x0 + 20, y: 3.0 });
    }
    const parsed = Dxf.parseDXF(makeDxf({ polylines, texts }));
    const g = Linker.guessPipeLayers(parsed);
    assert.ok(g);
    assert.ok(g.roadEdgeLayers.includes('ROAD_W0'));
    assert.ok(g.pick.includes('CENTER_PIPE'));
    assert.ok(!g.pick.includes('ROAD_W0'));
  });

  test('road: rescueConnectedPipes recovers trunk pipes on mixed hatch/color layers without pulling in hatch dashes', () => {
    const allLines = [
      // Chosen pipe layer
      { layer: 'PIPE_MAIN', pts: [{ x: 0, y: 0 }, { x: 50, y: 0 }] },
      { layer: 'PIPE_MAIN', pts: [{ x: 200, y: 0 }, { x: 250, y: 0 }] },
      // Mixed cyan layer: 1 trunk pipe hitting CIRCLE_NODEs on both ends, 2 split trunk pieces meeting mid-way, and 50 tiny pond hatches
      { layer: 'PDF_Cyan_W4', pts: [{ x: 50, y: 0 }, { x: 120, y: 0 }] },
      { layer: 'PDF_Cyan_W4', pts: [{ x: 120, y: 0 }, { x: 160, y: 0 }] },
      { layer: 'PDF_Cyan_W4', pts: [{ x: 160, y: 0 }, { x: 200, y: 0 }] },
      // Thin W0 road edge touching circle nodes must NOT be rescued when marked roadEdge
      { layer: 'PDF_Green_W0', pts: [{ x: 0, y: 0 }, { x: 50, y: 0 }] }
    ];
    for (let i = 0; i < 50; i++) {
      allLines.push({ layer: 'PDF_Cyan_W4', pts: [{ x: 500 + i * 0.5, y: 200 }, { x: 500 + i * 0.5 + 0.3, y: 200 }] });
    }
    const pts = [];
    for (const x of [0, 50, 120, 200, 250, 300]) pts.push({ x, y: 0, block: 'CIRCLE_NODE' });
    const res = Road.rescueConnectedPipes(allLines, new Set(['PIPE_MAIN']), pts, {
      roadEdgeLayers: new Set(['PDF_Green_W0'])
    });
    assert.strictEqual(res.rescued.length, 3);
    assert.deepStrictEqual(res.rescuedLayers, ['PDF_Cyan_W4']);
  });

  test('road: detectSurveyRoadLayers picks parallel road layers near L-labels and ignores buildings/hatches', () => {
    const rawLines = [];
    const rawTexts = [];
    // Parallel CC road corridor (Blue) + L-labels
    for (let i = 0; i < 12; i++) {
      const x0 = i * 30, x1 = (i + 1) * 30;
      rawLines.push({ layer: 'PDF_Blue_W0 (#0000ff)', pts: [{ x: x0, y: 0 }, { x: x1, y: 0 }] });
      rawLines.push({ layer: 'PDF_Blue_W0 (#0000ff)', pts: [{ x: x0, y: 3 }, { x: x1, y: 3 }] });
      rawTexts.push({ text: `L:30M`, x: x0 + 15, y: 1.5, layer: 'PDF_Text_Pipes' });
      rawTexts.push({ text: (75 + i * 0.1).toFixed(3), x: x0 + 1, y: 1.5, layer: 'Jn_Elevation' });
    }
    // Closed building boxes near roads -> must NOT be picked as roads
    for (let i = 0; i < 8; i++) {
      const bx = i * 40 + 5, by = 8;
      rawLines.push({ layer: 'PDF_Red_W0 (#ff0000)', pts: [{ x: bx, y: by }, { x: bx + 8, y: by }, { x: bx + 8, y: by + 6 }, { x: bx, y: by + 6 }, { x: bx, y: by }] });
    }
    // Tiny hatch lines -> must NOT be picked
    for (let i = 0; i < 20; i++) {
      rawLines.push({ layer: 'PDF_Blue_W0 (#2070bf)', pts: [{ x: i * 1, y: 12 }, { x: i * 1 + 0.5, y: 12.5 }] });
    }
    // Legend mapping PDF_Blue_W0 (#0000ff) -> CC
    rawTexts.push({ text: 'LEGEND', x: 500, y: 500, layer: 'PDF_Text_Landmarks' });
    rawTexts.push({ text: 'CC', x: 520, y: 450, layer: 'PDF_Text_Landmarks' });
    rawLines.push({ layer: 'PDF_Blue_W0 (#0000ff)', pts: [{ x: 480, y: 450 }, { x: 510, y: 450 }] });

    const det = Road.detectSurveyRoadLayers({ suggestedScale: 1, raw: { lines: rawLines, texts: rawTexts, points: [] } });
    assert.ok(det && det.isSurvey);
    assert.deepStrictEqual(det.pick, ['PDF_Blue_W0 (#0000ff)']);
    assert.strictEqual(det.roadTypeByLayer['PDF_Blue_W0 (#0000ff)'], 'CC');
    assert.strictEqual(det.glCount, 12);
  });

  test('road: legend color inference + survey-only buildBase populates junctions and attaches GL', () => {
    const rawLines = [
      { layer: 'ROAD_MAG', pts: [{ x: 0, y: -1.5 }, { x: 80, y: -1.5 }] },
      { layer: 'ROAD_MAG', pts: [{ x: 0, y: 1.5 }, { x: 80, y: 1.5 }] },
      // Legend sample line next to BOE text
      { layer: 'ROAD_MAG', pts: [{ x: 300, y: 300 }, { x: 340, y: 300 }] }
    ];
    const rawTexts = [
      { text: 'LEGEND', x: 350, y: 340, layer: 'PDF_Text_Landmarks' },
      { text: 'BOE', x: 360, y: 300, layer: 'PDF_Text_Landmarks' },
      { text: '76.425', x: 1, y: 0.5, layer: 'Jn_Elevation' },
      { text: '76.890', x: 79, y: 0.5, layer: 'Jn_Elevation' }
    ];
    const ext = Road.extractRoadCenterlines(rawLines, rawTexts, { unitScale: 1 });
    assert.ok(ext.lines.some((l) => l.roadType === 'Kharanja'));
    const parsedSurvey = {
      layers: [{ name: 'SURVEY_CENTERLINE', lines: ext.lines.length, suggestedRole: 'pipe' }],
      raw: { lines: ext.lines, texts: rawTexts, points: [] }
    };
    const network = Dxf.buildNetworkFromDXF(parsedSurvey, { pipeLayers: ['SURVEY_CENTERLINE'], unitScale: 1 });
    for (const lk of network.links) lk.roadType = 'Kharanja';
    const base = Linker.buildBase({ parsed: parsedSurvey, network });
    assert.ok(base.lines.some((l) => l.roadType === 'Kharanja'));
    assert.ok(base.junctions.length >= 2, 'Expected survey junctions populated from network endpoints');
    assert.ok(base.stats.glFound >= 2, 'Expected GLs attached to survey junctions');
  });
};
