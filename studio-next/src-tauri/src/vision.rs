//! Vision UI project assets: design packs (`styles/*.xml`, installed by the setup into `<coyote>/vision/styles`) and components (`models/**/*.xml`).
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn xml_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut items: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
    items.sort();
    for p in items {
        if p.is_dir() {
            xml_files(&p, out);
        } else if p.extension().map(|e| e.eq_ignore_ascii_case("xml")).unwrap_or(false) {
            out.push(p);
        }
    }
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut v = Vec::new();
    xml_files(dir, &mut v);
    v.iter().filter_map(|p| p.file_stem().map(|s| s.to_string_lossy().into_owned())).collect()
}

/// Packs the setup installed (`installed_styles`) and the ones the project already has: `[{name, installed, inProject}]`.
pub fn list_packs(installed_styles: Option<&Path>, project: &Path) -> Value {
    let inst = installed_styles.map(names_in).unwrap_or_default();
    let have = names_in(&project.join("styles"));
    let mut names: Vec<String> = inst.clone();
    for h in &have {
        if !names.contains(h) {
            names.push(h.clone());
        }
    }
    names.sort();
    Value::Array(names.into_iter().map(|n| json!({"name": n, "installed": inst.contains(&n), "inProject": have.contains(&n)})).collect())
}

/// Copies an installed pack into the project's `styles/` folder. Returns the file written (already there: left alone).
pub fn add_pack(installed_styles: Option<&Path>, project: &Path, name: &str) -> Result<String, String> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err(format!("'{name}' is not a design pack name"));
    }
    let dest = project.join("styles").join(format!("{name}.xml"));
    if dest.exists() {
        return Ok(dest.to_string_lossy().into_owned());
    }
    let src = installed_styles
        .map(|d| d.join(format!("{name}.xml")))
        .filter(|p| p.is_file())
        .ok_or_else(|| format!("The design pack '{name}' is not installed. Run the Coyote setup and tick it under Components (Vision UI)."))?;
    std::fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

fn attr_of(tag: &str, name: &str) -> Option<String> {
    let pat = format!(" {name}=");
    let i = tag.find(&pat)? + pat.len();
    let q = tag[i..].chars().next()?;
    if q != '"' && q != '\'' {
        return None;
    }
    let rest = &tag[i + 1..];
    Some(rest[..rest.find(q)?].to_string())
}

/// Components of the project (`models/**/*.xml` whose root is `<Component ns=".." name="..">`): `[{ns, name, title, src, file}]`.
pub fn list_components(project: &Path) -> Value {
    let mut files = Vec::new();
    xml_files(&project.join("models"), &mut files);
    let mut out = Vec::new();
    for f in files {
        let Ok(text) = std::fs::read_to_string(&f) else { continue };
        let Some(i) = text.find("<Component") else { continue };
        let end = text[i..].find('>').map(|e| i + e).unwrap_or(text.len());
        let tag = &text[i..end];
        let (Some(name), ns) = (attr_of(tag, "name"), attr_of(tag, "ns").unwrap_or_default()) else { continue };
        let title = text.find("<Basic").and_then(|b| text[b..].find('>').map(|e| &text[b..b + e])).and_then(|t| attr_of(t, "title")).unwrap_or_else(|| name.clone());
        let src = if ns.is_empty() { name.clone() } else { format!("{ns}.{name}") };
        out.push(json!({"ns": ns, "name": name, "title": title, "src": src, "file": f.to_string_lossy()}));
    }
    Value::Array(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_and_components() {
        let inst = tempfile::tempdir().unwrap();
        let proj = tempfile::tempdir().unwrap();
        std::fs::write(inst.path().join("Nord.xml"), "<StylePack ns=\"VisionUI.Designs.Nord\"/>").unwrap();
        std::fs::write(inst.path().join("Material.xml"), "<StylePack ns=\"VisionUI.Designs.Material\"/>").unwrap();
        std::fs::create_dir_all(proj.path().join("styles")).unwrap();
        std::fs::write(proj.path().join("styles/Material.xml"), "x").unwrap();
        let l = list_packs(Some(inst.path()), proj.path());
        assert_eq!(l[0]["name"], "Material");
        assert_eq!(l[0]["inProject"], true);
        assert_eq!(l[1]["name"], "Nord");
        assert_eq!(l[1]["inProject"], false);
        assert!(add_pack(Some(inst.path()), proj.path(), "Nord").is_ok());
        assert!(proj.path().join("styles/Nord.xml").is_file());
        assert!(add_pack(Some(inst.path()), proj.path(), "Nope").unwrap_err().contains("not installed"));
        assert!(add_pack(Some(inst.path()), proj.path(), "../x").is_err());
        std::fs::create_dir_all(proj.path().join("models/Components")).unwrap();
        std::fs::write(
            proj.path().join("models/Components/WarningButton.xml"),
            "<Component ns=\"My.Models.Components\" name=\"WarningButton\">\n <Meta><Basic title=\"Warning Button\"/></Meta>\n <Button />\n</Component>",
        )
        .unwrap();
        let c = list_components(proj.path());
        assert_eq!(c[0]["src"], "My.Models.Components.WarningButton");
        assert_eq!(c[0]["title"], "Warning Button");
    }
}
