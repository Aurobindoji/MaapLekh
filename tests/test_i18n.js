'use strict';
// Every Hindi text of the page and scripts must come out with no Hindi letters in English mode.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I18n = require('../src/i18n.js');

const DEV = /[\u0900-\u097F]/;
// `...${expr}...` -> the literal with each ${...} replaced by a sample value (braces matched)
function render(tpl) {
  let out = '', i = 0;
  while (i < tpl.length) {
    if (tpl[i] === '$' && tpl[i + 1] === '{') {
      let d = 0, j = i + 1;
      for (; j < tpl.length; j++) { if (tpl[j] === '{') d++; else if (tpl[j] === '}' && --d === 0) break; }
      out += 'P-9'; i = j + 1;
    } else out += tpl[i++];
  }
  return out;
}
function texts() {
  const root = path.join(__dirname, '..');
  const out = new Set();
  const add = (s) => { s = s.replace(/\s+/g, ' ').trim(); if (s && DEV.test(s)) out.add(s); };
  for (const f of ['ui.js', 'ui_mb.js', 'ui_edit.js', 'ui_geo_map.js', 'ui_field.js', 'linker.js', 'mb.js', 'marks.js', 'kml_out.js', 'pin.js', 'geo.js', 'field.js', 'road_extract.js']) {
    const src = fs.readFileSync(path.join(root, 'src', f), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
    let m;
    while ((m = re.exec(src))) {
      const lit = m[1] ?? m[2] ?? m[3];
      if (!DEV.test(lit) || /addEventListener|function |=>/.test(lit)) continue;
      const s = (m[3] !== undefined ? render(lit) : lit).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'");
      for (const part of s.split(/<[^>]+>/)) add(part);
      s.replace(/(?:title|placeholder)="([^"$]*)"/g, (_, v) => add(v));
    }
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<div class="gscroll" data-lang="hi">[\s\S]*?<\/div>\s*<div class="gscroll" data-lang="en"/, '<div ');
  for (const part of html.split(/<[^>]+>/)) add(part);
  html.replace(/(?:placeholder|title)="([^"]*)"/g, (_, v) => add(v));
  return [...out];
}

module.exports = function (test) {
  test('i18n: every Hindi text of the page and scripts has English (no Hindi letters left)', () => {
    const left = [];
    for (const s of texts()) { const e = I18n.tr(s); if (DEV.test(e)) left.push(`${s}  =>  ${e}`); }
    assert.deepStrictEqual(left, []);
  });
  test('i18n: translating an English result again changes nothing (no endless re-translation on the page)', () => {
    for (const s of texts()) { const e = I18n.tr(s); assert.strictEqual(I18n.tr(e), e, s); }
  });
  test('i18n: templates keep the values and their order', () => {
    assert.strictEqual(I18n.tr('Line P-4 का 10.00 m पहले भी मापा जा चुका (MB 1/1) — दोहरा माप'), '10.00 m of line P-4 already measured (MB 1/1) — double measure');
    assert.strictEqual(I18n.tr('Junction J-3 (table) drawing में नहीं मिला'), 'Junction J-3 (table) not found in the drawing');
    assert.strictEqual(I18n.tr('  ठीक 7  '), '  OK 7  ');
    assert.strictEqual(I18n.tr('label से: 6 · junctions से: 2'), 'by label: 6 · by junctions: 2');
    assert.strictEqual(I18n.tr('P-23 J-14 150 mm'), 'P-23 J-14 150 mm');
    assert.strictEqual(I18n.t('ठीक'), 'ठीक'); // Hindi mode by default
  });
};
