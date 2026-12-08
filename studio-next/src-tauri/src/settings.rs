//! The small JSON settings file (theme, fonts, recent folders, toolchain folder, ...). Unknown keys are kept.
use serde_json::{json, Map, Value};
use std::path::PathBuf;

pub fn defaults() -> Map<String, Value> {
    let v = json!({
        "toolchainDir": "", "recent": [], "pinned": [], "theme": "midnight", "accentColor": "", "fontSize": 14, "fontFamily": "", "uiFontFamily": "", "uiFontSize": 13,
        "tabSize": 4, "minimap": true, "wordWrap": false, "autoSave": "off", "formatOnSave": false, "checkOnType": true,
        "lineNumbers": true, "stickyScroll": true, "ligatures": false, "breadcrumbs": true, "terminalFontSize": 13, "testerMode": false, "lastProjectDir": ""
    });
    v.as_object().cloned().unwrap_or_default()
}

pub struct Settings {
    pub file: PathBuf,
    pub data: Map<String, Value>,
}

impl Settings {
    pub fn load(file: PathBuf) -> Settings {
        let mut data = defaults();
        if let Ok(text) = std::fs::read_to_string(&file) {
            if let Ok(Value::Object(m)) = serde_json::from_str::<Value>(&text) {
                for (k, v) in m {
                    data.insert(k, v);
                }
            }
        }
        Settings { file, data }
    }
    pub fn get_str(&self, k: &str) -> String {
        self.data.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string()
    }
    pub fn set(&mut self, k: &str, v: Value) {
        self.data.insert(k.to_string(), v);
        self.save();
    }
    pub fn add_recent(&mut self, dir: &str) {
        let mut list: Vec<Value> = vec![Value::String(dir.to_string())];
        if let Some(Value::Array(old)) = self.data.get("recent") {
            list.extend(old.iter().filter(|d| d.as_str() != Some(dir)).cloned());
        }
        list.truncate(12);
        self.data.insert("recent".into(), Value::Array(list));
        self.save();
    }
    pub fn save(&self) {
        if let Some(dir) = self.file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(&self.file, serde_json::to_string_pretty(&Value::Object(self.data.clone())).unwrap_or_default());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_recent() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("s.json");
        let mut s = Settings::load(f.clone());
        assert_eq!(s.data["fontSize"], 14);
        s.set("fontSize", json!(16));
        s.add_recent("/a");
        s.add_recent("/b");
        s.add_recent("/a");
        let t = Settings::load(f);
        assert_eq!(t.data["fontSize"], 16);
        assert_eq!(t.data["recent"], json!(["/a", "/b"]));
    }
}
