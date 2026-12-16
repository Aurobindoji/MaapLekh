/**
 * MaapLekh — one-page PDF holding a JPEG (the printed sheet drawn on a canvas, so Hindi text renders as the browser
 * draws it). Page size in points (1/72 inch).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ML = root.ML || {};
  root.ML.PdfOut = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PAPER = { A3: [1190.55, 841.89], A2: [1683.78, 1190.55], A1: [2383.94, 1683.78], A0: [3370.39, 2383.94] }; // landscape, pt

  function ascii(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }

  function jpegPdf(jpeg, imgW, imgH, pageW, pageH, title) {
    const parts = [], offsets = [];
    let len = 0;
    const add = (b) => { parts.push(b); len += b.length; };
    const obj = (n, body) => { offsets[n] = len; add(ascii(`${n} 0 obj\n`)); for (const b of body) add(typeof b === 'string' ? ascii(b) : b); add(ascii('\nendobj\n')); };
    add(ascii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
    const t = String(title || 'MaapLekh').replace(/[^\x20-\x7E]/g, '?').replace(/[()\\]/g, '');
    obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
    obj(3, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>`]);
    obj(4, [`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream']);
    const content = `q ${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm /Im1 Do Q`;
    obj(5, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
    obj(6, [`<< /Title (${t}) /Producer (MaapLekh) >>`]);
    const xref = len;
    let x = `xref\n0 7\n0000000000 65535 f \n`;
    for (let i = 1; i <= 6; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    x += `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    add(ascii(x));
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  return { jpegPdf, PAPER };
});
