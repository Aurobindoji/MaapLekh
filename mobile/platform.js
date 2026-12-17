/**
 * MaapLekh Mobile Platform Bridge (`window.MLPlatform`)
 * Abstracts GPS, Photo compression, File Share/Download, Haptics, and WakeLock
 * so the exact same PWA code can later run inside Capacitor or Tauri 2 Mobile Android APKs.
 */
(function (root) {
  'use strict';

  function runtime() {
    if (root.Capacitor && typeof root.Capacitor.isNativePlatform === 'function' && root.Capacitor.isNativePlatform()) {
      return 'capacitor';
    }
    if (root.__TAURI__) return 'tauri';
    return 'pwa';
  }

  function isSecureForGps() {
    return !!(root.isSecureContext || runtime() !== 'pwa');
  }

  async function watchLocation(onFix, onErr) {
    const capGeo = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Geolocation;
    if (capGeo && typeof capGeo.watchPosition === 'function') {
      try {
        if (typeof capGeo.requestPermissions === 'function') await capGeo.requestPermissions();
        const id = await capGeo.watchPosition({ enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }, (pos, err) => {
          if (err) { if (onErr) onErr(err); return; }
          if (pos && pos.coords) {
            onFix({
              lat: pos.coords.latitude,
              lon: pos.coords.longitude,
              accuracy: pos.coords.accuracy || 10,
              heading: pos.coords.heading ?? null,
              ts: pos.timestamp || Date.now()
            });
          }
        });
        return { kind: 'capacitor', id };
      } catch (e) {
        if (onErr) onErr(e);
        return null;
      }
    }

    if (!root.navigator || !root.navigator.geolocation) {
      if (onErr) onErr(new Error('GPS उपलब्ध नहीं'));
      return null;
    }

    const id = root.navigator.geolocation.watchPosition(
      (pos) => {
        onFix({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy || 10,
          heading: pos.coords.heading ?? null,
          ts: pos.timestamp || Date.now()
        });
      },
      (err) => { if (onErr) onErr(err); },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
    return { kind: 'web', id };
  }

  async function stopWatch(handle) {
    if (!handle) return;
    if (handle.kind === 'capacitor') {
      const capGeo = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Geolocation;
      if (capGeo && typeof capGeo.clearWatch === 'function') {
        await capGeo.clearWatch({ id: handle.id });
      }
    } else if (root.navigator && root.navigator.geolocation) {
      root.navigator.geolocation.clearWatch(handle.id);
    }
  }

  async function getCurrentLocation() {
    const capGeo = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Geolocation;
    if (capGeo && typeof capGeo.getCurrentPosition === 'function') {
      if (typeof capGeo.requestPermissions === 'function') await capGeo.requestPermissions();
      const pos = await capGeo.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000 });
      return {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy || 10,
        ts: pos.timestamp || Date.now()
      };
    }
    return new Promise((resolve, reject) => {
      if (!root.navigator || !root.navigator.geolocation) {
        reject(new Error('GPS उपलब्ध नहीं'));
        return;
      }
      root.navigator.geolocation.getCurrentPosition(
        (pos) => resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy || 10,
          ts: pos.timestamp || Date.now()
        }),
        (err) => reject(err),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
    });
  }

  async function compressPhoto(file, maxSide = 960, quality = 0.72) {
    let imgSource = null;
    let w = 0, h = 0;
    let cleanup = () => {};

    if (typeof root.createImageBitmap === 'function') {
      const bmp = await root.createImageBitmap(file);
      imgSource = bmp;
      w = bmp.width;
      h = bmp.height;
      cleanup = () => { if (bmp.close) bmp.close(); };
    } else {
      const url = URL.createObjectURL(file);
      const img = await new Promise((res, rej) => {
        const el = new Image();
        el.onload = () => res(el);
        el.onerror = rej;
        el.src = url;
      });
      imgSource = img;
      w = img.naturalWidth || img.width;
      h = img.naturalHeight || img.height;
      cleanup = () => URL.revokeObjectURL(url);
    }

    try {
      const scale = Math.min(1, maxSide / Math.max(w, h, 1));
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(h * scale));
      const cv = document.createElement('canvas');
      cv.width = tw;
      cv.height = th;
      const ctx = cv.getContext('2d');
      ctx.drawImage(imgSource, 0, 0, tw, th);
      const dataUrl = cv.toDataURL('image/jpeg', quality);
      const sizeKB = Math.round((dataUrl.length * 3) / 4 / 1024);
      return { dataUrl, width: tw, height: th, sizeKB };
    } finally {
      cleanup();
    }
  }

  async function shareOrDownload(filename, text, mime = 'application/json') {
    const capFs = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Filesystem;
    const capShare = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Share;
    if (capFs && capShare && runtime() === 'capacitor') {
      try {
        const res = await capFs.writeFile({ path: filename, data: text, directory: 'CACHE', encoding: 'utf8' });
        await capShare.share({ title: filename, url: res.uri });
        return 'shared';
      } catch (_) { /* fall through to web */ }
    }

    const blob = new Blob([text], { type: mime });
    if (root.navigator && typeof root.navigator.share === 'function' && typeof root.File === 'function') {
      try {
        const file = new File([blob], filename, { type: mime });
        if (!root.navigator.canShare || root.navigator.canShare({ files: [file] })) {
          await root.navigator.share({ files: [file], title: filename });
          return 'shared';
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }

    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 600);
    return 'downloaded';
  }

  function vibrate(ms = 25) {
    try { if (root.navigator && typeof root.navigator.vibrate === 'function') root.navigator.vibrate(ms); } catch (_) {}
  }

  let wakeLockRef = null;
  async function setWakeLock(on) {
    try {
      if (on && root.navigator && root.navigator.wakeLock && !wakeLockRef) {
        wakeLockRef = await root.navigator.wakeLock.request('screen');
        wakeLockRef.addEventListener('release', () => { wakeLockRef = null; });
      } else if (!on && wakeLockRef) {
        await wakeLockRef.release();
        wakeLockRef = null;
      }
    } catch (_) {}
  }

  root.MLPlatform = {
    runtime,
    isSecureForGps,
    watchLocation,
    stopWatch,
    getCurrentLocation,
    compressPhoto,
    shareOrDownload,
    vibrate,
    setWakeLock
  };
})(window);
