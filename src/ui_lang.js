/* MaapLekh — page language (हिं / EN). Text on the page is written in Hindi; in English mode every Hindi text node,
   placeholder and title is replaced from ML.I18n, also for text added later (tables, messages). */
(function () {
  'use strict';
  const I = window.ML.I18n;
  const DEV = /[\u0900-\u097F]/;
  const done = new WeakMap(); // text node -> { hi, en }
  const doneAttr = new WeakMap(); // element -> { attr: { hi, en } }
  const skip = (el) => el && el.closest && el.closest('script, style, textarea, [data-lang]');

  function enText(n) {
    if (skip(n.parentElement)) return;
    const cur = n.data;
    if (!DEV.test(cur)) return;
    const prev = done.get(n);
    if (prev && prev.en === cur) return; // our own English already
    const en = I.tr(cur);
    if (en !== cur) { done.set(n, { hi: cur, en }); n.data = en; }
  }
  function enAttrs(el) {
    if (skip(el)) return;
    for (const a of ['placeholder', 'title']) {
      const v = el.getAttribute && el.getAttribute(a);
      if (!v || !DEV.test(v)) continue;
      const en = I.tr(v);
      if (en === v) continue; // writing the same value again would fire the observer again, for ever
      const rec = doneAttr.get(el) || {};
      if (rec[a] && rec[a].en === v) continue; // our own English already
      rec[a] = { hi: v, en }; doneAttr.set(el, rec);
      el.setAttribute(a, en);
    }
  }
  function walkEn(root) {
    if (root.nodeType === 3) { enText(root); return; }
    if (root.nodeType !== 1) return;
    enAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = tw.nextNode())) { if (n.nodeType === 3) enText(n); else enAttrs(n); }
  }
  function walkHi(root) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 3) { const r = done.get(n); if (r && n.data === r.en) n.data = r.hi; done.delete(n); }
      else { const r = doneAttr.get(n); if (r) { for (const [a, v] of Object.entries(r)) if (n.getAttribute(a) === v.en) n.setAttribute(a, v.hi); doneAttr.delete(n); } }
    }
  }
  const obs = new MutationObserver((list) => {
    if (I.lang() !== 'en') return;
    for (const m of list) {
      if (m.type === 'characterData') enText(m.target);
      else if (m.type === 'attributes') enAttrs(m.target);
      else for (const n of m.addedNodes) walkEn(n);
    }
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });

  // confirm() texts too
  const nativeConfirm = window.confirm.bind(window);
  window.confirm = (msg) => nativeConfirm(I.t(String(msg)));

  function apply() {
    const en = I.lang() === 'en';
    document.documentElement.lang = en ? 'en' : 'hi';
    document.querySelectorAll('[data-lang]').forEach((el) => { el.hidden = el.dataset.lang !== (en ? 'en' : 'hi'); });
    for (const id of ['langBtn', 'guideLang']) {
      const b = document.getElementById(id);
      if (b) { b.textContent = en ? 'हिं' : 'EN'; b.setAttribute('title', 'हिन्दी / English'); }
    }
    document.title = en ? 'MaapLekh — MB marking' : 'MaapLekh — माप लेख';
    if (en) walkEn(document.body); else walkHi(document.body);
    if (window.MLUI) window.MLUI.draw();
  }
  const flip = () => { I.setLang(I.lang() === 'en' ? 'hi' : 'en'); apply(); };
  document.getElementById('langBtn').addEventListener('click', flip);
  document.getElementById('guideLang').addEventListener('click', flip);
  apply();
})();
