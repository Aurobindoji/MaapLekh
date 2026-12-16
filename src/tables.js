/**
 * MaapLekh — pipe table and junction table: read CSV / TSV (pasted from Excel) / .xlsx, find the header row,
 * recognise the columns (English and Hindi names) and give clean rows.
 */
(function (root, factory) {
  const Xlsx = (root.WL && root.WL.Xlsx) || (typeof require === 'function' ? require('../vendor/waterlite/src/io/xlsx_builder.js') : null);
  const api = factory(Xlsx);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.Tables = api;
})(typeof self !== 'undefined' ? self : this, function (Xlsx) {
  'use strict';

  // ---- Label normalising: "p 23", "P_023", "P-23" -> "P-23"; "J14" -> "J-14"; "MH-12-3" stays ----
  function normLabel(s) {
    if (s === null || s === undefined) return '';
    let t = String(s).trim().toUpperCase().replace(/\s+/g, ' ');
    if (!t) return '';
    const m = /^([A-Z]+)[\s_\-.]*0*(\d+)(.*)$/.exec(t);
    if (m) {
      const rest = m[3].replace(/^[\s_\-.]+(?=\d)/, '-').replace(/^\s+/, '').replace(/_/g, '-');
      return `${m[1]}-${m[2]}${rest}`;
    }
    if (/^\d+$/.test(t)) return String(Number(t));
    return t;
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(String(v));
    if (!m) return null;
    const n = Number(m[0].replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  // ---- Delimited text (CSV / TSV / semicolon) ----
  function parseDelimited(text) {
    text = String(text || '').replace(/^﻿/, '');
    const firstLines = text.split(/\r?\n/).slice(0, 10).join('\n');
    const counts = { '\t': (firstLines.match(/\t/g) || []).length, ',': (firstLines.match(/,/g) || []).length, ';': (firstLines.match(/;/g) || []).length };
    const sep = counts['\t'] > 0 ? '\t' : (counts[';'] > counts[','] ? ';' : ',');
    const rows = [];
    let row = [], cur = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
        } else cur += ch;
      } else if (ch === '"' && cur === '') inQ = true;
      else if (ch === sep) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur.trim()); cur = '';
        rows.push(row.some((c) => c !== '') ? row : []);
        row = [];
      } else cur += ch;
    }
    row.push(cur.trim());
    if (row.some((c) => c !== '')) rows.push(row);
    while (rows.length && !rows[rows.length - 1].length) rows.pop();
    return rows;
  }

  // ---- .xlsx: every sheet as rows of cell values (strings / numbers) ----
  function decodeXml(s) {
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&amp;/g, '&');
  }
  function colIndex(ref) {
    const m = /^([A-Z]+)/.exec(ref);
    let n = 0;
    for (const c of m[1]) n = n * 26 + (c.charCodeAt(0) - 64);
    return n - 1;
  }
  async function readXlsx(bytes) {
    const entries = await Xlsx.readZipEntriesAsync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const txt = (name) => (entries.has(name) ? Xlsx.decodeUtf8(entries.get(name)) : null);
    const shared = [];
    const ss = txt('xl/sharedStrings.xml');
    if (ss) {
      const reSi = /<si>([\s\S]*?)<\/si>/g;
      let m;
      while ((m = reSi.exec(ss))) {
        const parts = [];
        const reT = /<t[^>]*>([\s\S]*?)<\/t>/g;
        let t;
        while ((t = reT.exec(m[1]))) parts.push(decodeXml(t[1]));
        shared.push(parts.join(''));
      }
    }
    // Sheet names in workbook order
    const wb = txt('xl/workbook.xml') || '';
    const rels = txt('xl/_rels/workbook.xml.rels') || '';
    const relMap = new Map();
    rels.replace(/<Relationship\b[^>]*>/g, (tag) => {
      const id = /Id="([^"]+)"/.exec(tag), tg = /Target="([^"]+)"/.exec(tag);
      if (id && tg) relMap.set(id[1], tg[1].replace(/^\/?xl\//, '').replace(/^\//, ''));
      return tag;
    });
    const sheets = [];
    wb.replace(/<sheet\b[^>]*>/g, (tag) => {
      const nm = /name="([^"]*)"/.exec(tag), rid = /r:id="([^"]+)"/.exec(tag);
      if (nm && rid && relMap.has(rid[1])) sheets.push({ name: decodeXml(nm[1]), path: 'xl/' + relMap.get(rid[1]) });
      return tag;
    });
    if (!sheets.length) {
      for (const k of entries.keys()) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(k)) sheets.push({ name: k.replace(/^.*\//, '').replace('.xml', ''), path: k });
    }
    const out = [];
    for (const sh of sheets) {
      const xml = txt(sh.path);
      if (!xml) continue;
      const rows = [];
      const reRow = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
      let r;
      while ((r = reRow.exec(xml))) {
        const row = [];
        const rn = /\br="(\d+)"/.exec(r[0].slice(0, r[0].indexOf('>')));
        if (rn) while (rows.length < Number(rn[1]) - 1) rows.push([]);
        const reC = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let c;
        while ((c = reC.exec(r[1]))) {
          const attrs = c[1], body = c[2] || '';
          const ref = /r="([A-Z]+)\d+"/.exec(attrs);
          const type = (/t="([^"]+)"/.exec(attrs) || [])[1];
          const idx = ref ? colIndex(ref[1]) : row.length;
          let val = '';
          if (type === 'inlineStr') {
            const parts = [];
            body.replace(/<t[^>]*>([\s\S]*?)<\/t>/g, (_, x) => { parts.push(decodeXml(x)); return _; });
            val = parts.join('');
          } else {
            const v = /<v>([\s\S]*?)<\/v>/.exec(body);
            if (v) {
              if (type === 's') val = shared[Number(v[1])] ?? '';
              else if (type === 'str' || type === 'e') val = decodeXml(v[1]);
              else if (type === 'b') val = v[1] === '1' ? 'TRUE' : 'FALSE';
              else { const n = Number(v[1]); val = Number.isFinite(n) ? n : v[1]; }
            }
          }
          while (row.length < idx) row.push('');
          row[idx] = val;
        }
        rows.push(row.some((x) => x !== '' && x !== null) ? row : []);
      }
      out.push({ name: sh.name, rows });
    }
    return out;
  }

  // ---- Column recognition ----
  const COLS = {
    label: [/^label$/i, /^(pipe|line|link)\s*(label|no\.?|number)$/i, /^(pipe|line|link)?\s*(no\.?|number|name)$/i, /^(pipe|line|link)?\s*id$/i, /^(pipe|line)\s*(no|id|label)/i, /लाइन|पाइप\s*(सं|न)/],
    from: [/^(start|from|up(stream)?|u\/s)\s*(node|jn|junction)?/i, /^node\s*1$/i, /^(से|प्रारंभ)/],
    to: [/^(stop|end|to|down(stream)?|d\/s)\s*(node|jn|junction)?/i, /^node\s*2$/i, /^(तक|अंत)/],
    length: [/^(length|len|l)\b/i, /^scaled\s*length/i, /लंबाई|लम्बाई/],
    dia: [/^(dia|diameter|size|dn|nominal)/i, /व्यास/],
    material: [/^(material|pipe\s*material|mat|type|class)/i, /सामग्री/],
    jlabel: [/^label$/i, /^(junction|node|jn|mh|manhole)\s*(label|no\.?|number)$/i, /^(junction|node|jn|mh|manhole)?\s*(no\.?|number|name)$/i, /^(junction|node|jn|mh|manhole)?\s*id$/i, /जंक्शन/],
    x: [/^(x|easting|east|x\s*\(m\)|x[-\s]?coord)/i, /^ईस्टिंग/],
    y: [/^(y|northing|north|y\s*\(m\)|y[-\s]?coord)/i, /^नॉर्थिंग/],
    gl: [/^(elevation|elev|gl|g\.l\.?|ground\s*level|rl|r\.l\.?)/i, /भू.?तल/]
  };

  function cleanHeader(h) { return String(h ?? '').replace(/\s+/g, ' ').trim(); }

  function findCol(headers, patterns, taken) {
    for (const re of patterns) {
      for (let i = 0; i < headers.length; i++) {
        if (taken.has(i)) continue;
        if (re.test(cleanHeader(headers[i]))) return i;
      }
    }
    return -1;
  }

  // Picks the header row among the first 15 rows and maps columns. Returns null when nothing fits.
  function detect(rows) {
    let best = null;
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const headers = rows[h].map(cleanHeader);
      // Pipe table?
      {
        const taken = new Set();
        const cols = {};
        for (const k of ['from', 'to', 'length', 'dia', 'material']) {
          const i = findCol(headers, COLS[k], taken);
          if (i >= 0) { cols[k] = i; taken.add(i); }
        }
        const li = findCol(headers, COLS.label, taken);
        if (li >= 0) cols.label = li;
        if (cols.from !== undefined && cols.to !== undefined) {
          const score = Object.keys(cols).length + 2;
          if (!best || score > best.score) best = { kind: 'pipe', headerRow: h, cols, score };
        }
      }
      // Junction table?
      {
        const taken = new Set();
        const cols = {};
        for (const k of ['x', 'y', 'gl']) {
          const i = findCol(headers, COLS[k], taken);
          if (i >= 0) { cols[k] = i; taken.add(i); }
        }
        const li = findCol(headers, COLS.jlabel, taken);
        if (li >= 0) cols.label = li;
        if (cols.label !== undefined && (cols.x !== undefined && cols.y !== undefined)) {
          const score = Object.keys(cols).length + 1;
          if (!best || score > best.score) best = { kind: 'junction', headerRow: h, cols, score };
        } else if (cols.label !== undefined && cols.gl !== undefined && !best) {
          best = { kind: 'junction', headerRow: h, cols, score: 2 };
        }
      }
    }
    if (best) best.headers = rows[best.headerRow].map(cleanHeader);
    return best;
  }

  // rows + detection -> clean objects. Rows without a label (pipes: also without from/to) are skipped.
  function toPipes(rows, det) {
    const c = det.cols, out = [];
    for (let r = det.headerRow + 1; r < rows.length; r++) {
      const row = rows[r];
      const get = (k) => (c[k] === undefined ? '' : row[c[k]]);
      const from = normLabel(get('from')), to = normLabel(get('to'));
      let no = normLabel(get('label'));
      if (!from || !to) continue;
      if (!no) no = `${from}~${to}`;
      out.push({ no, from, to, length: num(get('length')), dia: num(get('dia')), material: String(get('material') ?? '').trim(), row: r + 1 });
    }
    return out;
  }

  function toJunctions(rows, det) {
    const c = det.cols, out = [];
    for (let r = det.headerRow + 1; r < rows.length; r++) {
      const row = rows[r];
      const get = (k) => (c[k] === undefined ? '' : row[c[k]]);
      const no = normLabel(get('label'));
      if (!no) continue;
      out.push({ no, x: num(get('x')), y: num(get('y')), gl: num(get('gl')), row: r + 1 });
    }
    return out;
  }

  // One call for a file's text or bytes: returns [{ sheet, kind, det, items }]
  async function readTableFile(name, data) {
    const isX = /\.xlsx$/i.test(name);
    const sheets = isX ? await readXlsx(data) : [{ name: name, rows: parseDelimited(typeof data === 'string' ? data : Xlsx.decodeUtf8(new Uint8Array(data))) }];
    const out = [];
    for (const sh of sheets) {
      const det = detect(sh.rows);
      if (!det) continue;
      const items = det.kind === 'pipe' ? toPipes(sh.rows, det) : toJunctions(sh.rows, det);
      if (items.length) out.push({ sheet: sh.name, kind: det.kind, det, items });
    }
    return out;
  }

  // Export finalized base pipe & junction tables to a 2-sheet .xlsx workbook (round-trip readable by readTableFile).
  function exportBaseXlsx(base, tr) {
    const t = typeof tr === 'function' ? tr : (s) => s;
    const safe = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v ?? '');
    const r2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '' : +v.toFixed(2));
    const pHead = { cells: ['Label', 'Start Node', 'Stop Node', 'Length (m)', 'Drawing Length (m)', 'Diameter (mm)', 'Material', 'Status', 'Checked', 'Matched By', 'Notes'], style: 1 };
    const pRows = [pHead].concat((base.lines || []).map((l) => [
      l.no, l.from || '', l.to || '',
      r2(l.designLen !== null && l.designLen !== undefined ? l.designLen : l.geomLen),
      r2(l.geomLen), l.dia ?? '', l.material || '', l.status || '',
      l.checked ? 'Yes' : '', t(l.match || ''), t((l.notes || []).join('; '))
    ].map(safe)));
    const jHead = { cells: ['Label', 'X (m)', 'Y (m)', 'Elevation (m)', 'Source', 'Checked', 'Status', 'Notes'], style: 1 };
    const jRows = [jHead].concat((base.junctions || []).map((j) => {
      const st = !j.found ? 'error' : (j.mid || j.suspect ? 'warn' : 'ok');
      const note = j.mid
        ? t('Line ' + j.midLine + ' के बीच में — जोड़ पर नहीं')
        : j.suspect
          ? t('शायद pipe के बीच में (' + (j.suspectWith || []).join(' और ') + ' यहाँ मिलती हैं)')
          : j.loose
            ? t('किसी line के सिरे पर नहीं')
            : '';
      return [j.no, r2(j.x), r2(j.y), r2(j.gl), t(j.source || ''), j.checked ? 'Yes' : '', st, note].map(safe);
    }));
    return Xlsx.buildWorkbook([
      { name: 'Pipe Table', colWidths: [14, 14, 14, 14, 18, 15, 12, 10, 10, 12, 36], rows: pRows },
      { name: 'Junction Table', colWidths: [14, 14, 14, 15, 12, 10, 10, 36], rows: jRows }
    ]);
  }

  return { normLabel, num, parseDelimited, readXlsx, detect, toPipes, toJunctions, readTableFile, exportBaseXlsx };
});
