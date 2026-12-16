// Copies the page (index.html, styles, src, vendor) into web-dist/ for the desktop build.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'web-dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const copy = (rel) => fs.cpSync(path.join(root, rel), path.join(out, rel), { recursive: true });
['index.html', 'styles', 'src', 'vendor'].forEach(copy);
console.log('web-dist ready');
