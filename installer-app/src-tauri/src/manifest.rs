//! components.json: what the setup can install (written by tools/make_setup_layout.py, carried inside the payload).
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Component {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default, rename = "default")]
    pub default_on: Option<bool>,
    #[serde(default)]
    pub size_bytes: u64,
    #[serde(default)]
    pub needs: Vec<String>,
    /// Set when the files are not in the payload but must be downloaded. This setup has no HTTPS client, so such a component is shown as not included.
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Task {
    pub id: String,
    #[serde(default)]
    pub title: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Manifest {
    #[serde(default)]
    pub product: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub components: Vec<Component>,
    #[serde(default)]
    pub tasks: Vec<Task>,
}

pub fn parse(text: &str) -> Result<Manifest, String> {
    let m: Manifest = serde_json::from_str(text).map_err(|e| format!("components.json is not valid: {e}"))?;
    let mut seen = BTreeSet::new();
    for c in &m.components {
        if c.id.is_empty() || !seen.insert(c.id.clone()) {
            return Err(format!("components.json: duplicate or empty component id '{}'", c.id));
        }
    }
    for c in &m.components {
        for n in &c.needs {
            if !seen.contains(n) {
                return Err(format!("component '{}' needs '{}', which is not in components.json", c.id, n));
            }
        }
    }
    Ok(m)
}

/// The components that get installed for a choice: the chosen ones, every required one and everything they need, in manifest order.
pub fn resolve(m: &Manifest, chosen: &[String]) -> Result<Vec<Component>, String> {
    let mut want: BTreeSet<String> = m.components.iter().filter(|c| c.required).map(|c| c.id.clone()).collect();
    for id in chosen {
        if !m.components.iter().any(|c| &c.id == id) {
            return Err(format!("unknown component '{id}'"));
        }
        want.insert(id.clone());
    }
    loop {
        let before = want.len();
        for c in &m.components {
            if want.contains(&c.id) {
                want.extend(c.needs.iter().cloned());
            }
        }
        if want.len() == before {
            break;
        }
    }
    Ok(m.components.iter().filter(|c| want.contains(&c.id)).cloned().collect())
}

pub fn total_bytes(list: &[Component]) -> u64 {
    list.iter().map(|c| c.size_bytes).sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    const J: &str = r#"{"product":"Coyote","version":"1.2.3","components":[
      {"id":"core","title":"Core","required":true,"sizeBytes":100},
      {"id":"studio","title":"Studio","needs":["core"],"sizeBytes":50},
      {"id":"vision","title":"Vision","default":false,"needs":["core"],"sizeBytes":5},
      {"id":"native","title":"Native","url":"https://x/y.zip","needs":["core"]}],
      "tasks":[{"id":"addtopath","title":"PATH"}]}"#;

    #[test]
    fn parse_and_resolve() {
        let m = parse(J).unwrap();
        assert_eq!(m.components.len(), 4);
        assert_eq!(m.components[2].default_on, Some(false));
        let r = resolve(&m, &["vision".into()]).unwrap();
        assert_eq!(r.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["core", "vision"]);
        assert_eq!(total_bytes(&r), 105);
        assert!(resolve(&m, &["nope".into()]).is_err());
    }

    #[test]
    fn rejects_missing_dependency_and_duplicates() {
        assert!(parse(r#"{"components":[{"id":"a","needs":["b"]}]}"#).is_err());
        assert!(parse(r#"{"components":[{"id":"a"},{"id":"a"}]}"#).is_err());
        assert!(parse("{").is_err());
    }
}
