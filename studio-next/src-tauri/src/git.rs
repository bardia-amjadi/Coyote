//! Git support by running the `git` program (no libgit): status, diff, stage, commit, log, branches.
use crate::runner::{capture, svec};
use serde::Serialize;
use std::path::Path;

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let r = capture("git", &svec(args), Some(root));
    if let Some(e) = r.error {
        return Err(e);
    }
    if r.code != 0 {
        let t = if r.stderr.trim().is_empty() { r.stdout.trim().to_string() } else { r.stderr.trim().to_string() };
        return Err(t);
    }
    Ok(r.stdout)
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Change {
    pub path: String,
    /// index (staged) status letter or ' '
    pub staged: String,
    /// work tree status letter or ' ' ('?' = untracked)
    pub unstaged: String,
}

#[derive(Serialize, Debug, Default)]
pub struct Status {
    pub repo: bool,
    pub branch: String,
    pub ahead: i64,
    pub behind: i64,
    pub changes: Vec<Change>,
    pub error: Option<String>,
}

/// Parses `git status --porcelain=v1 -b -z`.
pub fn parse_status(out: &str) -> Status {
    let mut st = Status { repo: true, ..Default::default() };
    let mut it = out.split('\0').filter(|x| !x.is_empty());
    while let Some(rec) = it.next() {
        if let Some(b) = rec.strip_prefix("## ") {
            let head = b.split("...").next().unwrap_or(b);
            st.branch = head.strip_prefix("No commits yet on ").or_else(|| head.strip_prefix("Initial commit on ")).unwrap_or(head).split(' ').next().unwrap_or("").to_string();
            if let Some(i) = b.find('[') {
                for part in b[i + 1..].trim_end_matches(']').split(", ") {
                    if let Some(n) = part.strip_prefix("ahead ") {
                        st.ahead = n.parse().unwrap_or(0);
                    } else if let Some(n) = part.strip_prefix("behind ") {
                        st.behind = n.parse().unwrap_or(0);
                    }
                }
            }
            continue;
        }
        if rec.len() < 4 {
            continue;
        }
        let (x, y) = (&rec[0..1], &rec[1..2]);
        let path = rec[3..].to_string();
        if x == "R" || x == "C" {
            let _ = it.next(); // the original name follows as its own NUL record
        }
        st.changes.push(Change { path, staged: x.to_string(), unstaged: y.to_string() });
    }
    st
}

pub fn status(root: &Path) -> Status {
    match git(root, &["status", "--porcelain=v1", "-b", "-z", "--untracked-files=all"]) {
        Ok(o) => parse_status(&o),
        Err(e) => Status { repo: false, error: Some(e), ..Default::default() },
    }
}

pub fn top_level(root: &Path) -> Result<String, String> {
    git(root, &["rev-parse", "--show-toplevel"]).map(|s| s.trim().to_string())
}

pub fn diff(root: &Path, path: &str, staged: bool) -> Result<String, String> {
    if staged { git(root, &["diff", "--cached", "--", path]) } else { git(root, &["diff", "--", path]) }
}

/// The file's text at HEAD (for the side-by-side diff); empty for a new file.
pub fn show_head(root: &Path, path: &str) -> Result<String, String> {
    let rel = Path::new(path).strip_prefix(root).unwrap_or(Path::new(path)).to_string_lossy().replace('\\', "/");
    Ok(git(root, &["show", &format!("HEAD:{rel}")]).unwrap_or_default())
}

pub fn stage(root: &Path, paths: &[String]) -> Result<(), String> {
    let mut a = vec!["add", "--"];
    a.extend(paths.iter().map(String::as_str));
    git(root, &a).map(|_| ())
}

pub fn unstage(root: &Path, paths: &[String]) -> Result<(), String> {
    let mut a = vec!["restore", "--staged", "--"];
    a.extend(paths.iter().map(String::as_str));
    git(root, &a).map(|_| ())
}

pub fn discard(root: &Path, path: &str, untracked: bool) -> Result<(), String> {
    if untracked { std::fs::remove_file(root.join(path)).map_err(|e| e.to_string()) } else { git(root, &["checkout", "--", path]).map(|_| ()) }
}

pub fn commit(root: &Path, message: &str) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("write a commit message first".into());
    }
    git(root, &["commit", "-m", message])
}

pub fn init(root: &Path) -> Result<String, String> {
    git(root, &["init"])
}

#[derive(Serialize, Debug)]
pub struct LogEntry {
    pub hash: String,
    pub author: String,
    pub date: String,
    pub subject: String,
}

pub fn log(root: &Path, limit: usize) -> Result<Vec<LogEntry>, String> {
    let n = format!("-{limit}");
    let o = git(root, &["log", &n, "--date=short", "--pretty=format:%h%x1f%an%x1f%ad%x1f%s"])?;
    Ok(o.lines().filter_map(|l| {
        let p: Vec<&str> = l.split('\x1f').collect();
        (p.len() == 4).then(|| LogEntry { hash: p[0].into(), author: p[1].into(), date: p[2].into(), subject: p[3].into() })
    }).collect())
}

pub fn branches(root: &Path) -> Result<Vec<String>, String> {
    Ok(git(root, &["branch", "--format=%(refname:short)"])?.lines().map(str::to_string).collect())
}

pub fn checkout(root: &Path, branch: &str, create: bool) -> Result<(), String> {
    if create { git(root, &["checkout", "-b", branch]) } else { git(root, &["checkout", branch]) }.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_status() {
        let s = parse_status("## main...origin/main [ahead 2, behind 1]\0 M src/a.coy\0A  new.coy\0?? notes.txt\0R  b.coy\0a.coy\0");
        assert_eq!((s.branch.as_str(), s.ahead, s.behind), ("main", 2, 1));
        assert_eq!(s.changes.len(), 4);
        assert_eq!(s.changes[0], Change { path: "src/a.coy".into(), staged: " ".into(), unstaged: "M".into() });
        assert_eq!(s.changes[2].unstaged, "?");
        assert_eq!(s.changes[3].path, "b.coy");
        assert_eq!(parse_status("## No commits yet on dev\0").branch, "dev");
    }

    #[test]
    fn real_repo_flow() {
        if capture("git", &svec(&["--version"]), None).error.is_some() {
            return; // git is not installed here
        }
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        init(r).unwrap();
        let _ = git(r, &["config", "user.email", "t@example.com"]);
        let _ = git(r, &["config", "user.name", "Tester"]);
        assert!(status(r).repo);
        std::fs::write(r.join("a.coy"), "v1\n").unwrap();
        assert_eq!(status(r).changes[0].unstaged, "?");
        stage(r, &["a.coy".into()]).unwrap();
        assert_eq!(status(r).changes[0].staged, "A");
        assert!(commit(r, " ").is_err());
        commit(r, "first").unwrap();
        std::fs::write(r.join("a.coy"), "v2\n").unwrap();
        assert!(diff(r, "a.coy", false).unwrap().contains("+v2"));
        assert_eq!(show_head(r, &r.join("a.coy").to_string_lossy()).unwrap(), "v1\n");
        assert_eq!(log(r, 5).unwrap()[0].subject, "first");
        discard(r, "a.coy", false).unwrap();
        assert!(status(r).changes.is_empty());
        assert!(!branches(r).unwrap().is_empty());
        let plain = tempfile::tempdir().unwrap();
        assert!(!status(plain.path()).repo || top_level(plain.path()).is_ok());
    }
}
