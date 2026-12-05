//! Project-wide file listing and text search (Find in Files, Quick Open).
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::path::Path;

const SKIP_DIRS: [&str; 8] = [".git", "node_modules", ".coyote", ".vs", ".idea", "out", "dist", "build"];
const MAX_FILE_BYTES: u64 = 1024 * 1024;

pub fn list_files(root: &Path, limit: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if out.len() >= limit {
            break;
        }
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        let mut entries: Vec<_> = rd.filter_map(|e| e.ok()).collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with(".~studio-") {
                continue;
            }
            let p = e.path();
            if p.is_dir() {
                if !SKIP_DIRS.contains(&name.as_str()) && name != ".vscode" {
                    stack.push(p);
                }
            } else if p.is_file() {
                out.push(p.to_string_lossy().into_owned());
                if out.len() >= limit {
                    break;
                }
            }
        }
    }
    out
}

#[derive(Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Opts {
    pub case_sensitive: bool,
    pub regex: bool,
    pub whole_word: bool,
    pub include: String,
    pub limit: Option<usize>,
}

#[derive(Serialize, Debug)]
pub struct Hit {
    pub file: String,
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub text: String,
}

#[derive(Serialize, Debug, Default)]
pub struct SearchResult {
    pub results: Vec<Hit>,
    pub truncated: bool,
    pub error: Option<String>,
}

fn looks_binary(b: &[u8]) -> bool {
    b.iter().take(4096).any(|&c| c == 0)
}

pub fn search_text(root: &Path, query: &str, o: &Opts) -> SearchResult {
    if query.is_empty() {
        return SearchResult::default();
    }
    let mut src = if o.regex { query.to_string() } else { regex::escape(query) };
    if o.whole_word {
        src = format!(r"\b(?:{src})\b");
    }
    let re = match RegexBuilder::new(&src).case_insensitive(!o.case_sensitive).build() {
        Ok(r) => r,
        Err(e) => return SearchResult { error: Some(format!("invalid pattern: {e}")), ..Default::default() },
    };
    let exts: Vec<String> = o.include.split(|c: char| c == ',' || c.is_whitespace()).filter(|x| !x.is_empty()).map(|x| format!(".{}", x.trim_start_matches('*').trim_start_matches('.').to_lowercase())).collect();
    let limit = o.limit.unwrap_or(1000);
    let mut res = SearchResult::default();
    for file in list_files(root, 20000) {
        let p = Path::new(&file);
        if !exts.is_empty() {
            let e = p.extension().map(|x| format!(".{}", x.to_string_lossy().to_lowercase())).unwrap_or_default();
            if !exts.contains(&e) {
                continue;
            }
        }
        let Ok(md) = p.metadata() else { continue };
        if md.len() > MAX_FILE_BYTES {
            continue;
        }
        let Ok(bytes) = std::fs::read(p) else { continue };
        if looks_binary(&bytes) {
            continue;
        }
        let text = String::from_utf8_lossy(&bytes);
        for (i, line) in text.lines().enumerate() {
            if let Some(m) = re.find(line) {
                res.results.push(Hit { file: file.clone(), line: i + 1, column: line[..m.start()].chars().count() + 1, length: m.as_str().chars().count(), text: line.chars().take(300).collect() });
                if res.results.len() >= limit {
                    res.truncated = true;
                    return res;
                }
            }
        }
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_text_and_skips_junk() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("src")).unwrap();
        std::fs::create_dir_all(d.path().join("node_modules")).unwrap();
        std::fs::write(d.path().join("src/a.coy"), "var Hello = 1\nvar hello2 = 2\n").unwrap();
        std::fs::write(d.path().join("node_modules/x.coy"), "hello").unwrap();
        std::fs::write(d.path().join("bin.dat"), [0u8, 1, 2, b'h', b'e', b'l', b'l', b'o']).unwrap();
        let r = search_text(d.path(), "hello", &Opts::default());
        assert_eq!(r.results.len(), 2);
        assert_eq!(r.results[0].column, 5);
        let w = search_text(d.path(), "hello", &Opts { whole_word: true, ..Default::default() });
        assert_eq!(w.results.len(), 1);
        let c = search_text(d.path(), "hello", &Opts { case_sensitive: true, ..Default::default() });
        assert_eq!(c.results.len(), 1);
        let inc = search_text(d.path(), "hello", &Opts { include: "*.txt".into(), ..Default::default() });
        assert!(inc.results.is_empty());
        assert!(search_text(d.path(), "(", &Opts { regex: true, ..Default::default() }).error.is_some());
        assert_eq!(list_files(d.path(), 100).len(), 2);
    }
}
