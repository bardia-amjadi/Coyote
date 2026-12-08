//! Edits a semicolon-separated PATH value (the per-user PATH in the registry). Compares entries without case and without a trailing slash.
fn same(a: &str, b: &str) -> bool {
    a.trim_end_matches(['\\', '/']).eq_ignore_ascii_case(b.trim_end_matches(['\\', '/']))
}

pub fn add_entry(path: &str, dir: &str) -> String {
    if path.split(';').any(|p| same(p, dir)) {
        return path.to_string();
    }
    if path.trim().is_empty() {
        dir.to_string()
    } else {
        format!("{};{}", path.trim_end_matches(';'), dir)
    }
}

pub fn remove_entry(path: &str, dir: &str) -> String {
    path.split(';').filter(|p| !p.is_empty() && !same(p, dir)).collect::<Vec<_>>().join(";")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn add_and_remove() {
        assert_eq!(add_entry("", r"C:\Coyote\bin"), r"C:\Coyote\bin");
        assert_eq!(add_entry(r"C:\a;", r"C:\Coyote\bin"), r"C:\a;C:\Coyote\bin");
        assert_eq!(add_entry(r"C:\a;c:\coyote\BIN\", r"C:\Coyote\bin"), r"C:\a;c:\coyote\BIN\");
        assert_eq!(remove_entry(r"C:\a;C:\Coyote\bin;C:\b", r"c:\coyote\bin"), r"C:\a;C:\b");
        assert_eq!(remove_entry(r"C:\a", r"C:\x"), r"C:\a");
    }
}
