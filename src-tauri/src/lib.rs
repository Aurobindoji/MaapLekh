//! MaapLekh desktop shell: shows the page, saves its files into Downloads\MaapLekh (never over an existing file)
//! and asks the page before closing when there are unsaved changes.
use base64::Engine;
use serde::Serialize;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Manager};

static ALLOW_CLOSE: AtomicBool = AtomicBool::new(false);
static PAGE_READY: AtomicBool = AtomicBool::new(false);
/// Time (ms since start) of the last close question sent to the page: a second close within 4 s closes anyway,
/// so a page that hangs can never keep the window open.
static ASKED_AT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn now_ms() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[derive(Serialize)]
struct SaveResult {
    ok: bool,
    path: Option<String>,
    error: Option<String>,
}

fn fail(msg: String) -> SaveResult {
    SaveResult { ok: false, path: None, error: Some(msg) }
}

/// One plain file name: no folders, no characters Windows refuses, no leading / trailing dots or spaces.
fn clean_name(name: &str) -> String {
    let base: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let base = base.trim().trim_matches('.').trim().to_string();
    let base: String = base.chars().take(150).collect();
    if base.is_empty() { "maaplekh-file".to_string() } else { base }
}

fn out_dir(app: &tauri::AppHandle) -> PathBuf {
    let p = app.path();
    p.download_dir()
        .or_else(|_| p.document_dir())
        .or_else(|_| p.home_dir())
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("MaapLekh")
}

#[tauri::command]
fn save_file(app: tauri::AppHandle, name: String, b64: String) -> SaveResult {
    let bytes = match base64::engine::general_purpose::STANDARD.decode(b64.as_bytes()) {
        Ok(b) => b,
        Err(e) => return fail(format!("bad data: {e}")),
    };
    let dir = out_dir(&app);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        return fail(format!("cannot make folder {}: {e}", dir.display()));
    }
    let clean = clean_name(&name);
    let (stem, ext) = match clean.rfind('.') {
        Some(i) if i > 0 => (clean[..i].to_string(), clean[i..].to_string()),
        _ => (clean.clone(), String::new()),
    };
    // never overwrite: name.ext, name (1).ext, name (2).ext ...
    for i in 0..10000 {
        let candidate = if i == 0 { dir.join(&clean) } else { dir.join(format!("{stem} ({i}){ext}")) };
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(mut f) => {
                return match f.write_all(&bytes).and_then(|_| f.sync_all()) {
                    Ok(_) => SaveResult { ok: true, path: Some(candidate.to_string_lossy().to_string()), error: None },
                    Err(e) => {
                        let _ = std::fs::remove_file(&candidate);
                        fail(format!("write failed: {e}"))
                    }
                };
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return fail(format!("cannot create {}: {e}", candidate.display())),
        }
    }
    fail("too many files with this name".into())
}

/// The page tells us it can answer close requests (so a broken page can still be closed).
#[tauri::command]
fn page_ready() {
    PAGE_READY.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    ALLOW_CLOSE.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![save_file, page_ready, quit_app])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !ALLOW_CLOSE.load(Ordering::SeqCst) && PAGE_READY.load(Ordering::SeqCst) {
                    let now = now_ms();
                    let asked = ASKED_AT.load(Ordering::SeqCst);
                    if asked != 0 && now.saturating_sub(asked) < 4000 {
                        return; // second close while the page is silent: let it close
                    }
                    ASKED_AT.store(now, Ordering::SeqCst);
                    api.prevent_close();
                    let _ = window.emit("maaplekh-close-requested", ());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running MaapLekh");
}
