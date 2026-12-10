//! Project helpers: the project file (<Name>.cyproj or packages.json), build settings, directory listing.
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

pub fn project_file_in(dir: &Path) -> Option<PathBuf> {
    let p = dir.join("packages.json");
    if p.is_file() {
        return Some(p);
    }
    let mut c: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().map(|x| x.eq_ignore_ascii_case("cyproj")).unwrap_or(false))
        .collect();
    c.sort();
    c.into_iter().next()
}

/// `start` may be a folder, a file inside a project, or the project file itself.
pub fn find_project_root(start: &Path) -> Option<PathBuf> {
    let mut dir = if start.is_dir() { start.to_path_buf() } else { start.parent()?.to_path_buf() };
    loop {
        if project_file_in(&dir).is_some() {
            return Some(dir);
        }
        if !dir.pop() {
            return None;
        }
    }
}

/// The solution of a folder: its only `*.cysln` file, read for the Solution view. `None` when the folder has none.
/// Errors in the file are reported in `error` (the toolchain's own validation is `cpx check`).
pub fn read_solution(dir: &Path) -> Option<Value> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().map(|x| x.eq_ignore_ascii_case("cysln")).unwrap_or(false))
        .collect();
    files.sort();
    let file = files.into_iter().next()?;
    let fs = file.to_string_lossy().into_owned();
    let fail = |e: String| Some(json!({"file": fs, "name": file.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), "startup": "", "projects": [], "error": e}));
    let text = match std::fs::read_to_string(&file) { Ok(t) => t, Err(e) => return fail(e.to_string()) };
    let v: Value = match crate::projectxml::parse_solution(&text) { Ok(v) => v, Err(e) => return fail(e) };
    let mut projects = Vec::new();
    for p in v.get("projects").and_then(Value::as_array).cloned().unwrap_or_default() {
        let Some(path) = p.as_str() else { continue };
        let candidate = dir.join(path);
        let pdir = if candidate.is_file() { candidate.parent().map(Path::to_path_buf).unwrap_or_else(|| dir.to_path_buf()) } else { candidate };
        let info = read_manifest(&pdir);
        let m = info.manifest.unwrap_or(Value::Null);
        projects.push(json!({
            "path": path,
            "dir": pdir.to_string_lossy(),
            "name": m.get("name").and_then(Value::as_str).unwrap_or(path),
            "type": m.get("type").and_then(Value::as_str).unwrap_or("app"),
            "projectType": m.get("projectType").and_then(Value::as_str).unwrap_or(""),
            "requires": m.get("requires").cloned().unwrap_or(json!([])),
            "ok": info.ok,
        }));
    }
    Some(json!({
        "file": fs,
        "name": v.get("name").and_then(Value::as_str).unwrap_or(""),
        "startup": v.get("startup").and_then(Value::as_str).unwrap_or(""),
        "projects": projects,
        "error": Value::Null,
    }))
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BuildSettings {
    pub has_output: bool,
    pub directory: String,
    pub name: String,
    pub kind: String,
    pub mode: String,
    pub keep_unused: bool,
    pub file: String,
    pub args: Vec<String>,
}

pub fn settings_of(m: &Value) -> BuildSettings {
    let out = m.get("output").and_then(Value::as_object);
    let kind = if out.and_then(|o| o.get("kind")).and_then(Value::as_str) == Some("ml") { "ml" } else { "native" };
    let name = out.and_then(|o| o.get("name")).and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| m.get("name").and_then(Value::as_str).unwrap_or("app").to_string());
    let dir = out.and_then(|o| o.get("directory")).and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("bin").to_string();
    let ext = if kind == "ml" { ".ml" } else if cfg!(windows) { ".exe" } else { "" };
    BuildSettings {
        has_output: out.is_some(),
        directory: dir.clone(),
        name: name.clone(),
        kind: kind.to_string(),
        mode: out.and_then(|o| o.get("mode")).and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or("auto").to_string(),
        keep_unused: out.and_then(|o| o.get("keepUnused")).and_then(Value::as_bool).unwrap_or(false),
        file: format!("{}/{}{}", dir, name, ext),
        args: m.get("run").and_then(|r| r.get("args")).and_then(Value::as_array).map(|a| a.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect()).unwrap_or_default(),
    }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ManifestInfo {
    pub ok: bool,
    pub file: Option<String>,
    pub kind: Option<String>,
    pub manifest: Option<Value>,
    pub entry: String,
    pub workflows: Vec<String>,
    pub settings: Option<BuildSettings>,
    pub error: Option<String>,
}

