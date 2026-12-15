// glance — Tauri v2 shell around the web app.
// Two native jobs:
//  1. Launch/association: read file paths and hand them to the frontend
//     (get_launch_files command / open-files event).
//  2. Live-reload: watch the current file's folder and emit file-changed when
//     it's modified on disk (external editor), so the frontend re-renders.
//  3. Updates: check GitHub for a newer release, download and verify it in the
//     background, and install it when the reader clicks the update button.

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize, Clone)]
struct OpenedFile {
    name: String,
    text: String,
    path: String,
}

/// Holds the active watcher so it stays alive; replaced when a new file is watched.
struct WatchState(Mutex<Option<RecommendedWatcher>>);
struct FileAccess(Mutex<HashSet<PathBuf>>);

fn allow_file(app: &tauri::AppHandle, path: &PathBuf) {
    app.state::<FileAccess>().0.lock().unwrap().insert(path.clone());
}

fn read_opened(path: &PathBuf) -> Option<OpenedFile> {
    let path = std::fs::canonicalize(path).ok()?;
    let text = std::fs::read_to_string(&path).ok()?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "untitled.md".to_string());
    Some(OpenedFile {
        name,
        text,
        path: path.to_string_lossy().to_string(),
    })
}

/// Read every file path passed on the command line or through an OS file
/// association (skips flags). Relative paths resolve against `base`, the folder
/// the launch came from, which differs from ours when a second launch forwards
/// its arguments to the running instance.
fn files_from_args(args: &[String], base: &Path) -> Vec<OpenedFile> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter_map(|a| read_opened(&base.join(a)))
        .collect()
}

/// Called by the frontend on startup to pick up launched files.
#[tauri::command]
fn get_launch_files(app: tauri::AppHandle) -> Vec<OpenedFile> {
    let cwd = std::env::current_dir().unwrap_or_default();
    let files = files_from_args(&std::env::args().collect::<Vec<_>>(), &cwd);
    for file in &files { allow_file(&app, &PathBuf::from(&file.path)); }
    files
}

const OPENABLE: [&str; 6] = ["md", "markdown", "mdown", "mkd", "mdx", "txt"];

/// Reopen a document glance remembered (recent files, last session). Only
/// existing markdown or text files, so this can't be used to read anything else.
#[tauri::command]
async fn open_path(app: tauri::AppHandle, path: String) -> Result<OpenedFile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = std::fs::canonicalize(&path).map_err(|_| "File no longer exists".to_string())?;
        let openable = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| OPENABLE.contains(&e.to_ascii_lowercase().as_str()));
        if !openable || !path.is_file() {
            return Err("Not a markdown file".to_string());
        }
        let file = read_opened(&path).ok_or("Could not read file")?;
        allow_file(&app, &PathBuf::from(&file.path));
        Ok(file)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_native_file(app: tauri::AppHandle) -> Result<Option<OpenedFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app.dialog().file()
            .add_filter("Markdown", &OPENABLE)
            .blocking_pick_file();
        let Some(picked) = picked else { return Ok(None) };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        let file = read_opened(&path).ok_or("Could not read file")?;
        allow_file(&app, &PathBuf::from(&file.path));
        Ok(Some(file))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_native_file(
    app: tauri::AppHandle,
    path: Option<String>,
    name: String,
    text: String,
) -> Result<Option<OpenedFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = if let Some(path) = path {
            let target = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
            if !app.state::<FileAccess>().0.lock().unwrap().contains(&target) {
                return Err("File is not open in glance".to_string());
            }
            target
        } else {
            // A diagram saved from the full view is an SVG; anything else is markdown.
            let dialog = if name.to_ascii_lowercase().ends_with(".svg") {
                app.dialog().file().add_filter("SVG image", &["svg"])
            } else {
                app.dialog().file().add_filter("Markdown", &OPENABLE)
            };
            let picked = dialog.set_file_name(name.clone()).blocking_save_file();
            let Some(picked) = picked else { return Ok(None) };
            picked.into_path().map_err(|e| e.to_string())?
        };
        std::fs::write(&target, &text).map_err(|e| e.to_string())?;
        let file = read_opened(&target).ok_or("Could not reopen saved file")?;
        allow_file(&app, &PathBuf::from(&file.path));
        Ok(Some(file))
    }).await.map_err(|e| e.to_string())?
}

