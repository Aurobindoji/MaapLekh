// Syncs shared engine modules and app icons into mobile/ so the PWA and future Capacitor APK stay self-contained.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const libDir = path.join(root, 'mobile', 'lib');
const iconsDir = path.join(root, 'mobile', 'icons');

fs.mkdirSync(libDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });

for (const f of ['geom.js', 'geo.js', 'field.js']) {
  fs.copyFileSync(path.join(root, 'src', f), path.join(libDir, f));
}

fs.copyFileSync(path.join(root, 'src-tauri', 'icons', '128x128@2x.png'), path.join(iconsDir, 'icon-256.png'));
fs.copyFileSync(path.join(root, 'src-tauri', 'icons', 'icon.png'), path.join(iconsDir, 'icon-512.png'));

console.log('mobile/lib and mobile/icons synced');