pub fn read_manifest(root: &Path) -> ManifestInfo {
    let bad = |file: Option<String>, e: String| ManifestInfo { ok: false, file, kind: None, manifest: None, entry: "app.coy".into(), workflows: vec![], settings: None, error: Some(e) };
    let Some(file) = project_file_in(root) else { return bad(None, "no project file".into()) };
    let fs = file.to_string_lossy().into_owned();
    let text = match std::fs::read_to_string(&file) {
        Ok(t) => t,
        Err(e) => return bad(Some(fs), e.to_string()),
    };
    let m: Value = match crate::projectxml::parse_project(&text) {
        Ok(v) => v,
        Err(e) => return bad(Some(fs), e.to_string()),
    };
    ManifestInfo {
        ok: true,
        kind: Some(if fs.to_lowercase().ends_with(".cyproj") { "cyproj" } else { "packages" }.into()),
        entry: m.get("entry").and_then(Value::as_str).unwrap_or("app.coy").to_string(),
        workflows: m.get("workflows").and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default(),
        settings: Some(settings_of(&m)),
        manifest: Some(m),
        file: Some(fs),
        error: None,
    }
}

/// Writes edited properties into the project file, keeping every key Studio does not manage.
pub fn save_project(root: &Path, patch: &Value) -> Result<ManifestInfo, String> {
    let file = project_file_in(root).ok_or("this folder has no project file")?;
    let mut m: Value = crate::projectxml::parse_project(&std::fs::read_to_string(&file).map_err(|e| e.to_string())?)?;
    let obj = m.as_object_mut().ok_or("the project file is not a JSON object")?;
    for k in ["name", "version", "type", "entry", "description", "projectType"] {
        if let Some(v) = patch.get(k).and_then(Value::as_str) {
            if v.is_empty() && matches!(k, "description" | "version" | "projectType") {
                obj.remove(k);
            } else {
                obj.insert(k.into(), json!(v));
            }
        }
    }
    if let Some(a) = patch.get("requires").and_then(Value::as_array) {
        if a.is_empty() {
            obj.remove("requires");
        } else {
            obj.insert("requires".into(), Value::Array(a.iter().map(|x| json!(x.as_str().unwrap_or(""))).collect()));
        }
    }
    if let Some(po) = patch.get("output").and_then(Value::as_object) {
        let mut o: Map<String, Value> = obj.get("output").and_then(Value::as_object).cloned().unwrap_or_default();
        for k in ["directory", "name", "kind", "mode", "keepUnused"] {
            if let Some(v) = po.get(k) {
                o.insert(k.into(), v.clone());
            }
        }
        obj.insert("output".into(), Value::Object(o));
    }
    if let Some(a) = patch.get("run").and_then(|r| r.get("args")).and_then(Value::as_array) {
        let mut r: Map<String, Value> = obj.get("run").and_then(Value::as_object).cloned().unwrap_or_default();
        r.insert("args".into(), Value::Array(a.iter().map(|x| json!(x.as_str().unwrap_or(""))).collect()));
        obj.insert("run".into(), Value::Object(r));
    }
    if let Some(pa) = patch.get("application").and_then(Value::as_object) {
        let mut a: Map<String, Value> = obj.get("application").and_then(Value::as_object).cloned().unwrap_or_default();
        for k in ["assemblyName", "title", "company", "product", "version", "fileVersion", "copyright", "trademark", "description", "comments", "icon"] {
            if let Some(v) = pa.get(k).and_then(Value::as_str) {
                if v.is_empty() { a.remove(k); } else { a.insert(k.into(), json!(v)); }
            }
        }
        if a.is_empty() { obj.remove("application"); } else { obj.insert("application".into(), Value::Object(a)); }
    }
    std::fs::write(&file, crate::projectxml::project_text_for(&file, &m)).map_err(|e| e.to_string())?;
    Ok(read_manifest(root))
}