/// Watch `path`'s parent directory and emit `file-changed` when that file is
/// modified. Watching the directory (not the file) survives atomic saves where
/// editors write a temp file and rename over the original. Replaces any prior watch.
#[tauri::command]
fn watch_file(
    app: tauri::AppHandle,
    state: tauri::State<WatchState>,
    path: String,
) -> Result<Option<OpenedFile>, String> {
    let target = PathBuf::from(&path);
    let target = std::fs::canonicalize(target).map_err(|e| e.to_string())?;
    if !app.state::<FileAccess>().0.lock().unwrap().contains(&target) {
        return Err("File is not open in glance".to_string());
    }
    let dir = target
        .parent()
        .map(|p| p.to_path_buf())
        .ok_or("file has no parent directory")?;
    let target_for_cb = target.clone();
    let app_for_cb = app.clone();

    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else { return };
        if !matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_)) {
            return;
        }
        if event.paths.iter().any(|p| p == &target_for_cb) {
            if let Some(file) = read_opened(&target_for_cb) {
                let _ = app_for_cb.emit("file-changed", file);
            }
        }
    })
    .map_err(|e| e.to_string())?;

    watcher
        .watch(&dir, RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;
    *state.0.lock().unwrap() = Some(watcher);
    Ok(read_opened(&target))
}

/// The update side. The frontend decides when to check (and whether at all:
/// with automatic updates off glance makes no network requests), so these
/// commands only do what they are asked. A check that finds a newer version
/// downloads it straight away; the package's signature is verified against the
/// public key in tauri.conf.json before `update_check` reports it ready, so
/// the button never offers something that can't install.
#[cfg(desktop)]
mod updates {
    use serde::Serialize;
    use std::sync::Mutex;
    use tauri::Manager;
    use tauri_plugin_updater::{Update, UpdaterExt};

    /// A verified package waiting for the reader to restart.
    pub struct Pending(pub Mutex<Option<(Update, Vec<u8>)>>);

    #[derive(Serialize, Clone)]
    pub struct Ready {
        version: String,
        notes: Option<String>,
    }

    fn ready(update: &Update) -> Ready {
        Ready { version: update.version.clone(), notes: update.body.clone() }
    }

    /// Whether this copy can replace itself. On Windows only the installed copy
    /// can (the installer leaves uninstall.exe beside it); the portable zip and
    /// an MSI install can't, so they never check. Elsewhere, always.
    #[tauri::command]
    pub fn update_supported() -> bool {
        if cfg!(windows) {
            return std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(|dir| dir.join("uninstall.exe").is_file()))
                .unwrap_or(false);
        }
        true
    }

    /// Returns the ready version, or None when glance is up to date.
    #[tauri::command]
    pub async fn update_check(app: tauri::AppHandle) -> Result<Option<Ready>, String> {
        if let Some((update, _)) = app.state::<Pending>().0.lock().unwrap().as_ref() {
            return Ok(Some(ready(update)));
        }
        let updater = app.updater().map_err(|e| e.to_string())?;
        let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
            return Ok(None);
        };
        // download() verifies the signature before it returns the bytes.
        let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
        let info = ready(&update);
        *app.state::<Pending>().0.lock().unwrap() = Some((update, bytes));
        Ok(Some(info))
    }

    /// Install the waiting package and restart into it. On Windows install()
    /// hands over to the installer and exits glance itself; on macOS and Linux
    /// the files are replaced in place and glance restarts.
    #[tauri::command]
    pub fn update_install(app: tauri::AppHandle) -> Result<(), String> {
        let pending = app.state::<Pending>().0.lock().unwrap().take();
        let Some((update, bytes)) = pending else {
            return Err("No update is ready".to_string());
        };
        if let Err(e) = update.install(&bytes) {
            // Keep it, so the button can try again.
            let message = e.to_string();
            *app.state::<Pending>().0.lock().unwrap() = Some((update, bytes));
            return Err(message);
        }
        app.restart();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Single instance first: a second launch forwards its args instead of
        // opening a new window.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let files = files_from_args(&argv, Path::new(&cwd));
            for file in &files { allow_file(app, &PathBuf::from(&file.path)); }
            if !files.is_empty() { let _ = app.emit("open-files", files); }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.manage(updates::Pending(Mutex::new(None)));
            }
            Ok(())
        })
        .manage(WatchState(Mutex::new(None)))
        .manage(FileAccess(Mutex::new(HashSet::new())))
        .invoke_handler(tauri::generate_handler![
            get_launch_files, open_path, open_native_file, save_native_file, watch_file,
            #[cfg(desktop)] updates::update_supported,
            #[cfg(desktop)] updates::update_check,
            #[cfg(desktop)] updates::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("error while running glance");
}
