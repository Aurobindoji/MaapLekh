# Building a Full Android APK from `mobile/`

`mobile/` is intentionally self-contained with zero external CDN URLs and a platform bridge in `mobile/platform.js` (`window.MLPlatform`), so you can package it directly into a native Android app without changing the UI or geometry/sync logic.

## Option 1: Capacitor (Recommended — smallest, fastest Android APK)

1. From a folder with Capacitor CLI (or inside `MaapLekh`):
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npm install @capacitor/geolocation @capacitor/camera @capacitor/filesystem @capacitor/share
   node scripts/prepare-mobile.js
   npx cap init MaapLekh io.github.aurobindoji.maaplekh --web-dir mobile
   npx cap add android
   ```
2. Add Android permissions in `android/app/src/main/AndroidManifest.xml`:
   - `ACCESS_FINE_LOCATION` and `ACCESS_COARSE_LOCATION`
   - `CAMERA`
3. Build or open in Android Studio:
   ```bash
   npx cap sync android
   npx cap open android
   ```
   `mobile/platform.js` automatically detects `window.Capacitor.isNativePlatform()` and routes GPS (`Geolocation.watchPosition`), file export (`Filesystem` + `Share`), and location permission prompts to native Android APIs.

## Option 2: Tauri 2 Mobile (`src-tauri`)

`src-tauri/` already wraps Desktop MaapLekh. Using Tauri 2 Android (`npx tauri android init`) with `mobile/` as the mobile frontend dist and `@tauri-apps/plugin-geolocation` provides the same native APK path using the Rust backend.