/// A .cyproj for a folder that has none.
pub fn create_project_file(dir: &Path, name: &str, entry: &str) -> Result<PathBuf, String> {
    let file = dir.join(format!("{name}.cyproj"));
    if file.exists() {
        return Err(format!("{name}.cyproj already exists"));
    }
    let m = json!({ "schemaVersion": 1, "name": name, "version": "1.0.0", "type": "app", "entry": entry, "description": "",
        "output": { "directory": "bin", "name": name, "kind": "native", "mode": "auto", "keepUnused": false }, "run": { "args": [] } });
    std::fs::write(&file, crate::projectxml::project_to_xml(&m)).map_err(|e| e.to_string())?;
    Ok(file)
}

/// Deletes a whole project or solution folder from disk (Start page: "Delete"). Refuses anything that is not clearly one:
/// the folder must hold a .cyproj, .cysln or packages.json, be at least three levels deep, and not be the user's home folder.
pub fn delete_project_folder(dir: &Path, home: &Path) -> Result<(), String> {
    let dir = dir.canonicalize().map_err(|e| e.to_string())?;
    if dir.components().count() < 4 || dir == home.canonicalize().unwrap_or_else(|_| home.to_path_buf()) {
        return Err("This folder is too close to the top of the disk to delete from here.".into());
    }
    let has_project = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .any(|e| {
            let n = e.file_name().to_string_lossy().to_lowercase();
            n.ends_with(".cyproj") || n.ends_with(".cysln") || n == "packages.json"
        });
    if !has_project {
        return Err("This folder has no .cyproj, .cysln or packages.json file, so it is not deleted.".into());
    }
    std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())
}

/// Removes build results: the hidden .coyote/out folder and the configured output file / library file.
pub fn clean_project(root: &Path) -> Vec<String> {
    let mut removed = Vec::new();
    let mut rm = |p: PathBuf| {
        if p.exists() {
            let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
            removed.push(p.to_string_lossy().into_owned());
        }
    };
    rm(root.join(".coyote").join("out"));
    let info = read_manifest(root);
    if let (true, Some(m), Some(s)) = (info.ok, info.manifest.as_ref(), info.settings.as_ref()) {
        if m.get("type").and_then(Value::as_str) == Some("library") {
            rm(root.join("out").join(format!("{}.lib", m.get("name").and_then(Value::as_str).unwrap_or("").to_lowercase())));
        } else {
            rm(root.join(&s.file));
        }
    }
    removed
}

const HIDDEN: [&str; 5] = [".git", "node_modules", ".coyote", ".vs", ".idea"];

#[derive(Serialize, Debug, PartialEq)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub dir: bool,
}

