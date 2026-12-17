'use strict';
// MaapLekh GPS calibration, mobile pack, field sync, and mobile PWA parity tests.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Geo = require('../src/geo.js');
const Field = require('../src/field.js');
const MB = require('../src/mb.js');
const KmlOut = require('../src/kml_out.js');

module.exports = function (test, near, ctx) {
  test('geo: parseLatLon parses comma, space, hemisphere strings and rejects invalid', () => {
    const a = Geo.parseLatLon('25.3176, 82.9739');
    assert.deepStrictEqual(a, { lat: 25.3176, lon: 82.9739 });
    const b = Geo.parseLatLon('25.3176°N 82.9739°E');
    assert.deepStrictEqual(b, { lat: 25.3176, lon: 82.9739 });
    const c = Geo.parseLatLon('12.5°S, 77.2°W');
    assert.deepStrictEqual(c, { lat: -12.5, lon: -77.2 });
    assert.strictEqual(Geo.parseLatLon('95.0, 82.0'), null);
    assert.strictEqual(Geo.parseLatLon('abc'), null);
  });

  test('geo: 2-point and 3-point Helmert calibration recovers scale, rotation, RMS and round-trips < 0.01 m', () => {
    const originLat = 25.3176, originLon = 82.9739;
    const mPerLat = 111319.49079327358;
    const mPerLon = mPerLat * Math.cos(originLat * Math.PI / 180);
    // True transform: rotation 30 deg, scale 1.02
    const ang = 30 * Math.PI / 180, sc = 1.02;
    const toLatLonTrue = (x, y) => {
      const E = sc * (x * Math.cos(ang) - y * Math.sin(ang)) + 120;
      const N = sc * (x * Math.sin(ang) + y * Math.cos(ang)) - 45;
      return { lat: originLat + N / mPerLat, lon: originLon + E / mPerLon };
    };
    const p1 = toLatLonTrue(0, 0), p2 = toLatLonTrue(200, 0), p3 = toLatLonTrue(100, 120);

    const fit2 = Geo.solveCalibration({
      mode: 'gcp',
      gcps: [
        { label: 'J-1', x: 0, y: 0, lat: p1.lat, lon: p1.lon },
        { label: 'J-2', x: 200, y: 0, lat: p2.lat, lon: p2.lon }
      ]
    });
    assert.ok(fit2.ok, fit2.error);
    near(fit2.scale, 1.02, 1e-4);
    near(fit2.rotationDeg, 30, 0.05);
    near(fit2.rmsM, 0, 1e-4);

    const fit3 = Geo.solveCalibration({
      mode: 'gcp',
      gcps: [
        { label: 'J-1', x: 0, y: 0, lat: p1.lat, lon: p1.lon },
        { label: 'J-2', x: 200, y: 0, lat: p2.lat, lon: p2.lon },
        { label: 'J-3', x: 100, y: 120, lat: p3.lat, lon: p3.lon }
      ]
    });
    assert.ok(fit3.ok, fit3.error);
    const ll = fit3.localToLatLon(150, 40);
    const back = fit3.latLonToLocal(ll.lat, ll.lon);
    near(back.x, 150, 1e-4);
    near(back.y, 40, 1e-4);
  });

  test('geo: rejects degenerate (< 2 or coincident) control points cleanly', () => {
    const f1 = Geo.solveCalibration({ mode: 'gcp', gcps: [{ label: 'J-1', x: 0, y: 0, lat: 25.3, lon: 82.9 }] });
    assert.strictEqual(f1.ok, false);
    const f2 = Geo.solveCalibration({
      mode: 'gcp',
      gcps: [
        { label: 'J-1', x: 10, y: 10, lat: 25.3, lon: 82.9 },
        { label: 'J-2', x: 10.1, y: 10.1, lat: 25.30001, lon: 82.90001 }
      ]
    });
    assert.strictEqual(f2.ok, false);
  });

  test('geo: WGS84 <-> UTM Zone 44N round-trips < 0.01 m', () => {
    const utm = Geo.latLonToUtm(25.3176, 82.9739);
    assert.strictEqual(utm.zone, 44);
    assert.strictEqual(utm.hemi, 'N');
    const back = Geo.utmToLatLon(utm.easting, utm.northing, utm.zone, utm.hemi);
    near(back.lat, 25.3176, 1e-7);
    near(back.lon, 82.9739, 1e-7);
    const cal = Geo.solveCalibration({ mode: 'utm', utmZone: 44, utmHemi: 'N' });
    assert.ok(cal.ok);
    const loc = cal.latLonToLocal(25.3176, 82.9739);
    const ll2 = cal.localToLatLon(loc.x, loc.y);
    near(ll2.lat, 25.3176, 1e-7);
    near(ll2.lon, 82.9739, 1e-7);
  });

  test('geo: nearestLines and nearestJunctions rank closest pipe and compute chainage accurately', async () => {
    const base = await ctx.base();
    const lines = Geo.nearestLines(base.lines, 125, 3, 3);
    assert.strictEqual(lines[0].no, 'P-3');
    near(lines[0].dist, 3, 1e-6);
    near(lines[0].chainage, 25, 1e-6);
    const jns = Geo.nearestJunctions(base.junctions.filter((j) => j.found), 102, 1, 2);
    assert.strictEqual(jns[0].no, 'J-2');
    near(jns[0].dist, Math.hypot(2, 1), 1e-6);
  });

  test('field: buildMobilePack and validateMobilePack produce compact calibrated pack with progress', async () => {
    const base = await ctx.base();
    const mbRes = MB.evaluate(base, [{ mb: '1', page: '1', item: '1', date: '2026-12-17', type: 'PIPE', line: 'P-1', chFrom: null, chTo: null, length: 60, bill: 'RA-1' }]);
    const geo = Geo.makeDemoGeo(base.junctions);
    const pack = Field.buildMobilePack({
      fileName: 'ward-15.dxf',
      unitScale: 1,
      base,
      mbRes,
      geo,
      fieldRecords: [{ id: 'f1', type: 'HSC', line: 'P-1', chainage: 20, x: 20, y: 0, count: 2 }]
    });
    assert.strictEqual(Field.validateMobilePack(pack).ok, true);
    assert.strictEqual(pack.lines.length, 6);
    assert.strictEqual(pack.existingProgress['P-1'].laidLen, 60);
    assert.strictEqual(pack.existingProgress['P-1'].hscCount, 2);
    assert.strictEqual(pack.existingField.length, 1);
  });

  test('field: mergeIntoProject converts PIPE/ROAD to MB, keeps HSC/VALVE/NOTE, deduplicates and respects locked bills', async () => {
    const base = await ctx.base();
    const siteGeo = Geo.makeDemoGeo(base.junctions);
    const fieldDoc = Field.buildFieldExport({
      projectName: 'ward-15',
      inspector: 'JE Amit',
      geo: siteGeo,
      records: [
        { id: 'r1', type: 'PIPE', line: 'p 01', length: 40, chFrom: 60, chTo: 100, bill: 'RA-2', date: '2026-12-17', gps: { lat: 25.31, lon: 82.97 }, photos: [{ dataUrl: 'data:image/jpeg;base64,AA==' }] },
        { id: 'r2', type: 'ROAD', line: 'P-1', length: 30, roadType: 'CC', width: 1.2, bill: 'RA-1', date: '2026-12-17' },
        { id: 'r3', type: 'HSC', line: 'P-3', chainage: 15, x: 115, y: 0, count: 3, consumer: 'House 12' },
        { id: 'r4', type: 'VALVE', line: 'P-3', chainage: 25, x: 125, y: 0, valveType: 'Sluice Valve', dia: 150 },
        { id: 'r5', type: 'NOTE', line: 'P-4', chainage: 50, x: 250, y: 0, remarks: 'Pipe shifted 1m' }
      ]
    });
    assert.strictEqual(Field.validateFieldExport(fieldDoc).ok, true);

    const existingEntries = [{ fieldId: 'r_old', line: 'P-2', length: 10 }];
    const res1 = Field.mergeIntoProject({
      existingEntries,
      lockedBills: ['RA-1'], // r2 belongs to RA-1 so must be skipped
      existingFieldRecords: [],
      existingGeo: null,
      fieldDoc
    });
    assert.strictEqual(res1.addedMb.length, 1);
    assert.strictEqual(res1.addedMb[0].line, 'P-1');
    assert.strictEqual(res1.skippedLocked, 1);
    assert.strictEqual(res1.counts.hsc, 1);
    assert.strictEqual(res1.counts.valve, 1);
    assert.strictEqual(res1.counts.note, 1);
    // r1 also carried photo+GPS so it is kept in addedField for photo/GPS review alongside r3,r4,r5
    assert.strictEqual(res1.addedField.length, 4);
    assert.ok(res1.updatedGeo);

    // Re-importing the same file deduplicates cleanly
    const res2 = Field.mergeIntoProject({
      existingEntries: existingEntries.concat(res1.addedMb),
      lockedBills: ['RA-1'],
      existingFieldRecords: res1.addedField,
      existingGeo: res1.updatedGeo,
      fieldDoc
    });
    assert.strictEqual(res2.addedMb.length, 0);
    assert.strictEqual(res2.addedField.length, 0);
    assert.strictEqual(res2.skippedDup, 4);
    assert.strictEqual(res2.skippedLocked, 1);
    assert.strictEqual(res2.updatedGeo, null);
  });

  test('mobile: mobile/lib copies match src/geom.js, src/geo.js, src/field.js byte-for-byte', () => {
    const root = path.join(__dirname, '..');
    for (const f of ['geom.js', 'geo.js', 'field.js']) {
      const a = fs.readFileSync(path.join(root, 'src', f));
      const b = fs.readFileSync(path.join(root, 'mobile', 'lib', f));
      assert.ok(a.equals(b), `mobile/lib/${f} out of sync with src/${f} (run node scripts/prepare-mobile.js)`);
    }
  });

  test('geo: parseLatLon handles Google Maps URLs and DMS strings', () => {
    const u1 = Geo.parseLatLon('https://www.google.com/maps/place/Test/@25.3100,82.9700,17z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d25.31765!4d82.97391');
    near(u1.lat, 25.31765, 1e-6);
    near(u1.lon, 82.97391, 1e-6);
    const u2 = Geo.parseLatLon('https://maps.google.com/?q=25.321,82.982');
    near(u2.lat, 25.321, 1e-6);
    near(u2.lon, 82.982, 1e-6);
    const u3 = Geo.parseLatLon('https://www.google.com/maps/@25.330,82.990,16z');
    near(u3.lat, 25.330, 1e-6);
    near(u3.lon, 82.990, 1e-6);
    const d1 = Geo.parseLatLon(`25°19'03.4"N 82°58'26.0"E`);
    near(d1.lat, 25 + 19 / 60 + 3.4 / 3600, 1e-6);
    near(d1.lon, 82 + 58 / 60 + 26.0 / 3600, 1e-6);
    const d2 = Geo.parseLatLon(`12°30.0'S, 77°15.0'W`);
    near(d2.lat, -12.5, 1e-6);
    near(d2.lon, -77.25, 1e-6);
  });

  test('geo: Web Mercator latLonToMerc <-> mercToLatLon round-trips cleanly', () => {
    for (const [lat, lon] of [[25.3176, 82.9739], [-33.8688, 151.2093], [0, 0]]) {
      const m = Geo.latLonToMerc(lat, lon);
      const back = Geo.mercToLatLon(m.mx, m.my);
      near(back.lat, lat, 1e-6);
      near(back.lon, lon, 1e-6);
    }
  });

  test('geo: parseKmlPlacemarks and autoMatchKmlPins extract pins and match Junction Nos', async () => {
    const base = await ctx.base();
    const kml = `<?xml version="1.0"?><kml><Document>
      <Placemark><name>j01</name><Point><coordinates>82.970,25.315,0</coordinates></Point></Placemark>
      <Placemark><name><![CDATA[J-5]]></name><Point><coordinates>82.975,25.318,0</coordinates></Point></Placemark>
      <Placemark><name>OHT Tank</name><Point><coordinates>82.972,25.316,0</coordinates></Point></Placemark>
    </Document></kml>`;
    const pins = Geo.parseKmlPlacemarks(kml);
    assert.strictEqual(pins.length, 3);
    const res = Geo.autoMatchKmlPins(pins, base);
    assert.strictEqual(res.matched.length, 2);
    assert.deepStrictEqual(res.matched.map((x) => x.label).sort(), ['J-1', 'J-5']);
    assert.strictEqual(res.unmatched.length, 1);
    assert.strictEqual(res.unmatched[0].name, 'OHT Tank');
  });

  test('geo: detectUtmCandidate and qualityWarnings flag narrow span, scale mismatch, and high RMS', async () => {
    const base = await ctx.base();
    assert.strictEqual(Geo.detectUtmCandidate(base).likely, false);
    const utmBase = {
      lines: [{ pts: [{ x: 698500, y: 2801200 }, { x: 698600, y: 2801250 }] }],
      junctions: []
    };
    assert.strictEqual(Geo.detectUtmCandidate(utmBase).likely, true);

    const originLat = 25.3176, originLon = 82.9739;
    const mLat = 111319.49079327358, mLon = mLat * Math.cos(originLat * Math.PI / 180);
    // 3 close points with a scale distortion (x2) and an outlier on the 3rd point
    const geoBad = {
      mode: 'gcp',
      gcps: [
        { label: 'J-1', x: 0, y: 0, lat: originLat, lon: originLon },
        { label: 'J-2', x: 5, y: 0, lat: originLat, lon: originLon + 10 / mLon },
        { label: 'J-3', x: 5, y: 5, lat: originLat + 25 / mLat, lon: originLon + 10 / mLon }
      ]
    };
    const fit = Geo.solveCalibration(geoBad);
    assert.ok(fit.ok);
    const warns = Geo.qualityWarnings(fit, geoBad, base);
    const codes = new Set(warns.map((w) => w.code));
    assert.ok(codes.has('narrow_span'));
    assert.ok(codes.has('scale_diff'));
    assert.ok(codes.has('high_rms'));
  });

  test('kml: KmlOut.write generates valid KML with design, laid, road, HSC, valves, junctions, and GCPs', async () => {
    const base = await ctx.base();
    const geo = Geo.makeDemoGeo(base.junctions, 25.3176, 82.9739);
    const mbRes = MB.evaluate(base, [
      { mb: '1', page: '1', item: '1', date: '2026-12-17', type: 'PIPE', line: 'P-1', chFrom: null, chTo: null, length: 60, bill: 'RA-1' },
      { mb: '1', page: '1', item: '2', date: '2026-12-17', type: 'ROAD', line: 'P-1', chFrom: 0, chTo: 30, length: 30, roadType: 'CC', width: 1.2, bill: 'RA-1' }
    ]);
    const fieldRecords = [
      { id: 'h1', type: 'HSC', line: 'P-1', chainage: 20, x: 20, y: 0, count: 2, consumer: 'House A' },
      { id: 'v1', type: 'VALVE', line: 'P-3', chainage: 25, x: 125, y: 0, valveType: 'Sluice Valve', dia: 150 },
      { id: 'n1', type: 'NOTE', line: 'P-4', chainage: 40, x: 240, y: 0, remarks: 'Bend shift' }
    ];
    const out = KmlOut.write({ base, mbRes, geo, fieldRecords, name: 'Test Ward' });
    assert.strictEqual(out.stats.lines, 6);
    assert.strictEqual(out.stats.laid, 1);
    assert.strictEqual(out.stats.road, 1);
    assert.strictEqual(out.stats.hsc, 1);
    assert.strictEqual(out.stats.valves, 1);
    assert.strictEqual(out.stats.notes, 1);
    assert.strictEqual(out.stats.junctions, 7);
    assert.strictEqual(out.stats.gcps, 2);
    assert.ok(out.kml.includes('<kml xmlns="http://www.opengis.net/kml/2.2">'));
    assert.ok(out.kml.includes('Design Pipe Lines'));
    assert.ok(out.kml.includes('Pipe Laid (MB)'));
    assert.ok(out.kml.includes('Road Restoration (MB)'));
    assert.ok(out.kml.includes('House Connections (HSC)'));
    assert.ok(out.kml.includes('House A'));
  });
};
