/* MaapLekh — page part for पड़ाव 2 (माप पुस्तिका entries). Uses window.MLUI from ui.js. */
(function () {
  'use strict';
  const UI = window.MLUI, ML = window.ML, WL = window.WL;
  const { S, esc, f2 } = UI;
  const $ = (id) => document.getElementById(id);
  const FIELDS = ['mb', 'page', 'item', 'date', 'type', 'bill', 'line', 'fromJn', 'toJn', 'chFrom', 'chTo', 'length', 'dia', 'roadType', 'width', 'measuredBy', 'checkedBy', 'remarks'];
  const NUMS = new Set(['chFrom', 'chTo', 'length', 'dia', 'width']);
  const LABELS = new Set(['line', 'fromJn', 'toJn']);

  const TT = (x) => ML.I18n.t(x);
  const trCell = (c) => (typeof c === 'string' ? TT(c) : c);
  const xl = (sheets) => WL.Xlsx.buildWorkbook(sheets.map((sh) => Object.assign({}, sh, { name: TT(sh.name), rows: sh.rows.map((r) => (Array.isArray(r) ? r.map(trCell) : Object.assign({}, r, { cells: r.cells.map(trCell) }))) })));
  const M = { entries: [], lockedBills: [], res: null, sel: null, editing: null, tab: 'entries', pin: null, audit: [], pinOk: false, pinFails: 0, pinBlockUntil: 0 };

  // ---------------- PIN for locked bills ----------------
  function askPin(title, note) {
    return new Promise((resolve) => {
      const dlg = $('pinDlg'), inp = $('pinInput');
      $('pinTitle').textContent = title; $('pinNote').textContent = note || ''; $('pinMsg').textContent = '';
      inp.value = ''; dlg.hidden = false; setTimeout(() => inp.focus(), 30);
      const done = (v) => { dlg.hidden = true; $('pinOk').onclick = $('pinCancel').onclick = inp.onkeydown = null; resolve(v); };
      $('pinOk').onclick = () => { if (!ML.Pin.valid(inp.value)) { $('pinMsg').textContent = 'ठीक 4 अंक लिखें'; inp.focus(); return; } done(inp.value); };
      $('pinCancel').onclick = () => done(null);
      inp.onkeydown = (ev) => { if (ev.key === 'Enter') $('pinOk').onclick(); if (ev.key === 'Escape') done(null); };
    });
  }
  async function setPinFlow(why) {
    const a = await askPin('नया PIN बनाएँ', `${why || ''} Lock किए बिलों को बदलने के लिए यह 4 अंकों का PIN लगेगा। इसे याद रखें — भूलने पर वापस नहीं मिलता।`);
    if (a === null) return false;
    const b = await askPin('PIN फिर से लिखें', 'पक्का करने के लिए वही PIN दोबारा।');
    if (b === null) return false;
    if (a !== b) { UI.toast('दोनों PIN अलग थे — PIN नहीं बना', true); return false; }
    M.pin = ML.Pin.make(a);
    UI.setDirty(true);
    M.audit.push({ at: new Date().toISOString(), action: 'PIN बनाया / बदला' });
    UI.toast('PIN बन गया');
    return true;
  }
  async function verifyPin(title) {
    if (!M.pin) return setPinFlow('पहले PIN बनाना होगा।');
    const wait = Math.ceil((M.pinBlockUntil - Date.now()) / 1000);
    if (wait > 0) { UI.toast(`बहुत बार गलत PIN — ${wait} सेकंड बाद फिर कोशिश करें`, true); return false; }
    const pin = await askPin(title, 'Lock किए बिल की entries बदलने के लिए PIN।');
    if (pin === null) return false;
    if (ML.Pin.check(pin, M.pin)) { M.pinFails = 0; return true; }
    M.pinFails++;
    const b = ML.Pin.backoff(M.pinFails);
    if (b) M.pinBlockUntil = Date.now() + b * 1000;
    M.audit.push({ at: new Date().toISOString(), action: 'गलत PIN' });
    UI.toast(b ? `गलत PIN — ${b} सेकंड तक रुकें` : 'गलत PIN', true);
    return false;
  }
  const summary = (e) => e ? `${[e.mb, e.page, e.item].filter(Boolean).join('/')} ${e.type || ''} ${e.line || (e.fromJn + '→' + e.toJn)} ${e.chFrom !== null && e.chFrom !== undefined ? e.chFrom + '–' + e.chTo + ' m ' : ''}${e.length ?? ''}${e.length !== null && e.length !== undefined ? ' m' : ''}${e.width ? ' ×' + e.width : ''} ${e.bill || ''}`.replace(/\s+/g, ' ').trim() : '';
  function logPin(action, bill, before, after) { M.audit.push({ at: new Date().toISOString(), action, bill, before: summary(before), after: summary(after) }); }

  // ---------------- mode switch ----------------
  function setMode(mode) {
    S.mode = mode;
    $('modeBase').classList.toggle('on', mode === 'base');
    $('modeMb').classList.toggle('on', mode === 'mb');
    $('stageBase').hidden = mode !== 'base';
    $('stageMb').hidden = mode !== 'mb';
    $('legendBase').hidden = mode !== 'base';
    $('legendMb').hidden = mode !== 'mb';
    if (mode === 'mb') refresh(); else UI.draw();
  }
  $('modeBase').addEventListener('click', () => setMode('base'));
  $('modeMb').addEventListener('click', () => setMode('mb'));

  // ---------------- evaluation ----------------
  function recompute() {
    M.res = S.base && M.entries.length ? ML.MB.evaluate(S.base, M.entries, { overTolPct: Number($('mbTol').value) || 3 }) : null;
  }
  function refresh() {
    renderBaseInfo();
    recompute();
    renderStats(); renderTables(); fillLists(); renderOutBills();
    UI.draw();
  }
  $('mbTol').addEventListener('change', refresh);

  function renderBaseInfo() {
    const b = S.base;
    if (!b) { $('mbBaseInfo').innerHTML = 'पहले "1 · Base" में drawing जोड़ें, या "Base खोलें" से सहेजी base / project खोलें।'; return; }
    const linked = b.lines.filter((l) => l.pts).length;
    $('mbBaseInfo').innerHTML = `<b>${esc(S.fileName)}</b> — ${linked} lines, ${b.junctions.filter((j) => j.found).length} junctions` +
      (b.locked ? ' · <span class="chip ok">lock</span>' : ' · <span class="chip warn">lock नहीं</span> <span class="muted">(base बदलने पर MB की जगहें बदल सकती हैं — पहले lock करें)</span>');
  }

  function renderStats() {
    const r = M.res;
    const hasField = !!(S.fieldRecords && S.fieldRecords.length);
    $('mbResult').hidden = !M.entries.length && !hasField; $('mbSaveBox').hidden = !M.entries.length && !hasField;
    if (!r) { $('mbStats').innerHTML = M.entries.length ? '' : '<span class="muted">अभी कोई entry नहीं।</span>'; return; }
    const st = r.stats;
    $('mbStats').innerHTML = `<span class="chip ok">ठीक ${st.ok}</span><span class="chip warn">चेतावनी ${st.warn}</span><span class="chip err">गलत ${st.error}</span>` +
      `<span class="chip">बिछी ${(st.laid / 1000).toFixed(3)} / ${(st.design / 1000).toFixed(3)} km (${st.design ? (100 * st.laid / st.design).toFixed(1) : 0} %)</span>` +
      `<span class="chip">सड़क ${st.road.toFixed(1)} m · ${st.roadArea.toFixed(1)} m²</span>`;
  }

  // ---------------- tables ----------------
  document.querySelectorAll('[data-mtab]').forEach((b) => b.addEventListener('click', () => {
    M.tab = b.dataset.mtab;
    document.querySelectorAll('[data-mtab]').forEach((x) => x.classList.toggle('on', x === b));
    $('mbTabEntries').hidden = M.tab !== 'entries'; $('mbTabLines').hidden = M.tab !== 'lines'; $('mbTabBills').hidden = M.tab !== 'bills';
    if ($('mbTabField')) $('mbTabField').hidden = M.tab !== 'field';
  }));
  $('mbSearch').addEventListener('input', renderTables);
  $('mbFilter').addEventListener('change', renderTables);

  const refOf = (e) => [e.mb, e.page, e.item].filter((x) => x !== '' && x !== null && x !== undefined).join('/');
  const where = (e) => e.line ? e.line + (e.fromJn ? ` (${e.fromJn} से)` : '') : `${e.fromJn || '?'} → ${e.toJn || '?'}`;
  function renderTables() {
    const r = M.res;
    if (!r) { $('mbTabEntries').innerHTML = ''; $('mbTabLines').innerHTML = ''; $('mbTabBills').innerHTML = ''; return; }
    const q = ($('mbSearch').value || '').trim().toUpperCase();
    const f = $('mbFilter').value;
    const locked = new Set(M.lockedBills);
    const hit = (e) => !q || [e.line, e.fromJn, e.toJn, e.bill, 'MB ' + e.mb, refOf(e), e.roadType].some((x) => String(x || '').toUpperCase().includes(q)) || (e.path || []).some((x) => x.toUpperCase() === q);
    const rows = r.entries.filter((e) => (!f || e.status === f) && hit(e));
    $('mbCount').textContent = `(${r.entries.length})`;
    $('mbTabEntries').innerHTML = `<table><thead><tr><th></th><th>MB/पृष्ठ/मद</th><th>दिनांक</th><th>प्रकार</th><th>Line / Jn</th><th>Ch से–तक</th><th>लंबाई</th><th>Dia</th><th>सड़क</th><th>बिल</th><th>जाँच</th></tr></thead><tbody>` +
      rows.slice(0, 3000).map((e) => `<tr data-i="${e.idx}" class="${e.idx === M.sel ? 'sel' : ''} ${locked.has(e.bill) ? 'locked' : ''}"><td><span class="dot ${e.status}"></span></td><td>${esc(refOf(e))}</td><td>${esc(e.date)}</td><td>${e.type === 'ROAD' ? 'सड़क' : e.type === 'PIPE' ? 'pipe' : esc(e.typeRaw || '?')}</td><td>${esc(where(e))}</td>` +
        `<td class="num">${e.chFrom !== null && e.chFrom !== undefined ? f2(e.chFrom) + '–' + f2(e.chTo) : ''}</td><td class="num">${f2(e.measured ?? e.length)}</td><td class="num">${esc(e.dia ?? '')}</td>` +
        `<td>${e.type === 'ROAD' ? esc([e.roadType, e.width ? e.width + ' m' : ''].filter(Boolean).join(', ')) : ''}</td><td>${esc(e.bill)}${locked.has(e.bill) ? ' 🔒' : ''}</td>` +
        `<td class="msg">${e.msgs.map((m) => `<div class="${m.level}">${esc(m.msg)}</div>`).join('')}</td></tr>`).join('') + `</tbody></table>`;
    const ls = [...r.lines.values()].filter((s) => s.laidLen > 0 || s.roadLen > 0 || !q).filter((s) => !q || s.no.toUpperCase().includes(q));
    ls.sort((a, b) => b.pct - a.pct || a.no.localeCompare(b.no, undefined, { numeric: true }));
    $('mbTabLines').innerHTML = `<table><thead><tr><th>Line</th><th>From</th><th>To</th><th>Dia</th><th>Design m</th><th>बिछी m</th><th>शेष m</th><th>%</th><th>मापी (भुगतान) m</th><th>सड़क m</th><th>सड़क m²</th></tr></thead><tbody>` +
      ls.slice(0, 3000).map((s) => `<tr data-line="${esc(s.no)}"><td>${esc(s.no)}</td><td>${esc(s.from)}</td><td>${esc(s.to)}</td><td class="num">${esc(s.dia ?? '')}</td><td class="num">${f2(s.len)}</td><td class="num">${f2(s.laidLen)}</td><td class="num">${f2(s.balance)}</td>` +
        `<td><div class="bar" title="${s.pct.toFixed(1)} %"><i style="width:${s.pct.toFixed(1)}%"></i></div></td><td class="num" style="${s.over ? 'color:#dc2626;font-weight:600' : ''}">${f2(s.pipePaid)}</td><td class="num">${f2(s.roadLen)}</td><td class="num">${f2(s.roadArea)}</td></tr>`).join('') + `</tbody></table>`;
    $('mbTabBills').innerHTML = `<table><thead><tr><th>RA Bill</th><th>Entries</th><th>Pipe (Dia: m)</th><th>सड़क (प्रकार: m, m²)</th><th>Lock</th></tr></thead><tbody>` +
      ML.MB.billOrder(r.bills.map((b) => b.bill)).map((nm) => r.bills.find((b) => b.bill === nm)).map((b) => `<tr><td>${esc(b.bill)}${b.bill === ML.MB.NOBILL ? '' : `<div class="row wrap" style="margin:4px 0 0"><button class="btn small" data-pack="xlsx" data-bill="${esc(b.bill)}">Abstract</button><button class="btn small" data-pack="pdf" data-bill="${esc(b.bill)}">Drawing</button></div>`}</td><td class="num">${b.entries}</td><td class="note" style="color:inherit">${Object.entries(b.pipeByDia).map(([d, m]) => `${d === '?' ? 'Dia नहीं दिया' : esc(d)}: ${f2(m)}`).join('<br>')}</td>` +
        `<td class="note" style="color:inherit">${Object.entries(b.roadByType).map(([t, v]) => `${esc(t)}: ${f2(v.len)} m, ${f2(v.area)} m²`).join('<br>')}</td>` +
        `<td>${b.bill === '(बिल नहीं)' ? '' : `<input type="checkbox" data-lock="${esc(b.bill)}" ${locked.has(b.bill) ? 'checked' : ''}>`}</td></tr>`).join('') + `</tbody></table>` +
      `<div class="muted" style="padding:6px">Lock किए बिल की entries बदलने, हटाने या उनमें जोड़ने और lock हटाने के लिए 4 अंकों का PIN लगता है।
        <button class="btn small" data-pinact="change">${M.pin ? 'PIN बदलें' : 'PIN बनाएँ'}</button></div>` +
      (M.audit.length ? `<details style="padding:0 6px 6px"><summary>PIN / lock का ब्योरा (${M.audit.length})</summary><table><tbody>` +
        M.audit.slice().reverse().slice(0, 200).map((a) => `<tr><td>${esc(a.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(a.action)}</td><td>${esc(a.bill || '')}</td><td class="note">${esc([a.before, a.after].filter(Boolean).join(' → '))}</td></tr>`).join('') + `</tbody></table></details>` : '');
  }
  $('mbTabEntries').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-i]'); if (!tr) return;
    selectEntry(Number(tr.dataset.i), true);
  });
  $('mbTabEntries').addEventListener('dblclick', (ev) => {
    const tr = ev.target.closest('tr[data-i]'); if (!tr) return;
    openForm(Number(tr.dataset.i));
  });
  $('mbTabLines').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-line]'); if (!tr) return;
    const l = S.base.lines.find((x) => x.no === tr.dataset.line);
    if (l && l.pts) { const xs = l.pts.map((p) => p.x), ys = l.pts.map((p) => p.y); UI.fitBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 0.4); }
  });
  $('mbTabBills').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-pinact]'); if (!b) return;
    if (M.pin && !(await verifyPin('पुराना PIN'))) return;
    if (await setPinFlow('')) renderTables();
  });
  $('mbTabBills').addEventListener('change', async (ev) => {
    const b = ev.target.dataset && ev.target.dataset.lock;
    if (!b) return;
    const box = ev.target, set = new Set(M.lockedBills);
    if (box.checked) {
      if (!M.pin && !(await setPinFlow(`${b} lock करने से पहले PIN बनाएँ।`))) { box.checked = false; return; }
      set.add(b); logPin('lock', b); UI.toast(`${b} lock हुआ`);
    } else {
      if (!(await verifyPin(`${b} का lock हटाने के लिए PIN`))) { box.checked = true; return; }
      set.delete(b); logPin('lock हटाया', b); UI.toast(`${b} का lock हटाया`);
    }
    M.lockedBills = [...set];
    UI.setDirty(true);
    renderTables();
  });

  function selectEntry(i, zoom) {
    M.sel = i;
    renderTables();
    const e = M.res && M.res.entries[i];
    if (zoom && e && e.pieces.length) {
      const pts = e.pieces.flatMap((pc) => piecePts(pc) || []);
      if (pts.length) UI.fitBox(Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y)), 0.6);
    }
    UI.draw();
  }

  // ---------------- form ----------------
  function fillLists() {
    if (!S.base) return;
    $('mbLines').innerHTML = S.base.lines.filter((l) => l.pts).slice(0, 5000).map((l) => `<option value="${esc(l.no)}">`).join('');
    $('mbJns').innerHTML = S.base.junctions.filter((j) => j.found).slice(0, 5000).map((j) => `<option value="${esc(j.no)}">`).join('');
    $('mbBills').innerHTML = [...new Set(M.entries.map((e) => e.bill).filter(Boolean))].map((b) => `<option value="${esc(b)}">`).join('');
  }
  const field = (k) => document.querySelector(`#mbForm [data-f="${k}"]`);
  async function openForm(i) {
    if (!S.base) { UI.toast('पहले base चाहिए', true); return; }
    const e = i === null ? null : M.entries[i];
    M.pinOk = false;
    if (e && M.lockedBills.includes(e.bill)) {
      if (!(await verifyPin(`${e.bill} lock है — बदलने के लिए PIN`))) return;
      M.pinOk = true;
    }
    M.editing = i;
    const last = M.entries[M.entries.length - 1] || {};
    const v = e || { mb: last.mb || '', page: last.page || '', date: last.date || new Date().toISOString().slice(0, 10), type: 'PIPE', bill: last.bill || '' };
    for (const k of FIELDS) { const el = field(k); el.value = v[k] === null || v[k] === undefined ? '' : v[k]; }
    if (!e && last.item && /^\d+$/.test(last.item)) field('item').value = String(Number(last.item) + 1);
    $('mbFormTitle').textContent = (e ? `Entry बदलें (${refOf(e) || 'पंक्ति ' + (i + 1)})` : 'नई entry') + (M.pinOk ? ' 🔓 PIN से' : '');
    $('mbDelete').hidden = !e;
    showRoad();
    $('mbForm').hidden = false;
    $('mbForm').scrollIntoView({ block: 'nearest' });
  }
  function showRoad() { document.querySelectorAll('#mbForm .road').forEach((x) => { x.style.opacity = field('type').value === 'ROAD' ? 1 : 0.45; }); }
  field('type').addEventListener('change', showRoad);
  $('mbNew').addEventListener('click', () => openForm(null));
  $('mbCancel').addEventListener('click', () => { $('mbForm').hidden = true; M.editing = null; M.pinOk = false; });
  $('mbSave').addEventListener('click', async () => {
    const e = {};
    for (const k of FIELDS) {
      const raw = field(k).value;
      e[k] = NUMS.has(k) ? (raw === '' ? null : Number(raw)) : LABELS.has(k) ? ML.Tables.normLabel(raw) : String(raw).trim();
    }
    e.typeRaw = e.type;
    if (!e.line && !(e.fromJn && e.toJn)) { UI.toast('Line No, या From Jn और To Jn दोनों दें', true); return; }
    if (e.length === null && (e.chFrom === null || e.chTo === null) && e.line) { UI.toast('लंबाई या chainage (से और तक) दें', true); return; }
    const old = M.editing === null ? null : M.entries[M.editing];
    const touchesLock = M.lockedBills.includes(e.bill) || (old && M.lockedBills.includes(old.bill));
    if (touchesLock && !M.pinOk) {
      if (!(await verifyPin(`${M.lockedBills.includes(e.bill) ? e.bill : old.bill} lock है — इसमें entry के लिए PIN`))) return;
      M.pinOk = true;
    }
    e.row = old ? old.row : null;
    if (touchesLock) logPin(old ? 'entry बदली' : 'entry जोड़ी', M.lockedBills.includes(e.bill) ? e.bill : old.bill, old, e);
    if (M.editing === null) M.entries.push(e); else M.entries[M.editing] = e;
    const idx = M.editing === null ? M.entries.length - 1 : M.editing;
    $('mbForm').hidden = true; M.editing = null; M.pinOk = false;
    UI.setDirty(true);
    refresh();
    selectEntry(idx, true);
    const got = M.res.entries[idx];
    UI.toast(got.status === 'ok' ? 'Entry सहेजी' : `Entry सहेजी — ${got.msgs[0].msg}`, got.status === 'error');
  });
  $('mbDelete').addEventListener('click', async () => {
    const i = M.editing;
    if (i === null || !confirm('यह entry हटाएँ?')) return;
    const old = M.entries[i];
    if (M.lockedBills.includes(old.bill)) {
      if (!M.pinOk && !(await verifyPin(`${old.bill} lock है — हटाने के लिए PIN`))) return;
      logPin('entry हटाई', old.bill, old, null);
    }
    M.entries.splice(i, 1);
    UI.setDirty(true);
    $('mbForm').hidden = true; M.editing = null; M.sel = null; M.pinOk = false;
    refresh();
  });

  // ---------------- import / template / export ----------------
  $('mbFile').addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    if (!S.base) { UI.toast('पहले base चाहिए', true); return; }
    await UI.busy(async () => {
      const data = /\.xlsx$/i.test(f.name) ? new Uint8Array(await f.arrayBuffer()) : await f.text();
      const found = await ML.MB.readMbFile(f.name, data);
      if (!found.length) { UI.toast('MB की तालिका नहीं पहचानी — template के शीर्षक इस्तेमाल करें (Line No / From Jn, लंबाई / Chainage …)', true); return; }
      const items = found.flatMap((x) => x.items);
      let mode = 'add';
      if (M.entries.length) mode = confirm(`${items.length} entries मिलीं। OK = पहले की ${M.entries.length} entries के बाद जोड़ें, Cancel = पुरानी (बिना lock वाली) हटाकर नई रखें`) ? 'add' : 'replace';
      if (mode === 'replace') M.entries = M.entries.filter((e) => M.lockedBills.includes(e.bill));
      const blocked = items.filter((e) => M.lockedBills.includes(e.bill));
      M.entries.push(...items.filter((e) => !M.lockedBills.includes(e.bill)));
      UI.setDirty(true);
      refresh();
      UI.toast(`${items.length - blocked.length} entries ली गईं${blocked.length ? `; ${blocked.length} lock वाले बिल की थीं — छोड़ीं` : ''}`);
    });
  });
  $('mbTemplate').addEventListener('click', () => {
    const H = ML.MB.TEMPLATE_HEADERS;
    const lines = S.base ? S.base.lines.filter((l) => l.pts) : [];
    const ex1 = lines[0], ex2 = lines[1] || lines[0];
    const rows = [{ cells: H, style: 1 }];
    if (ex1) {
      rows.push(['12', '34', '1', '05-12-2026', 'PIPE', ex1.no, '', '', '', '', Math.min(45, Math.round(ex1.designLen || ex1.geomLen)), ex1.dia || '', '', '', 'RA-1', '', '', 'उदाहरण — हटा दें']);
      rows.push(['12', '35', '2', '12-12-2026', 'ROAD', '', ex2.from, ex2.to, 0, 20, 20, '', 'CC', 1.0, 'RA-1', '', '', 'उदाहरण — From/To Jn से']);
    }
    const help = [{ cells: ['कैसे भरें'], style: 1 },
      ['हर पंक्ति = MB की एक मद। प्रकार: PIPE (pipe बिछाना) या ROAD (सड़क मरम्मत)।'],
      ['जगह: Line No, या From Jn + To Jn (कई lines पार कर सकती है)।'],
      ['Chainage (m) line के From junction से; न दें तो उसी line पर पिछली entry के बाद से रखी जाएगी।'],
      ['Line No के साथ From Jn में line का दूसरा सिरा लिखें तो chainage उसी सिरे से गिना जाएगा।'],
      ['ROAD के लिए सड़क का प्रकार और चौड़ाई दें — क्षेत्रफल = लंबाई × चौड़ाई।'],
      ['दिनांक: dd-mm-yyyy। RA Bill: जिस बिल में मद गई।']];
    const bytes = xl([{ name: 'MB', colWidths: H.map((h) => Math.max(10, Math.min(26, h.length + 2))), rows }, { name: 'कैसे भरें', colWidths: [100], rows: help }]);
    UI.download(`${UI.stem()}-MB-template.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  $('mbExport').addEventListener('click', () => {
    const r = M.res; if (!r) return;
    const safe = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v ?? '');
    const eRows = [{ cells: ['स्थिति', 'MB No', 'पृष्ठ', 'मद', 'दिनांक', 'प्रकार', 'Line No', 'From Jn', 'To Jn', 'Ch से', 'Ch तक', 'लंबाई (m)', 'Dia', 'सड़क प्रकार', 'चौड़ाई', 'क्षेत्रफल m²', 'RA Bill', 'Lines (chainage)', 'जाँच'], style: 1 }]
      .concat(r.entries.map((e) => [e.status, e.mb, e.page, e.item, e.date, e.type || e.typeRaw, e.line, e.fromJn, e.toJn, e.chFrom ?? '', e.chTo ?? '', e.measured ?? e.length ?? '', e.dia ?? '', e.roadType, e.width ?? '', e.area ?? '', e.bill,
        e.pieces.map((p) => `${p.line} ${p.a.toFixed(2)}-${p.b.toFixed(2)}`).join('; '), e.msgs.map((m) => m.msg).join(' | ')].map(safe)));
    const lRows = [{ cells: ['Line', 'From', 'To', 'Dia', 'Design m', 'बिछी m', 'शेष m', '%', 'मापी (भुगतान) m', 'सड़क m', 'सड़क m²'], style: 1 }]
      .concat([...r.lines.values()].map((s) => [s.no, s.from, s.to, s.dia ?? '', +s.len.toFixed(2), +s.laidLen.toFixed(2), +s.balance.toFixed(2), +s.pct.toFixed(1), +s.pipePaid.toFixed(2), +s.roadLen.toFixed(2), +s.roadArea.toFixed(2)].map(safe)));
    const bRows = [{ cells: ['RA Bill', 'प्रकार', 'Dia / सड़क', 'लंबाई m', 'क्षेत्रफल m²'], style: 1 }];
    for (const b of r.bills) {
      for (const [d, m] of Object.entries(b.pipeByDia)) bRows.push([b.bill, 'PIPE', d, +m.toFixed(2), ''].map(safe));
      for (const [t, v] of Object.entries(b.roadByType)) bRows.push([b.bill, 'ROAD', t, +v.len.toFixed(2), +v.area.toFixed(2)].map(safe));
    }
    const aRows = [{ cells: ['समय', 'काम', 'बिल', 'पहले', 'बाद में'], style: 1 }].concat(M.audit.map((x) => [x.at.replace('T', ' ').slice(0, 19), x.action, x.bill || '', x.before || '', x.after || ''].map(safe)));
    const sheets = [{ name: 'Entries', rows: eRows }, { name: 'Line प्रगति', rows: lRows }, { name: 'RA Bill', rows: bRows }, { name: 'PIN-lock ब्योरा', rows: aRows }];
    if (S.fieldRecords && S.fieldRecords.length) {
      const fRows = [{ cells: ['दिनांक', 'प्रकार', 'Line No', 'Chainage (m)', 'विवरण / उपभोक्ता', 'संख्या / आकार', 'मापा', 'GPS Lat', 'GPS Lon', 'फ़ोटो', 'टिप्पणी'], style: 1 }]
        .concat(S.fieldRecords.map((rec) => [
          rec.date || '', rec.type || '', rec.line || '',
          Number.isFinite(rec.chainage) ? +rec.chainage.toFixed(2) : (rec.chFrom !== null && rec.chFrom !== undefined ? `${rec.chFrom}-${rec.chTo ?? ''}` : ''),
          rec.consumer || rec.houseNo || rec.valveType || '',
          rec.type === 'HSC' ? (rec.count ?? 1) : (rec.dia ?? rec.length ?? ''),
          rec.measuredBy || '',
          rec.gps && Number.isFinite(rec.gps.lat) ? +rec.gps.lat.toFixed(6) : '',
          rec.gps && Number.isFinite(rec.gps.lon) ? +rec.gps.lon.toFixed(6) : '',
          rec.photos ? rec.photos.length : 0,
          rec.remarks || ''
        ].map(safe)));
      sheets.push({ name: 'फ़ील्ड / HSC', rows: fRows });
    }
    const bytes = xl(sheets);
    UI.download(`${UI.stem()}-MB-progress.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  $('mbSaveProject').addEventListener('click', () => $('saveBase').click());

  // ---------------- पड़ाव 3: marked drawing (DXF / PDF) ----------------
  function renderOutBills() {
    const r = M.res;
    $('outBox').hidden = !r;
    if (!r) return;
    const prev = new Map([...document.querySelectorAll('#outBills input')].map((c) => [c.dataset.bill, c.checked]));
    $('outBills').innerHTML = r.bills.map((b) => `<label><input type="checkbox" data-bill="${esc(b.bill)}" ${prev.has(b.bill) ? (prev.get(b.bill) ? 'checked' : '') : 'checked'}>${esc(b.bill)}<span class="cnt">${b.entries} entries</span></label>`).join('');
  }
  function chosenBills() {
    const all = [...document.querySelectorAll('#outBills input')];
    const on = all.filter((c) => c.checked).map((c) => c.dataset.bill);
    return on.length === all.length ? null : on;
  }
  function background() {
    if (!S.parsed || !S.parsed.raw) return null;
    const pipe = new Set([...document.querySelectorAll('#layerList input:checked')].map((c) => c.dataset.layer));
    const k = S.unitScale || 1;
    return S.parsed.raw.lines.filter((l) => !pipe.has(l.layer) && l.pts && l.pts.length > 1).map((l) => ({ layer: l.layer, pts: l.pts.map((p) => ({ x: p.x * k, y: p.y * k })) }));
  }
  function buildMarks(withBg) {
    return ML.Marks.build(S.base, M.res, {
      bills: chosenBills(), labels: $('outLabels').checked, jnLabels: $('outJn').checked, byBill: $('outByBill').checked,
      textH: Number($('outTextH').value) || 1.5, roadOffset: Number($('outOffset').value) || 2,
      minBand: Number($('outBand').value) || 1.5, roadByType: $('outByType').checked,
      background: withBg && $('outBg').checked ? background() : null
    });
  }
  const km = (m) => (m / 1000).toFixed(3);
  function summaryLines(mk, en) {
    const s = mk.summary;
    const pct = s.design ? (100 * s.laidUnion / s.design).toFixed(1) : '0';
    const bills = s.bills ? s.bills.join(', ') : (en ? 'all' : 'सभी');
    const L = en
      ? [`Bills: ${bills}  |  Entries: ${s.entries}`, `Design length: ${km(s.design)} km`, `Pipe laid (on drawing): ${km(s.laidUnion)} km (${pct} %)`,
        `Pipe measured (paid): ${s.laidPaid.toFixed(2)} m`, `Road restoration: ${s.road.toFixed(2)} m, ${s.area.toFixed(2)} sq m`]
      : [`बिल: ${bills}  ·  entries: ${s.entries}`, `Design लंबाई: ${km(s.design)} km`, `बिछी pipe (drawing पर): ${km(s.laidUnion)} km (${pct} %)`,
        `मापी pipe (भुगतान): ${s.laidPaid.toFixed(2)} m`, `सड़क मरम्मत: ${s.road.toFixed(2)} m, ${s.area.toFixed(2)} m²`];
    for (const [d, m] of Object.entries(s.byDia)) L.push(`  Dia ${d === '?' ? (en ? 'not given' : 'नहीं दिया') : d}: ${m.toFixed(2)} m`);
    for (const [t, v] of Object.entries(s.byRoad)) L.push(`  ${en ? 'Road' : 'सड़क'} ${t}: ${v.len.toFixed(2)} m, ${v.area.toFixed(2)} ${en ? 'sq m' : 'm²'}`);
    if (s.dbl || s.roadNoPipe || s.over) L.push(en ? `Check: double ${s.dbl.toFixed(1)} m, road w/o pipe ${s.roadNoPipe.toFixed(1)} m, over-measured lines ${s.over}`
      : `जाँच: दोहरा माप ${s.dbl.toFixed(1)} m, बिना pipe सड़क ${s.roadNoPipe.toFixed(1)} m, अधिक माप वाली lines ${s.over}`);
    return L;
  }
  $('outDxf').addEventListener('click', () => UI.busy(async () => {
    if (!M.res) return;
    const mk = buildMarks(false);
    const txt = ML.DxfOut.write(mk, { unitScale: S.unitScale || 1, title: `MaapLekh - MB marking: ${S.fileName}`, subtitle: `Made ${new Date().toISOString().slice(0, 10)}`, lines: summaryLines(mk, true) });
    UI.download(`${UI.stem()}-MB-marked.dxf`, txt, 'application/dxf');
    UI.toast(`DXF बनी: ${mk.layers.get('MB_PIPE_LAID') ? mk.layers.get('MB_PIPE_LAID').polys.length : 0} pipe हिस्से, ${mk.layers.get('MB_ROAD_REST') ? mk.layers.get('MB_ROAD_REST').polys.length : 0} सड़क हिस्से`);
  }));

  // The printed sheet: map on the left, title / legend / summary on the right
  async function renderSheet(mk, paper, panel) {
    const [pw, ph] = ML.PdfOut.PAPER[paper];
    const dpi = paper === 'A0' ? 110 : paper === 'A1' ? 130 : 150;
    const W = Math.round(pw / 72 * dpi), H = Math.round(ph / 72 * dpi);
    const mm = dpi / 25.4;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    const m = 10 * mm, panelW = Math.max(95 * mm, W * 0.2);
    const mapX = m, mapY = m, mapW = W - 2 * m - panelW - 6 * mm, mapH = H - 2 * m;
    c.strokeStyle = '#0f172a'; c.lineWidth = 0.5 * mm; c.strokeRect(m / 2, m / 2, W - m, H - m);
    const { x0, y0, x1, y1 } = mk.bounds;
    const k = Math.min(mapW / Math.max(x1 - x0, 1e-6), mapH / Math.max(y1 - y0, 1e-6));
    const ox = mapX + (mapW - (x1 - x0) * k) / 2, oy = mapY + (mapH - (y1 - y0) * k) / 2;
    const X = (x) => ox + (x - x0) * k, Y = (y) => oy + (y1 - y) * k;
    const font = (px, bold) => `${bold ? '600 ' : ''}${Math.max(1, px)}px "Segoe UI", "Nirmala UI", Mangal, sans-serif`;
    const stroke = (pts, col, wmm) => { c.strokeStyle = col; c.lineWidth = Math.max(1, wmm * mm); c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(X(p.x), Y(p.y)) : c.moveTo(X(p.x), Y(p.y)))); c.stroke(); };
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.save(); c.beginPath(); c.rect(mapX, mapY, mapW, mapH); c.clip();
    const order = ['BG', 'DESIGN', 'MB_PIPE_PREV', 'MB_ROAD', 'MB_PIPE_LAID', 'MB_WARNING'];
    const widths = { BG: 0.12, DESIGN: 0.3, MB_PIPE_PREV: 0.8, MB_ROAD: 0.18, MB_PIPE_LAID: 0.9, MB_WARNING: 0.6 };
    const minTextPx = 1.3 * mm;
    const fillPoly = (pts, col) => { c.fillStyle = col; c.globalAlpha = 0.3; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(X(p.x), Y(p.y)) : c.moveTo(X(p.x), Y(p.y)))); c.closePath(); c.fill(); c.globalAlpha = 1; };
    for (const base of order) {
      for (const L of mk.layers.values()) {
        if (L.name !== base && !L.name.startsWith(base + '_')) continue;
        if (base === 'DESIGN' && L.name !== 'DESIGN') continue;
        for (const f of L.fills || []) fillPoly(f, L.hex);
        for (const p of L.polys) stroke(p, L.hex, widths[base]);
      }
    }
    for (const L of mk.layers.values()) {
      if (!L.texts.length) continue;
      c.fillStyle = L.hex;
      for (const t of L.texts) {
        const px = t.h * k;
        if (px < minTextPx) continue;
        c.save(); c.translate(X(t.x), Y(t.y)); c.rotate(-(t.rot || 0) * Math.PI / 180);
        c.font = font(px); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(TT(t.text), 0, 0); c.restore();
      }
    }
    c.restore();
    // panel
    const px0 = W - m - panelW;
    c.strokeStyle = '#0f172a'; c.lineWidth = 0.35 * mm; c.strokeRect(px0, mapY, panelW, mapH);
    let y = mapY + 9 * mm;
    const tx = px0 + 5 * mm, fs = 3.4 * mm;
    c.fillStyle = '#0f172a'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.font = font(fs * 1.6, true); c.fillText(TT(panel && panel.title ? panel.title : 'माप पुस्तिका अंकन'), tx, y); y += fs * 1.9;
    c.font = font(fs); c.fillStyle = '#334155';
    const wrap = (txt, maxW) => { const words = String(txt).split(' '); const out = []; let cur = ''; for (const w of words) { const t2 = cur ? cur + ' ' + w : w; if (c.measureText(t2).width > maxW && cur) { out.push(cur); cur = w; } else cur = t2; } if (cur) out.push(cur); return out; };
    for (const ln of wrap(S.fileName, panelW - 10 * mm)) { c.fillText(ln, tx, y); y += fs * 1.35; }
    c.fillText(TT(`बना: ${new Date().toISOString().slice(0, 10)} · MaapLekh`), tx, y); y += fs * 2.2;
    c.font = font(fs * 1.15, true); c.fillStyle = '#0f172a'; c.fillText(TT('संकेत'), tx, y); y += fs * 1.6;
    c.font = font(fs);
    const items = [ML.Marks.LAYERS.MB_PIPE_LAID];
    if (mk.roadKinds && mk.roadKinds.size) items.push(...mk.roadKinds.values());
    else if (mk.layers.has('MB_ROAD_REST')) items.push(Object.assign({ pattern: 'none' }, ML.Marks.LAYERS.MB_ROAD_REST));
    if (mk.layers.has('MB_PIPE_PREV')) items.push(ML.Marks.LAYERS.MB_PIPE_PREV);
    if (mk.layers.has('MB_ROAD_PREV')) items.push(ML.Marks.LAYERS.MB_ROAD_PREV);
    items.push(ML.Marks.LAYERS.MB_WARNING, ML.Marks.LAYERS.DESIGN);
    if (mk.layers.has('BG')) items.push(ML.Marks.LAYERS.BG);
    for (const d of items) {
      if (d.pattern) {
        // band sample with its hatch, drawn in sheet pixels
        const yy = y - fs * 0.35, hw = 1.6 * mm;
        const band = ML.Marks.roadBand([{ x: tx, y: yy }, { x: tx + 14 * mm, y: yy }], -hw, hw, d.pattern);
        c.fillStyle = d.hex; c.globalAlpha = 0.3; c.beginPath(); band.outline.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.fill(); c.globalAlpha = 1;
        c.strokeStyle = d.hex; c.lineWidth = 0.25 * mm;
        for (const pl of [band.outline].concat(band.hatch)) { c.beginPath(); pl.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke(); }
      } else {
        const wk = d === ML.Marks.LAYERS.MB_PIPE_LAID || d === ML.Marks.LAYERS.MB_PIPE_PREV ? 0.9 : d === ML.Marks.LAYERS.MB_WARNING ? 0.6 : d === ML.Marks.LAYERS.DESIGN ? 0.3 : 0.15;
        c.strokeStyle = d.hex; c.lineWidth = wk * mm * 2; c.beginPath(); c.moveTo(tx, y - fs * 0.35); c.lineTo(tx + 14 * mm, y - fs * 0.35); c.stroke();
      }
      c.fillStyle = '#0f172a';
      const lines = wrap(TT(d.title), panelW - 26 * mm);
      lines.forEach((ln, i) => c.fillText(ln, tx + 17 * mm, y + i * fs * 1.25));
      y += fs * (1.25 * lines.length + 0.6);
    }
    y += fs;
    c.font = font(fs * 1.15, true); c.fillText(TT(panel && panel.heading ? panel.heading : 'सारांश'), tx, y); y += fs * 1.6;
    c.font = font(fs);
    for (const ln of (panel && panel.lines ? panel.lines : summaryLines(mk, false)).map(TT)) for (const w of wrap(ln, panelW - 10 * mm)) { c.font = font(fs, /^#/.test(ln)); c.fillText(w.replace(/^#\s*/, ''), tx, y); y += fs * 1.35; }
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.9));
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), W, H, pw, ph };
  }
  $('outPdf').addEventListener('click', () => UI.busy(async () => {
    if (!M.res) return;
    const mk = buildMarks(true);
    if (!Number.isFinite(mk.bounds.x0)) { UI.toast('drawing पर कुछ नहीं', true); return; }
    const paper = $('outPaper').value;
    const sh = await renderSheet(mk, paper);
    const pdf = ML.PdfOut.jpegPdf(sh.jpeg, sh.W, sh.H, sh.pw, sh.ph, `MaapLekh ${UI.stem()}`);
    UI.download(`${UI.stem()}-MB-marked-${paper}.pdf`, pdf, 'application/pdf');
    UI.toast(`PDF बनी (${paper}, ${(pdf.length / 1048576).toFixed(1)} MB)`);
  }));
  // ---------------- पड़ाव 5: RA bill package ----------------
  const r2 = (v) => (v === null || v === undefined ? '' : Math.round(v * 100) / 100);
  function billXlsx(ab) {
    const safe = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v ?? '');
    const head = [{ cells: [`RA Bill ${ab.bill} — Abstract (MaapLekh)`], style: 1 }, [`Drawing: ${S.fileName}`], [`पिछले बिल: ${ab.prevBills.join(', ') || 'कोई नहीं'}`], [`बना: ${new Date().toISOString().slice(0, 10)}`], []];
    const H = { cells: ['क्र', 'मद (Item)', 'इकाई', 'Design मात्रा', 'पिछले बिल तक', 'इस बिल में', 'अब तक', 'शेष', 'सड़क लंबाई इस बिल (m)'], style: 1 };
    const rows = head.concat([H]);
    ab.rows.forEach((r, i) => {
      const n = rows.length + 1; // excel row number of this row
      rows.push([i + 1, r.title, r.unit, r.type === 'PIPE' && r.design !== null ? r2(r.design) : '', r2(r.prev), r2(r.now), { f: `E${n}+F${n}`, v: r2(r.upto) }, r.type === 'PIPE' && r.design !== null ? { f: `D${n}-G${n}`, v: r2(r.balance) } : '', r.type === 'ROAD' ? r2(r.nowLen) : '']);
    });
    if (ab.rows.some((r) => r.noWidth)) rows.push([], ['ध्यान दें: कुछ सड़क entries में चौड़ाई नहीं — उनका क्षेत्रफल शून्य गिना गया।']);
    const meas = [{ cells: ['क्र', 'MB No', 'पृष्ठ', 'मद', 'दिनांक', 'प्रकार', 'Line / Jn', 'Ch से', 'Ch तक', 'लंबाई (m)', 'Dia', 'सड़क प्रकार', 'चौड़ाई (m)', 'क्षेत्रफल (m²)', 'Lines (chainage)', 'जाँच'], style: 1 }];
    ab.entries.forEach((e, i) => meas.push([i + 1, e.mb, e.page, e.item, e.date, e.type === 'PIPE' ? 'Pipe' : 'सड़क', e.line ? e.line : `${e.fromJn} → ${e.toJn}`, e.chFrom ?? '', e.chTo ?? '', r2(e.measured), e.dia ?? '', e.type === 'ROAD' ? ML.MB.roadKind(e.roadType).title : '', e.width ?? '', r2(e.area), e.pieces.map((p) => `${p.line} ${p.a.toFixed(2)}-${p.b.toFixed(2)}`).join('; '), e.msgs.map((x) => x.msg).join(' | ')].map(safe)));
    const lrows = [{ cells: ['Line', 'From', 'To', 'Dia', 'Design (m)', 'अब तक बिछी (m)', 'शेष (m)', '%'], style: 1 }];
    for (const no of ab.lines) { const s2 = M.res.lines.get(no); if (s2) lrows.push([s2.no, s2.from, s2.to, s2.dia ?? '', r2(s2.len), r2(s2.laidLen), r2(s2.balance), r2(s2.pct)].map(safe)); }
    return xl([
      { name: 'Abstract', colWidths: [5, 34, 7, 13, 14, 12, 12, 12, 14], rows },
      { name: 'माप विवरण', colWidths: [5, 8, 7, 6, 11, 7, 16, 8, 8, 10, 7, 14, 10, 12, 28, 40], rows: meas },
      { name: 'Lines', colWidths: [10, 10, 10, 7, 11, 13, 10, 7], rows: lrows }
    ]);
  }
  function billPanel(ab) {
    const L = [`# पिछले बिल: ${ab.prevBills.join(', ') || 'कोई नहीं'}`, `इस बिल की entries: ${ab.entries.length}${ab.warnings ? ` (चेतावनी ${ab.warnings})` : ''}`, ''];
    L.push('# मद — पिछला / इस बिल / अब तक');
    for (const r of ab.rows) L.push(`${r.title}: ${r.prev.toFixed(2)} / ${r.now.toFixed(2)} / ${r.upto.toFixed(2)} ${r.unit}`);
    return { title: `RA Bill ${ab.bill}`, heading: 'Abstract', lines: L };
  }
  async function billPdf(bill) {
    const ab = ML.MB.billAbstract(M.res, bill);
    const mk = ML.Marks.build(S.base, M.res, {
      bills: ab.prevBills.concat([bill]), current: bill, labels: $('outLabels').checked, jnLabels: $('outJn').checked,
      textH: Number($('outTextH').value) || 1.5, roadOffset: Number($('outOffset').value) || 2,
      minBand: Number($('outBand').value) || 1.5, roadByType: $('outByType').checked,
      background: $('outBg').checked ? background() : null
    });
    const paper = $('outPaper').value;
    const sh = await renderSheet(mk, paper, billPanel(ab));
    return ML.PdfOut.jpegPdf(sh.jpeg, sh.W, sh.H, sh.pw, sh.ph, `RA Bill ${bill}`);
  }
  const fileBill = (b) => String(b).replace(/[^A-Za-z0-9_-]+/g, '_');
  $('mbTabBills').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-pack]'); if (!btn) return;
    const bill = btn.dataset.bill, kind = btn.dataset.pack;
    UI.busy(async () => {
      const ab = ML.MB.billAbstract(M.res, bill);
      if (!ab) { UI.toast('यह बिल नहीं मिला', true); return; }
      if (kind === 'xlsx') UI.download(`${UI.stem()}-RA-${fileBill(bill)}-abstract.xlsx`, billXlsx(ab), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      else UI.download(`${UI.stem()}-RA-${fileBill(bill)}-drawing-${$('outPaper').value}.pdf`, await billPdf(bill), 'application/pdf');
    });
  });
  M.billXlsx = billXlsx; M.billPdf = billPdf;

  M.renderSheet = renderSheet; M.buildMarks = buildMarks; M.refresh = refresh; M.recompute = recompute;
  window.MLMB = M;

  // ---------------- save / open with the base ----------------
  UI.hooks.serialize = () => (M.entries.length || M.lockedBills.length ? { version: 1, entries: M.entries.map((e) => { const o = {}; for (const k of FIELDS.concat(['typeRaw', 'row', 'fieldId', 'source'])) o[k] = e[k] ?? null; return o; }), lockedBills: M.lockedBills, pin: M.pin, audit: M.audit, overTolPct: Number($('mbTol').value) || 3 } : null);
  UI.hooks.open = (doc) => {
    M.entries = (doc.mb && doc.mb.entries) || [];
    M.lockedBills = (doc.mb && doc.mb.lockedBills) || [];
    M.pin = (doc.mb && doc.mb.pin) || null; M.audit = (doc.mb && doc.mb.audit) || []; M.pinFails = 0; M.pinBlockUntil = 0;
    if (doc.mb && doc.mb.overTolPct) $('mbTol').value = doc.mb.overTolPct;
    M.sel = null;
    if (M.entries.length || (S.fieldRecords && S.fieldRecords.length)) setMode('mb'); else refresh();
  };
  UI.hooks.baseChanged.push(() => { if (S.mode === 'mb') refresh(); });

  // ---------------- map: pieces on the drawing ----------------
  let lineMap = null, lineMapOf = null;
  function piecePts(pc) {
    if (lineMapOf !== S.base) { lineMap = new Map((S.base ? S.base.lines : []).map((x) => [x.no, x])); lineMapOf = S.base; }
    const l = lineMap.get(pc.line);
    if (!l || !l.pts) return null;
    const L = l.designLen > 0 ? l.designLen : l.geomLen;
    const k = L > 0 ? l.geomLen / L : 1;
    return ML.Geom.substring(l.pts, pc.a * k, pc.b * k);
  }
  // screen-space parallel offset, so road and pipe show side by side
  function strokeOffset(pts, off) {
    const P = pts.map((p) => ({ x: UI.sx(p.x), y: UI.sy(p.y) }));
    const ctx = UI.ctx;
    ctx.beginPath();
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      let nx = -(b.y - a.y), ny = b.x - a.x;
      const n = Math.hypot(nx, ny) || 1; nx /= n; ny /= n;
      const x = P[i].x + nx * off, y = P[i].y + ny * off;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  UI.hooks.draw.push(() => {
    if (S.mode !== 'mb' || !M.res) return;
    const ctx = UI.ctx;
    ctx.lineCap = 'butt';
    for (const e of M.res.entries) {
      if (e.status === 'error') continue;
      for (const pc of e.pieces) {
        const pts = piecePts(pc); if (!pts || pts.length < 2) continue;
        if (pc.type === 'PIPE') { ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 4.5; strokeOffset(pts, 0); }
        else { ctx.strokeStyle = (ML.Marks.ROAD_STYLE[ML.MB.roadKind(e.roadType).key] || ML.Marks.ROAD_STYLE.OTHER).hex; ctx.lineWidth = 3.5; strokeOffset(pts, 5); }
      }
    }
    const s = M.sel !== null && M.res.entries[M.sel];
    if (s) {
      for (const pc of s.pieces) {
        const pts = piecePts(pc); if (!pts || pts.length < 2) continue;
        ctx.strokeStyle = '#d946ef'; ctx.lineWidth = 7; strokeOffset(pts, pc.type === 'ROAD' ? 5 : 0);
      }
    }
    ctx.lineCap = 'round';
  });
  UI.hooks.click = (link) => {
    if (!M.res || !link) return;
    const line = S.base.lines.find((x) => (x.linkIds || []).includes(link.id));
    if (!line) return;
    $('mbSearch').value = line.no;
    renderTables();
    const first = M.res.entries.find((e) => e.pieces.some((p) => p.line === line.no));
    if (first) selectEntry(first.idx, false);
    else UI.toast(`Line ${line.no}: अभी कोई MB entry नहीं`);
  };

  // ---------------- guide (opens at start) and the made-up sample ----------------
  const GUIDE_KEY = 'maaplekh.guide.hide';
  const showGuide = () => { $('guideNoShow').checked = localStorage.getItem(GUIDE_KEY) === '1'; $('guide').hidden = false; };
  const closeGuide = () => { localStorage.setItem(GUIDE_KEY, $('guideNoShow').checked ? '1' : '0'); $('guide').hidden = true; };
  $('helpBtn').addEventListener('click', showGuide);
  $('guideClose').addEventListener('click', closeGuide);
  $('guide').addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeGuide(); });
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const putFile = (id, file) => { const dt = new DataTransfer(); dt.items.add(file); const el = $(id); el.files = dt.files; el.dispatchEvent(new Event('change')); };
  $('guideSample').addEventListener('click', async () => {
    if (S.dirty && !confirm('अभी के बिना सहेजे बदलाव हट जाएँगे। नमूना खोलें?')) return;
    closeGuide();
    setMode('base');
    putFile('drawingFile', new File([ML.Sample.dxf()], TT('नमूना-network.dxf')));
    await pause(500);
    $('buildNet').click(); await pause(300);
    $('pasteBox').value = ML.Sample.pipeTable; $('pasteRead').click(); await pause(300);
    $('runLink').click(); await pause(400);
    if (!$('lockBase').checked) { $('lockBase').checked = true; $('lockBase').dispatchEvent(new Event('change')); }
    M.entries = []; M.lockedBills = []; M.audit = []; M.pin = null;
    setMode('mb');
    putFile('mbFile', new File([ML.Sample.mbRows(ML.MB.TEMPLATE_HEADERS)], TT('नमूना-MB.tsv')));
    await pause(500);
    UI.toast('नमूना खुला: बनाई हुई drawing, pipe table और 8 MB entries (असली जगह नहीं)। अब tabs, नक्शा, Abstract और Drawing आज़माएँ।');
  });

  setMode('base');
  if (localStorage.getItem(GUIDE_KEY) !== '1') showGuide();
})();