/// One directory level, folders first. Hidden build folders and Studio's temp files are skipped.
pub fn list_dir(dir: &Path) -> Vec<Entry> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut v: Vec<Entry> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if HIDDEN.contains(&name.as_str()) || name.starts_with(".~studio-") {
                return None;
            }
            let is_dir = e.path().is_dir();
            Some(Entry { name, path: e.path().to_string_lossy().into_owned(), dir: is_dir })
        })
        .collect();
    v.sort_by(|a, b| b.dir.cmp(&a.dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proj() -> tempfile::TempDir {
        let d = tempfile::tempdir().unwrap();
        create_project_file(d.path(), "Demo", "src/main.coy").unwrap();
        std::fs::create_dir_all(d.path().join("src")).unwrap();
        std::fs::write(d.path().join("src/main.coy"), "").unwrap();
        d
    }

    #[test]
    fn project_folders_are_deleted_only_when_they_are_projects() {
        let d = tempfile::tempdir().unwrap();
        let home = d.path().join("home");
        let deep = home.join("a").join("b");
        std::fs::create_dir_all(&deep).unwrap();
        assert!(delete_project_folder(&deep, &home).is_err(), "no project file");
        std::fs::write(deep.join("X.cyproj"), "<Project/>").unwrap();
        std::fs::write(deep.join("keep.txt"), "x").unwrap();
        assert!(delete_project_folder(&home, &home).is_err(), "the home folder");
        delete_project_folder(&deep, &home).unwrap();
        assert!(!deep.exists());
    }

    #[test]
    fn solution_is_read() {
        let d = tempfile::tempdir().unwrap();
        assert!(read_solution(d.path()).is_none());
        std::fs::create_dir_all(d.path().join("App")).unwrap();
        create_project_file(&d.path().join("App"), "App", "src/main.coy").unwrap();
        std::fs::write(d.path().join("Suite.cysln"), r#"{"schemaVersion":1,"name":"Suite","projects":["App"],"startup":"App"}"#).unwrap();
        let v = read_solution(d.path()).unwrap();
        assert_eq!(v["name"], "Suite");
        assert_eq!(v["startup"], "App");
        assert_eq!(v["projects"][0]["name"], "App");
        assert_eq!(v["projects"][0]["ok"], true);
        std::fs::write(d.path().join("Suite.cysln"), "{").unwrap();
        assert!(read_solution(d.path()).unwrap()["error"].is_string());
    }

    #[test]
    fn manifest_and_settings() {
        let d = proj();
        let i = read_manifest(d.path());
        assert!(i.ok && i.entry == "src/main.coy" && i.kind.as_deref() == Some("cyproj"));
        let s = i.settings.unwrap();
        assert_eq!((s.directory.as_str(), s.name.as_str(), s.kind.as_str()), ("bin", "Demo", "native"));
        assert_eq!(find_project_root(&d.path().join("src/main.coy")).unwrap(), d.path());
    }

    #[test]
    fn save_keeps_unmanaged_keys() {
        let d = proj();
        let f = d.path().join("Demo.cyproj");
        let mut m: Value = crate::projectxml::parse_project(&std::fs::read_to_string(&f).unwrap()).unwrap();
        m["projectType"] = json!("windows-app-vui");
        std::fs::write(&f, m.to_string()).unwrap();
        let i = save_project(d.path(), &json!({"version": "2.0.0", "description": "", "output": {"kind": "ml"}, "requires": ["VisionUI"], "evil": 1})).unwrap();
        let m = i.manifest.unwrap();
        assert_eq!(m["version"], "2.0.0");
        assert!(std::fs::read_to_string(&f).unwrap().starts_with("<?xml"), "an old JSON project is saved as XML");
        assert_eq!(m["projectType"], "windows-app-vui");
        assert!(m.get("evil").is_none() && m.get("description").is_none());
        assert_eq!(m["requires"][0], "VisionUI");
        assert_eq!(i.settings.unwrap().kind, "ml");
    }

    #[test]
    fn save_application_section() {
        let d = proj();
        let i = save_project(d.path(), &json!({"application": {"assemblyName": "MyDemo", "company": "Acme", "icon": "logo.ico", "bogus": "x"}})).unwrap();
        let a = &i.manifest.unwrap()["application"];
        assert_eq!(a["assemblyName"], "MyDemo");
        assert!(a.get("bogus").is_none());
        assert!(std::fs::read_to_string(d.path().join("Demo.cyproj")).unwrap().contains("<Application"));
        let i = save_project(d.path(), &json!({"application": {"assemblyName": "", "company": "", "icon": ""}})).unwrap();
        assert!(i.manifest.unwrap().get("application").is_none());
    }

    #[test]
    fn list_and_clean() {
        let d = proj();
        std::fs::create_dir_all(d.path().join(".coyote/out")).unwrap();
        std::fs::create_dir_all(d.path().join("node_modules")).unwrap();
        let l = list_dir(d.path());
        assert_eq!(l.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["src", "Demo.cyproj"]);
        assert_eq!(clean_project(d.path()).len(), 1);
        assert!(create_project_file(d.path(), "Demo", "x").is_err());
    }
}
