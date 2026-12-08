//! The install itself, free of Tauri and (except `win`) free of Windows, so it is tested on any machine.
use crate::{manifest, payload::Payload};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub dir: String,
    pub components: Vec<String>,
    /// task ids: addtopath, assoc, startmenu, desktop
    pub tasks: Vec<String>,
    #[serde(default)]
    pub theme: String,
    #[serde(default)]
    pub accent: String,
    #[serde(default)]
    pub ui_font: String,
    #[serde(default)]
    pub code_font: String,
}

impl Options {
    pub fn task(&self, id: &str) -> bool {
        self.tasks.iter().any(|t| t == id)
    }
}

pub fn default_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share"))).unwrap_or_else(|| PathBuf::from("."));
    base.join("Coyote")
}

/// Merges the chosen look into Studio's settings.json so Studio starts the way the setup looked. Keeps every other key.
pub fn write_studio_settings(file: &Path, o: &Options) -> Result<(), String> {
    let mut m: Map<String, Value> = std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default();
    if !o.theme.is_empty() {
        m.insert("theme".into(), json!(o.theme));
    }
    m.insert("accentColor".into(), json!(if o.accent.starts_with('#') { o.accent.as_str() } else { "" }));
    m.insert("uiFontFamily".into(), json!(o.ui_font));
    m.insert("fontFamily".into(), json!(o.code_font));
    if let Some(d) = file.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(file, serde_json::to_string_pretty(&Value::Object(m)).unwrap_or_default()).map_err(|e| e.to_string())
}

#[derive(Debug)]
pub struct Report {
    pub files: usize,
    pub components: Vec<String>,
    pub studio: bool,
}

/// Extracts the chosen components into `opts.dir`. `progress(fraction, text)` is called as files are written.
pub fn extract_all(exe: &Path, opts: &Options, progress: &mut dyn FnMut(f32, &str)) -> Result<Report, String> {
    if opts.dir.trim().is_empty() {
        return Err("Pick an install folder first.".into());
    }
    let dir = PathBuf::from(&opts.dir);
    let mut p = Payload::locate(exe)?;
    let m = manifest::parse(&p.read_text("components.json")?)?;
    let list = manifest::resolve(&m, &opts.components)?;
    for c in &list {
        if p.size_of(&c.id) == 0 {
            return Err(format!("“{}” is not included in this setup{}.", c.title, if c.url.is_some() { " (it is a separate download)" } else { "" }));
        }
    }
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    let total: u64 = list.iter().map(|c| p.size_of(&c.id)).sum::<u64>().max(1);
    let mut done = 0u64;
    let mut files = 0;
    for c in &list {
        progress(done as f32 / total as f32, &format!("Installing {}…", c.title));
        let base = done;
        let mut last = 0.0f32;
        files += p.extract(&c.id, &dir, &mut |n| {
            done += n;
            let f = done as f32 / total as f32;
            if f - last > 0.004 {
                last = f;
                progress(f, &format!("Installing {}…", c.title));
            }
        })?;
        done = base + p.size_of(&c.id);
    }
    // the uninstaller: this program without the payload (the payload is only appended to the setup, so the stub is its first `base` bytes)
    let me = std::fs::read(exe).map_err(|e| e.to_string())?;
    let stub = if p.base > 0 && (p.base as usize) <= me.len() { &me[..p.base as usize] } else { &me[..] };
    std::fs::write(dir.join("uninstall.exe"), stub).map_err(|e| format!("Cannot write the uninstaller: {e}"))?;
    progress(1.0, "Finishing…");
    Ok(Report { files, studio: list.iter().any(|c| c.id == "studio"), components: list.iter().map(|c| c.id.clone()).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::payload::tests::make_zip;

    #[test]
    fn installs_selected_components_and_writes_uninstaller_without_payload() {
        let d = tempfile::tempdir().unwrap();
        let man = br#"{"product":"Coyote","version":"9.9.9","components":[
          {"id":"core","title":"Core","required":true},
          {"id":"studio","title":"Studio","needs":["core"]},
          {"id":"vision","title":"Vision","needs":["core"]},
          {"id":"native","title":"Native","needs":["core"],"url":"https://example/x.zip"}]}"#;
        let zip = make_zip(&[("components.json", man), ("core/bin/cpm.exe", b"cpm"), ("core/VERSION", b"9.9.9"), ("studio/studio/CoyoteStudio.exe", b"gui"), ("vision/libs/Vision.lib", b"v")], true);
        let stub = vec![b'M'; 3000];
        let exe = d.path().join("Coyote-Setup.exe");
        std::fs::write(&exe, [stub.clone(), zip].concat()).unwrap();
        let out = d.path().join("inst");
        let o = Options { dir: out.to_string_lossy().into(), components: vec!["studio".into()], tasks: vec![], ..Default::default() };
        let mut last = 0.0;
        let r = extract_all(&exe, &o, &mut |f, _| last = f).unwrap();
        assert_eq!(last, 1.0);
        assert!(r.studio);
        assert_eq!(r.components, ["core", "studio"]);
        assert!(out.join("bin/cpm.exe").exists() && out.join("studio/CoyoteStudio.exe").exists());
        assert!(!out.join("libs").exists());
        assert_eq!(std::fs::read(out.join("uninstall.exe")).unwrap(), stub);
        // a component with a download URL and no files is reported, not silently skipped
        let o2 = Options { dir: out.to_string_lossy().into(), components: vec!["native".into()], ..Default::default() };
        assert!(extract_all(&exe, &o2, &mut |_, _| {}).unwrap_err().contains("separate download"));
    }

    #[test]
    fn studio_settings_are_merged() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("cfg/settings.json");
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(&f, r#"{"recent":["/a"],"theme":"light"}"#).unwrap();
        write_studio_settings(&f, &Options { theme: "nord".into(), accent: "#ff0000".into(), ui_font: "Inter".into(), code_font: "".into(), ..Default::default() }).unwrap();
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!((v["theme"].as_str(), v["accentColor"].as_str(), v["uiFontFamily"].as_str()), (Some("nord"), Some("#ff0000"), Some("Inter")));
        assert_eq!(v["recent"][0], "/a");
    }
}
