//! Coyote Setup: the installer, built on Tauri 2 with the same React UI toolkit, themes and fonts as Coyote Studio.
pub mod install;
pub mod manifest;
pub mod pathedit;
pub mod payload;
#[cfg(windows)]
mod win;

use install::Options;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

type R<T> = Result<T, String>;

fn exe() -> R<PathBuf> {
    std::env::current_exe().map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct State {
    /// "install" or "uninstall" (the copy of this program inside the install folder, or `--uninstall`)
    mode: String,
    manifest: Option<manifest::Manifest>,
    /// components whose files are not in the payload
    missing: Vec<String>,
    default_dir: String,
    /// where Coyote already is, when it is
    installed_dir: Option<String>,
    error: Option<String>,
    platform: String,
}

#[cfg(windows)]
fn installed() -> Option<String> {
    win::installed_dir()
}
#[cfg(not(windows))]
fn installed() -> Option<String> {
    None
}

#[tauri::command]
fn setup_state() -> R<State> {
    let exe = exe()?;
    let name = exe.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let uninstall = std::env::args().any(|a| a == "--uninstall" || a == "/uninstall") || name == "uninstall.exe";
    let mut st = State { mode: if uninstall { "uninstall" } else { "install" }.into(), manifest: None, missing: vec![], default_dir: install::default_dir().to_string_lossy().into(), installed_dir: installed(), error: None, platform: std::env::consts::OS.into() };
    if uninstall {
        if st.installed_dir.is_none() {
            st.installed_dir = exe.parent().map(|p| p.to_string_lossy().into());
        }
        return Ok(st);
    }
    match payload::Payload::locate(&exe).and_then(|mut p| {
        let m = manifest::parse(&p.read_text("components.json")?)?;
        let missing = m.components.iter().filter(|c| p.size_of(&c.id) == 0).map(|c| c.id.clone()).collect::<Vec<_>>();
        Ok((m, missing))
    }) {
        Ok((m, missing)) => {
            st.manifest = Some(m);
            st.missing = missing;
        }
        Err(e) => st.error = Some(e),
    }
    Ok(st)
}

#[tauri::command]
fn pick_dir() -> Option<String> {
    rfd::FileDialog::new().pick_folder().map(|p| p.to_string_lossy().into())
}

/// Free space and size check shown before installing.
#[tauri::command]
fn components_size(components: Vec<String>) -> R<u64> {
    let exe = exe()?;
    let mut p = payload::Payload::locate(&exe)?;
    let m = manifest::parse(&p.read_text("components.json")?)?;
    Ok(manifest::resolve(&m, &components)?.iter().map(|c| p.size_of(&c.id)).sum())
}

fn studio_settings_file() -> Option<PathBuf> {
    let base = std::env::var_os("APPDATA").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("dev.coyote.studio").join("settings.json"))
}

#[tauri::command]
async fn run_install(app: AppHandle, opts: Options) -> R<Value> {
    let exe = exe()?;
    let h = app.clone();
    let r = tauri::async_runtime::spawn_blocking(move || -> R<Value> {
        let mut last = -1.0f32;
        let report = install::extract_all(&exe, &opts, &mut |f, t| {
            if (f - last).abs() >= 0.002 || f >= 1.0 {
                last = f;
                let _ = h.emit("setup:progress", json!({ "fraction": f, "text": t }));
            }
        })?;
        let mut warnings: Vec<String> = Vec::new();
        if report.studio {
            if let Some(f) = studio_settings_file() {
                if let Err(e) = install::write_studio_settings(&f, &opts) {
                    warnings.push(format!("Could not save your theme choice for Studio: {e}"));
                }
            }
        }
        #[cfg(windows)]
        {
            let version = std::fs::read_to_string(Path::new(&opts.dir).join("VERSION")).unwrap_or_default().trim().to_string();
            warnings.extend(win::register(Path::new(&opts.dir), &opts, &version, report.studio)?);
        }
        Ok(json!({ "files": report.files, "components": report.components, "studio": report.studio, "warnings": warnings }))
    })
    .await
    .map_err(|e| e.to_string())?;
    r
}

#[tauri::command]
fn launch_studio(dir: String) -> R<()> {
    let exe = Path::new(&dir).join("studio").join(if cfg!(windows) { "CoyoteStudio.exe" } else { "CoyoteStudio" });
    std::process::Command::new(&exe).current_dir(&dir).spawn().map_err(|e| format!("Cannot start {}: {e}", exe.display()))?;
    Ok(())
}

#[tauri::command]
fn run_uninstall(dir: String) -> R<()> {
    let d = PathBuf::from(&dir);
    #[cfg(windows)]
    win::unregister(&d);
    // the running uninstall.exe cannot delete itself: a detached command waits a moment and then removes the whole folder
    if d.join("uninstall.exe").exists() && (d.join("bin").exists() || d.join("VERSION").exists()) {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("cmd").args(["/C", "ping -n 3 127.0.0.1 >nul & rmdir /s /q"]).arg(&d).creation_flags(0x0800_0000).spawn();
        }
        #[cfg(not(windows))]
        let _ = std::fs::remove_dir_all(&d);
        Ok(())
    } else {
        Err(format!("{} does not look like a Coyote install folder, so nothing was deleted.", d.display()))
    }
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![setup_state, pick_dir, components_size, run_install, launch_studio, run_uninstall, quit])
        .run(tauri::generate_context!())
        .expect("error while running Coyote Setup");
}
