//! Finds the Coyote toolchain (coyote, pvm, cpm, cpx, cdt, coyote-llvm).
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub const TOOLS: [&str; 6] = ["coyote", "pvm", "cpm", "cpx", "cdt", "coyote-llvm"];
const REQUIRED: [&str; 2] = ["coyote", "pvm"];

#[derive(Serialize, Clone, Default, Debug)]
pub struct Toolchain {
    pub dir: Option<String>,
    pub tools: BTreeMap<String, String>,
    pub missing: Vec<String>,
}

pub fn exe_name(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

fn is_file(p: &Path) -> bool {
    p.metadata().map(|m| m.is_file()).unwrap_or(false)
}

/// Folders searched, in order: the user's setting, COYOTE_BIN, the installed layout ({app}\studio\CoyoteStudio.exe next to
/// {app}\bin), a development build next to the repository, and PATH.
pub fn candidate_dirs(settings_dir: &str, exe: &Path, path_var: &str, coyote_bin: Option<&str>) -> Vec<PathBuf> {
    let mut v = Vec::new();
    if !settings_dir.is_empty() {
        v.push(PathBuf::from(settings_dir));
    }
    if let Some(b) = coyote_bin {
        if !b.is_empty() {
            v.push(PathBuf::from(b));
        }
    }
    if let Some(app) = exe.parent() {
        if let Some(root) = app.parent() {
            v.push(root.join("bin"));
            if let Some(repo) = root.parent() {
                v.push(repo.join("bin"));
                v.push(repo.join("build"));
            }
        }
    }
    for d in std::env::split_paths(path_var) {
        if !d.as_os_str().is_empty() {
            v.push(d);
        }
    }
    v
}

pub fn find_toolchain(dirs: &[PathBuf]) -> Toolchain {
    for d in dirs {
        if REQUIRED.iter().all(|t| is_file(&d.join(exe_name(t)))) {
            let mut tools = BTreeMap::new();
            let mut missing = Vec::new();
            for t in TOOLS {
                let p = d.join(exe_name(t));
                if is_file(&p) {
                    tools.insert(t.to_string(), p.to_string_lossy().into_owned());
                } else {
                    missing.push(t.to_string());
                }
            }
            return Toolchain { dir: Some(d.to_string_lossy().into_owned()), tools, missing };
        }
    }
    Toolchain { dir: None, tools: BTreeMap::new(), missing: TOOLS.iter().map(|s| s.to_string()).collect() }
}

pub fn discover(settings_dir: &str) -> Toolchain {
    let exe = std::env::current_exe().unwrap_or_default();
    let path = std::env::var("PATH").unwrap_or_default();
    let bin = std::env::var("COYOTE_BIN").ok();
    find_toolchain(&candidate_dirs(settings_dir, &exe, &path, bin.as_deref()))
}

impl Toolchain {
    pub fn need(&self, name: &str) -> Result<String, String> {
        self.tools
            .get(name)
            .cloned()
            .ok_or_else(|| format!("The Coyote tool '{name}' was not found. Install Coyote (or set the toolchain folder in Settings)."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_dir_with_required_tools_in_order() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        std::fs::write(a.path().join(exe_name("coyote")), "").unwrap(); // only one of the two required
        for t in ["coyote", "pvm", "cpm"] {
            std::fs::write(b.path().join(exe_name(t)), "").unwrap();
        }
        let tc = find_toolchain(&[a.path().to_path_buf(), b.path().to_path_buf()]);
        assert_eq!(tc.dir.as_deref(), Some(b.path().to_str().unwrap()));
        assert!(tc.tools.contains_key("cpm") && !tc.tools.contains_key("cdt"));
        assert!(tc.missing.contains(&"cdt".to_string()));
        assert!(tc.need("cdt").is_err());
    }

    #[test]
    fn none_found() {
        let tc = find_toolchain(&[PathBuf::from("/definitely/not/here")]);
        assert!(tc.dir.is_none() && tc.missing.len() == TOOLS.len());
    }

    #[test]
    fn candidates_start_with_setting() {
        let v = candidate_dirs("/x", Path::new("/app/studio/CoyoteStudio"), "/usr/bin", Some("/y"));
        assert_eq!(v[0], PathBuf::from("/x"));
        assert_eq!(v[1], PathBuf::from("/y"));
        assert!(v.contains(&PathBuf::from("/app/bin")));
        assert_eq!(v.last().unwrap(), &PathBuf::from("/usr/bin"));
    }
}
