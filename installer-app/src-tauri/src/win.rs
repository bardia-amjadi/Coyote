//! Windows-only parts: registry (uninstall entry, file types, PATH) and shortcuts. Per-user only, so no administrator rights are needed.
//! NOT compiled or run on Linux (see docs/installer.md): the Windows CI job builds it, and a person has to try it once on Windows.
use crate::{install::Options, pathedit};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use winreg::{enums::*, RegKey};

const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Coyote";
const CLASS: &str = r"Software\Classes\Coyote.Source";
const EXTS: [&str; 4] = [".coy", ".cyproj", ".cysln", ".cytpl"];
const NO_WINDOW: u32 = 0x0800_0000;

fn hkcu() -> RegKey {
    RegKey::predef(HKEY_CURRENT_USER)
}

fn set(path: &str, name: &str, value: &str) -> Result<(), String> {
    let (k, _) = hkcu().create_subkey(path).map_err(|e| format!("registry {path}: {e}"))?;
    k.set_value(name, &value.to_string()).map_err(|e| format!("registry {path}: {e}"))
}

/// Runs a PowerShell snippet; values reach it through environment variables, never through the command text.
fn powershell(script: &str, env: &[(&str, &str)]) -> Result<(), String> {
    let mut c = Command::new("powershell");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]).creation_flags(NO_WINDOW);
    for (k, v) in env {
        c.env(k, v);
    }
    let out = c.output().map_err(|e| format!("cannot run powershell: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn user_path() -> String {
    hkcu().open_subkey("Environment").and_then(|k| k.get_value::<String, _>("Path")).unwrap_or_default()
}

fn set_user_path(v: &str) -> Result<(), String> {
    // .NET writes the value as REG_EXPAND_SZ and tells running programs about the change
    powershell("[Environment]::SetEnvironmentVariable('Path', $env:COYOTE_NEW_PATH, 'User')", &[("COYOTE_NEW_PATH", v)])
}

fn shortcut(link: &Path, target: &Path, work: &Path) -> Result<(), String> {
    powershell(
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:COYOTE_LNK); $s.TargetPath=$env:COYOTE_TARGET; $s.WorkingDirectory=$env:COYOTE_WORK; $s.Save()",
        &[("COYOTE_LNK", &link.to_string_lossy()), ("COYOTE_TARGET", &target.to_string_lossy()), ("COYOTE_WORK", &work.to_string_lossy())],
    )
}

fn folder(special: &str) -> Option<std::path::PathBuf> {
    let out = Command::new("powershell").args(["-NoProfile", "-Command", &format!("[Environment]::GetFolderPath('{special}')")]).creation_flags(NO_WINDOW).output().ok()?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() { None } else { Some(s.into()) }
}

pub fn register(dir: &Path, o: &Options, version: &str, studio: bool) -> Result<Vec<String>, String> {
    let mut warnings = Vec::new();
    let d = dir.to_string_lossy();
    let uninstall = dir.join("uninstall.exe");
    set(UNINSTALL, "DisplayName", "Coyote")?;
    set(UNINSTALL, "DisplayVersion", version)?;
    set(UNINSTALL, "Publisher", "Coyote")?;
    set(UNINSTALL, "InstallLocation", &d)?;
    set(UNINSTALL, "DisplayIcon", &dir.join("coyote.ico").to_string_lossy())?;
    set(UNINSTALL, "UninstallString", &format!("\"{}\" --uninstall", uninstall.display()))?;
    let (k, _) = hkcu().create_subkey(UNINSTALL).map_err(|e| e.to_string())?;
    let _ = k.set_value("NoModify", &1u32);
    let _ = k.set_value("NoRepair", &1u32);

    let studio_exe = dir.join("studio").join("CoyoteStudio.exe");
    if o.task("assoc") {
        let opener = if studio && studio_exe.exists() { studio_exe.to_string_lossy().to_string() } else { "notepad.exe".to_string() };
        for e in EXTS {
            set(&format!(r"Software\Classes\{e}"), "", "Coyote.Source")?;
        }
        set(CLASS, "", "Coyote source file")?;
        set(&format!(r"{CLASS}\DefaultIcon"), "", &dir.join("coyote.ico").to_string_lossy())?;
        set(&format!(r"{CLASS}\shell\open\command"), "", &format!("\"{opener}\" \"%1\""))?;
    }
    if o.task("addtopath") {
        if let Err(e) = set_user_path(&pathedit::add_entry(&user_path(), &dir.join("bin").to_string_lossy())) {
            warnings.push(format!("Could not add Coyote to PATH: {e}"));
        }
    }
    if studio && studio_exe.exists() {
        for (task, special, name) in [("startmenu", "Programs", "Coyote Studio.lnk"), ("desktop", "Desktop", "Coyote Studio.lnk")] {
            if o.task(task) {
                match folder(special) {
                    Some(f) => {
                        if let Err(e) = shortcut(&f.join(name), &studio_exe, dir) {
                            warnings.push(format!("Could not create the {task} shortcut: {e}"));
                        }
                    }
                    None => warnings.push(format!("Could not find the {special} folder.")),
                }
            }
        }
    }
    Ok(warnings)
}

/// Undoes `register` (everything that is not a file in the install folder).
pub fn unregister(dir: &Path) {
    let _ = hkcu().delete_subkey_all(UNINSTALL);
    let _ = hkcu().delete_subkey_all(CLASS);
    for e in EXTS {
        // only drop an extension if it still points at us
        if let Ok(k) = hkcu().open_subkey(format!(r"Software\Classes\{e}")) {
            if k.get_value::<String, _>("").map(|v| v == "Coyote.Source").unwrap_or(false) {
                let _ = hkcu().delete_subkey_all(format!(r"Software\Classes\{e}"));
            }
        }
    }
    let cur = user_path();
    let next = pathedit::remove_entry(&cur, &dir.join("bin").to_string_lossy());
    if next != cur {
        let _ = set_user_path(&next);
    }
    for special in ["Programs", "Desktop"] {
        if let Some(f) = folder(special) {
            let _ = std::fs::remove_file(f.join("Coyote Studio.lnk"));
        }
    }
}

/// Where Coyote is installed, from the uninstall entry.
pub fn installed_dir() -> Option<String> {
    hkcu().open_subkey(UNINSTALL).and_then(|k| k.get_value::<String, _>("InstallLocation")).ok().filter(|s| !s.is_empty())
}
