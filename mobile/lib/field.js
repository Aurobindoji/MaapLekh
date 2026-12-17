/**
 * MaapLekh — Mobile Field Pack builder, validation, and field-to-MB sync engine.
 * Bridges desktop base/MB state and offline mobile PWA / native Android app records.
 */
(function (root, factory) {
  const Tables = (root.ML && root.ML.Tables) || (typeof require === 'function' ? require('./tables.js') : null);
  const Geo = (root.ML && root.ML.Geo) || (typeof require === 'function' ? require('./geo.js') : null);
  const api = factory(Tables, Geo);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Field = api;
})(typeof self !== 'undefined' ? self : this, function (Tables, Geo) {
  'use strict';

  const TYPES = ['PIPE', 'ROAD', 'HSC', 'VALVE', 'NOTE'];
  const VALVE_TYPES = ['Sluice Valve', 'Air Valve', 'Scour Valve', 'Fire Hydrant', 'Chamber', 'Other'];
  const ROAD_TYPES = ['CC', 'Bitumen (BT)', 'Interlocking', 'WBM', 'Kharanja'];

  const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
  const norm = (v) => (Tables && Tables.normLabel ? Tables.normLabel(v) : String(v ?? '').trim());

  function newId() {
    return 'fld_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function buildMobilePack({ fileName, unitScale, base, mbRes, geo, fieldRecords }) {
    const lines = (base && Array.isArray(base.lines) ? base.lines : [])
      .filter((l) => l && Array.isArray(l.pts) && l.pts.length >= 2)
      .map((l) => ({
        no: l.no,
        from: l.from || '',
        to: l.to || '',
        dia: l.dia ?? null,
        material: l.material || '',
        designLen: r3(l.designLen),
        geomLen: r3(l.geomLen),
        pts: l.pts.map((p) => ({ x: r3(p.x), y: r3(p.y) }))
      }));

    const junctions = (base && Array.isArray(base.junctions) ? base.junctions : [])
      .filter((j) => j && j.found && Number.isFinite(j.x) && Number.isFinite(j.y))
      .map((j) => ({
        no: j.no,
        x: r3(j.x),
        y: r3(j.y),
        gl: j.gl ?? null
      }));

    const existingProgress = {};
    if (mbRes && mbRes.lines) {
      const iter = typeof mbRes.lines.values === 'function' ? mbRes.lines.values() : Object.values(mbRes.lines);
      for (const s of iter) {
        if (!s || !s.no) continue;
        existingProgress[s.no] = {
          laidLen: r3(s.laidLen) || 0,
          roadLen: r3(s.roadLen) || 0,
          laid: Array.isArray(s.laid) ? s.laid.map((iv) => [r3(iv[0]), r3(iv[1])]) : [],
          road: Array.isArray(s.road) ? s.road.map((iv) => [r3(iv[0]), r3(iv[1])]) : [],
          hscCount: 0
        };
      }
    }

    const existingField = [];
    for (const rec of fieldRecords || []) {
      if (!rec) continue;
      if (rec.type === 'HSC' && rec.line) {
        const cur = existingProgress[rec.line] || (existingProgress[rec.line] = { laidLen: 0, roadLen: 0, laid: [], road: [], hscCount: 0 });
        cur.hscCount += Number(rec.count) > 0 ? Number(rec.count) : 1;
      }
      if (rec.type === 'HSC' || rec.type === 'VALVE' || rec.type === 'NOTE') {
        existingField.push({
          id: rec.id,
          type: rec.type,
          line: rec.line || '',
          chainage: r3(rec.chainage),
          x: r3(rec.x),
          y: r3(rec.y),
          date: rec.date || '',
          consumer: rec.consumer || '',
          houseNo: rec.houseNo || '',
          count: rec.count ?? 1,
          valveType: rec.valveType || '',
          dia: rec.dia ?? null,
          remarks: rec.remarks || '',
          measuredBy: rec.measuredBy || ''
        });
      }
    }

    return {
      app: 'MaapLekh',
      kind: 'mobile-pack',
      version: 1,
      created: new Date().toISOString(),
      projectName: fileName || 'MaapLekh',
      unitScale: unitScale || 1,
      geo: geo || null,
      lines,
      junctions,
      existingProgress,
      existingField
    };
  }

  function validateMobilePack(doc) {
    if (!doc || typeof doc !== 'object') return { ok: false, error: 'खाली या अमान्य फ़ाइल' };
    if (doc.app !== 'MaapLekh' || doc.kind !== 'mobile-pack') {
      return { ok: false, error: 'यह MaapLekh की Mobile पैक फ़ाइल नहीं है' };
    }
    if (!Array.isArray(doc.lines) || !doc.lines.length) {
      return { ok: false, error: 'इस पैक में कोई जुड़ी हुई लाइन नहीं है' };
    }
    return { ok: true };
  }

  function buildFieldExport({ projectName, inspector, geo, records }) {
    return {
      app: 'MaapLekh',
      kind: 'field-records',
      version: 1,
      exportedAt: new Date().toISOString(),
      projectName: projectName || 'MaapLekh',
      inspector: inspector || '',
      geo: geo || null,
      records: Array.isArray(records) ? records : []
    };
  }

  function validateFieldExport(doc) {
    if (!doc || typeof doc !== 'object') return { ok: false, error: 'खाली या अमान्य फ़ाइल' };
    if (doc.app !== 'MaapLekh' || doc.kind !== 'field-records') {
      return { ok: false, error: 'यह MaapLekh फ़ील्ड डेटा फ़ाइल नहीं है' };
    }
    if (!Array.isArray(doc.records)) {
      return { ok: false, error: 'फ़ील्ड रिकॉर्ड सूची गायब है' };
    }
    return { ok: true };
  }

  function recordToMbEntry(rec) {
    const gpsTag = rec.gps && Number.isFinite(rec.gps.lat) && Number.isFinite(rec.gps.lon)
      ? `[GPS ${rec.gps.lat.toFixed(5)},${rec.gps.lon.toFixed(5)}]`
      : '';
    const remarks = [rec.remarks || '', gpsTag].filter(Boolean).join(' ').trim();
    return {
      mb: rec.mb || 'FIELD',
      page: rec.page || '',
      item: rec.item || '',
      date: rec.date || new Date().toISOString().slice(0, 10),
      type: rec.type,
      typeRaw: rec.type,
      line: norm(rec.line || ''),
      fromJn: norm(rec.fromJn || ''),
      toJn: norm(rec.toJn || ''),
      chFrom: rec.chFrom ?? null,
      chTo: rec.chTo ?? null,
      length: rec.length ?? null,
      dia: rec.dia ?? null,
      material: rec.material || '',
      roadType: rec.roadType || '',
      width: rec.width ?? null,
      bill: rec.bill || '',
      measuredBy: rec.measuredBy || '',
      checkedBy: '',
      remarks,
      fieldId: rec.id || '',
      source: 'mobile',
      row: null
    };
  }

  function mergeIntoProject({ existingEntries, lockedBills, existingFieldRecords, existingGeo, fieldDoc }) {
    const seenEntryIds = new Set((existingEntries || []).map((e) => e && e.fieldId).filter(Boolean));
    const seenFieldIds = new Set((existingFieldRecords || []).map((r) => r && r.id).filter(Boolean));
    const locked = new Set(lockedBills || []);

    const addedMb = [];
    const addedField = [];
    let skippedDup = 0;
    let skippedLocked = 0;
    const counts = { pipe: 0, road: 0, hsc: 0, valve: 0, note: 0 };

    for (const raw of (fieldDoc && fieldDoc.records) || []) {
      if (!raw || !raw.type) continue;
      const rec = Object.assign({}, raw, {
        id: raw.id || newId(),
        line: norm(raw.line || ''),
        fromJn: norm(raw.fromJn || ''),
        toJn: norm(raw.toJn || '')
      });

      if (rec.type === 'PIPE' || rec.type === 'ROAD') {
        if (seenEntryIds.has(rec.id)) { skippedDup++; continue; }
        if (rec.bill && locked.has(rec.bill)) { skippedLocked++; continue; }
        seenEntryIds.add(rec.id);
        addedMb.push(recordToMbEntry(rec));
        if (rec.type === 'PIPE') counts.pipe++; else counts.road++;
        if (((rec.photos && rec.photos.length) || rec.gps) && !seenFieldIds.has(rec.id)) {
          seenFieldIds.add(rec.id);
          addedField.push(rec);
        }
      } else if (rec.type === 'HSC' || rec.type === 'VALVE' || rec.type === 'NOTE') {
        if (seenFieldIds.has(rec.id)) { skippedDup++; continue; }
        seenFieldIds.add(rec.id);
        addedField.push(rec);
        if (rec.type === 'HSC') counts.hsc++;
        else if (rec.type === 'VALVE') counts.valve++;
        else counts.note++;
      }
    }

    let updatedGeo = null;
    if ((!existingGeo || existingGeo.mode === 'none') && fieldDoc && fieldDoc.geo && Geo && Geo.solveCalibration(fieldDoc.geo).ok) {
      updatedGeo = fieldDoc.geo;
    }

    return { addedMb, addedField, skippedDup, skippedLocked, updatedGeo, counts };
  }

  return {
    TYPES,
    VALVE_TYPES,
    ROAD_TYPES,
    newId,
    buildMobilePack,
    validateMobilePack,
    buildFieldExport,
    validateFieldExport,
    recordToMbEntry,
    mergeIntoProject
  };
});
