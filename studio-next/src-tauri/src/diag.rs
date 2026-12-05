//! Converts the JSON printed by `cdt check --json` into editor markers (1-based line/column).
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Diagnostic {
    pub file: String,
    pub line: i64,
    pub column: i64,
    pub message: String,
    pub severity: String,
}

pub fn parse(stdout: &str) -> Result<Vec<Diagnostic>, String> {
    let v: Value = serde_json::from_str(stdout).map_err(|_| "cdt printed output that is not JSON".to_string())?;
    let items = v.as_array().ok_or_else(|| "cdt output is not an array".to_string())?;
    let mut out = Vec::new();
    for d in items {
        let (Some(line), Some(col), Some(msg)) = (d.get("line").and_then(Value::as_i64), d.get("column").and_then(Value::as_i64), d.get("message").and_then(Value::as_str)) else {
            continue;
        };
        out.push(Diagnostic {
            file: d.get("file").and_then(Value::as_str).unwrap_or("").to_string(),
            line,
            column: col,
            message: msg.to_string(),
            severity: d.get("severity").and_then(Value::as_str).unwrap_or("error").to_string(),
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_skips_bad_items() {
        let d = parse(r#"[{"file":"a.coy","line":2,"column":5,"message":"oops","severity":"warning"},{"line":1},{"line":3,"column":1,"message":"m"}]"#).unwrap();
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].severity, "warning");
        assert_eq!(d[1].severity, "error");
        assert!(parse("nope").is_err());
        assert!(parse("{}").is_err());
    }
}
