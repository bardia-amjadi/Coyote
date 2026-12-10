//! `.cyproj` / `.cysln` files are XML since 0.15.0 (old JSON files still load). The same mapping as `src/pkg/projectxml.cpp`:
//! the XML becomes the JSON tree the older files had, so the rest of Studio keeps working on `serde_json::Value`.
use serde_json::{json, Map, Value};

#[derive(Debug, Default)]
struct Node {
    name: String,
    attrs: Vec<(String, String)>,
    kids: Vec<Node>,
    text: String,
    line: usize,
}

impl Node {
    fn attr(&self, n: &str) -> Option<&str> {
        self.attrs.iter().find(|a| a.0 == n).map(|a| a.1.as_str())
    }
}

pub fn looks_like_xml(text: &str) -> bool {
    text.trim_start_matches('\u{feff}').trim_start().starts_with('<')
}

struct Reader<'a> {
    s: &'a [u8],
    i: usize,
    line: usize,
}

impl<'a> Reader<'a> {
    fn err<T>(&self, m: &str) -> Result<T, String> {
        Err(format!("line {}: {m}", self.line))
    }
    fn at(&self, p: &str) -> bool {
        self.s[self.i..].starts_with(p.as_bytes())
    }
    fn adv(&mut self) {
        if self.s[self.i] == b'\n' {
            self.line += 1;
        }
        self.i += 1;
    }
    fn skip(&mut self, n: usize) {
        for _ in 0..n {
            if self.i < self.s.len() {
                self.adv();
            }
        }
    }
    fn ws(&mut self) {
        while self.i < self.s.len() && matches!(self.s[self.i], b' ' | b'\t' | b'\r' | b'\n') {
            self.adv();
        }
    }
    fn find(&self, p: &str) -> Option<usize> {
        self.s[self.i..].windows(p.len()).position(|w| w == p.as_bytes())
    }
    fn misc(&mut self) -> Result<(), String> {
        loop {
            self.ws();
            if self.at("<!--") {
                let Some(e) = self.find("-->") else { return self.err("unterminated comment") };
                self.skip(e + 3);
            } else if self.at("<?") {
                let Some(e) = self.find("?>") else { return self.err("unterminated declaration") };
                self.skip(e + 2);
            } else {
                return Ok(());
            }
        }
    }
    fn name(&mut self) -> Result<String, String> {
        let start = self.i;
        while self.i < self.s.len() && (self.s[self.i].is_ascii_alphanumeric() || matches!(self.s[self.i], b'_' | b'-' | b'.')) {
            self.i += 1;
        }
        if start == self.i || self.s[start].is_ascii_digit() {
            return self.err("a name was expected");
        }
        Ok(String::from_utf8_lossy(&self.s[start..self.i]).into_owned())
    }
    fn element(&mut self, depth: usize) -> Result<Node, String> {
        if depth > 32 {
            return self.err("elements are nested too deeply");
        }
        if self.i >= self.s.len() || self.s[self.i] != b'<' {
            return self.err("an element was expected");
        }
        let mut n = Node { line: self.line, ..Default::default() };
        self.i += 1;
        n.name = self.name()?;
        loop {
            self.ws();
            if self.i >= self.s.len() {
                return self.err("unterminated tag");
            }
            if self.at("/>") {
                self.skip(2);
                return Ok(n);
            }
            if self.s[self.i] == b'>' {
                self.i += 1;
                break;
            }
            let an = self.name()?;
            self.ws();
            if self.i >= self.s.len() || self.s[self.i] != b'=' {
                return self.err(&format!("attribute '{an}' needs a value"));
            }
            self.i += 1;
            self.ws();
            if self.i >= self.s.len() || !matches!(self.s[self.i], b'"' | b'\'') {
                return self.err("attribute values must be quoted");
            }
            let q = self.s[self.i];
            self.i += 1;
            let st = self.i;
            while self.i < self.s.len() && self.s[self.i] != q {
                self.adv();
            }
            if self.i >= self.s.len() {
                return self.err("unterminated attribute value");
            }
            let raw = String::from_utf8_lossy(&self.s[st..self.i]).into_owned();
            self.i += 1;
            if n.attrs.iter().any(|a| a.0 == an) {
                return self.err(&format!("duplicate attribute '{an}'"));
            }
            n.attrs.push((an, decode(&raw).map_err(|e| format!("line {}: {e}", self.line))?));
        }
        let mut text = String::new();
        loop {
            if self.i >= self.s.len() {
                return self.err(&format!("unterminated element <{}>", n.name));
            }
            if self.at("<!--") {
                let Some(e) = self.find("-->") else { return self.err("unterminated comment") };
                self.skip(e + 3);
            } else if self.at("<![CDATA[") {
                let Some(e) = self.find("]]>") else { return self.err("unterminated CDATA") };
                text.push_str(&String::from_utf8_lossy(&self.s[self.i + 9..self.i + e]));
                self.skip(e + 3);
            } else if self.at("</") {
                self.skip(2);
                let cn = self.name()?;
                self.ws();
                if self.i >= self.s.len() || self.s[self.i] != b'>' {
                    return self.err("'>' expected");
                }
                if cn != n.name {
                    return self.err(&format!("</{cn}> does not match <{}>", n.name));
                }
                self.i += 1;
                break;
            } else if self.s[self.i] == b'<' {
                let k = self.element(depth + 1)?;
                n.kids.push(k);
            } else {
                let st = self.i;
                while self.i < self.s.len() && self.s[self.i] != b'<' {
                    self.adv();
                }
                text.push_str(&decode(&String::from_utf8_lossy(&self.s[st..self.i])).map_err(|e| format!("line {}: {e}", self.line))?);
            }
        }
        n.text = text.trim().to_string();
        if !n.kids.is_empty() && !n.text.is_empty() {
            return Err(format!("line {}: <{}> has both text and child elements", n.line, n.name));
        }
        Ok(n)
    }
}

fn decode(raw: &str) -> Result<String, String> {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(p) = rest.find('&') {
        out.push_str(&rest[..p]);
        let tail = &rest[p + 1..];
        let Some(semi) = tail.find(';').filter(|s| *s <= 10) else { return Err("an '&' must be written as &amp;".into()) };
        let e = &tail[..semi];
        match e {
            "amp" => out.push('&'),
            "lt" => out.push('<'),
            "gt" => out.push('>'),
            "quot" => out.push('"'),
            "apos" => out.push('\''),
            _ if e.starts_with('#') => {
                let cp = if let Some(h) = e.strip_prefix("#x").or_else(|| e.strip_prefix("#X")) { u32::from_str_radix(h, 16).ok() } else { e[1..].parse().ok() };
                match cp.and_then(char::from_u32).filter(|c| *c != '\0') {
                    Some(c) => out.push(c),
                    None => return Err(format!("invalid character reference '&{e};'")),
                }
            }
            _ => return Err(format!("unknown entity '&{e};'")),
        }
        rest = &tail[semi + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

fn parse_xml(text: &str) -> Result<Node, String> {
    let t = text.trim_start_matches('\u{feff}');
    let mut r = Reader { s: t.as_bytes(), i: 0, line: 1 };
    r.misc()?;
    let root = r.element(0)?;
    r.misc()?;
    if r.i < r.s.len() {
        return r.err("unexpected content after the root element");
    }
    Ok(root)
}

fn attrs_obj(n: &Node, ints: &[&str], bools: &[&str]) -> Result<Map<String, Value>, String> {
    let mut o = Map::new();
    for (k, v) in &n.attrs {
        let val = if ints.contains(&k.as_str()) {
            json!(v.parse::<i64>().map_err(|_| format!("line {}: attribute '{k}' must be a whole number", n.line))?)
        } else if bools.contains(&k.as_str()) {
            match v.as_str() {
                "true" => json!(true),
                "false" => json!(false),
                _ => return Err(format!("line {}: attribute '{k}' must be true or false", n.line)),
            }
        } else {
            json!(v)
        };
        o.insert(k.clone(), val);
    }
    Ok(o)
}

fn only_kids(n: &Node, child: &str) -> Result<(), String> {
    if !n.attrs.is_empty() {
        return Err(format!("line {}: <{}> has no attributes", n.line, n.name));
    }
    match n.kids.iter().find(|k| k.name != child) {
        Some(k) => Err(format!("line {}: <{}> can only contain <{child}> (found <{}>)", k.line, n.name, k.name)),
        None => Ok(()),
    }
}

fn step(s: &Node) -> Result<Value, String> {
    if let Some(r) = s.attr("ref") {
        return Ok(json!(format!("@{r}")));
    }
    if !s.kids.is_empty() {
        only_kids(s, "Arg")?;
        return Ok(Value::Array(s.kids.iter().map(|k| json!(k.text)).collect()));
    }
    Ok(json!(s.text))
}

fn project_value(root: &Node) -> Result<Value, String> {
    if root.name != "Project" {
        return Err(format!("line {}: the root element of a project file must be <Project>", root.line));
    }
    let mut o = attrs_obj(root, &["schemaVersion"], &[])?;
    for k in &root.kids {
        match k.name.as_str() {
            "Description" => { o.insert("description".into(), json!(k.text)); }
            "Output" => { o.insert("output".into(), Value::Object(attrs_obj(k, &[], &["keepUnused"])?)); }
            "Editor" => { o.insert("editor".into(), Value::Object(attrs_obj(k, &[], &[])?)); }
            "Application" => { o.insert("application".into(), Value::Object(attrs_obj(k, &[], &[])?)); }
            "Run" => {
                only_kids(k, "Arg")?;
                o.insert("run".into(), json!({ "args": k.kids.iter().map(|a| json!(a.text)).collect::<Vec<_>>() }));
            }
            "Requires" => {
                only_kids(k, "Library")?;
                o.insert("requires".into(), Value::Array(k.kids.iter().map(|a| json!(a.text)).collect()));
            }
            "Dependencies" => {
                only_kids(k, "Dependency")?;
                let mut d = Map::new();
                for dep in &k.kids {
                    let name = dep.attr("name").ok_or_else(|| format!("line {}: <Dependency> needs a name", dep.line))?;
                    let mut spec = Map::new();
                    for (a, v) in &dep.attrs {
                        if a != "name" {
                            spec.insert(a.clone(), json!(v));
                        }
                    }
                    if spec.len() == 1 && spec.contains_key("version") {
                        d.insert(name.to_string(), spec["version"].clone());
                    } else {
                        d.insert(name.to_string(), Value::Object(spec));
                    }
                }
                o.insert("dependencies".into(), Value::Object(d));
            }
            "Workflows" => {
                only_kids(k, "Workflow")?;
                let mut w = Map::new();
                for wf in &k.kids {
                    let name = wf.attr("name").ok_or_else(|| format!("line {}: <Workflow> needs a name", wf.line))?;
                    let steps: Result<Vec<Value>, String> = wf.kids.iter().map(step).collect();
                    w.insert(name.to_string(), Value::Array(steps?));
                }
                o.insert("workflows".into(), Value::Object(w));
            }
            other => return Err(format!("line {}: unknown element <{other}>", k.line)),
        }
    }
    Ok(Value::Object(o))
}

fn solution_value(root: &Node) -> Result<Value, String> {
    if root.name != "Solution" {
        return Err(format!("line {}: the root element of a solution file must be <Solution>", root.line));
    }
    let mut o = attrs_obj(root, &["schemaVersion"], &[])?;
    let mut list = Vec::new();
    for k in &root.kids {
        if k.name != "Project" {
            return Err(format!("line {}: unknown element <{}>", k.line, k.name));
        }
        list.push(json!(k.attr("path").ok_or_else(|| format!("line {}: <Project> needs a path", k.line))?));
    }
    o.insert("projects".into(), Value::Array(list));
    Ok(Value::Object(o))
}

/// A project file's text (XML, or the old JSON) as a JSON value.
pub fn parse_project(text: &str) -> Result<Value, String> {
    if looks_like_xml(text) { project_value(&parse_xml(text)?) } else { serde_json::from_str(text).map_err(|e| e.to_string()) }
}

pub fn parse_solution(text: &str) -> Result<Value, String> {
    if looks_like_xml(text) { solution_value(&parse_xml(text)?) } else { serde_json::from_str(text).map_err(|e| e.to_string()) }
}

fn esc(s: &str, attr: bool) -> String {
    let mut r = String::new();
    for c in s.chars() {
        match c {
            '&' => r.push_str("&amp;"),
            '<' => r.push_str("&lt;"),
            '>' => r.push_str("&gt;"),
            '"' if attr => r.push_str("&quot;"),
            '\n' if attr => r.push_str("&#10;"),
            '\r' if attr => r.push_str("&#13;"),
            '\t' if attr => r.push_str("&#9;"),
            c => r.push(c),
        }
    }
    r
}

fn scalar(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        other => other.to_string(),
    }
}

fn attr_list(o: &Map<String, Value>, order: &[&str], skip: &[&str]) -> String {
    let mut r = String::new();
    let mut done: Vec<&str> = Vec::new();
    for k in order.iter().copied().chain(o.keys().map(String::as_str)) {
        if skip.contains(&k) || done.contains(&k) {
            continue;
        }
        if let Some(v) = o.get(k) {
            r.push_str(&format!(" {k}=\"{}\"", esc(&scalar(v), true)));
            done.push(k);
        }
    }
    r
}

fn step_xml(s: &Value, ind: &str) -> String {
    match s {
        Value::String(t) if t.starts_with('@') => format!("{ind}<Step ref=\"{}\" />\n", esc(&t[1..], true)),
        Value::String(t) => format!("{ind}<Step>{}</Step>\n", esc(t, false)),
        Value::Array(a) => {
            let mut r = format!("{ind}<Step>\n");
            for x in a {
                r.push_str(&format!("{ind}  <Arg>{}</Arg>\n", esc(x.as_str().unwrap_or(""), false)));
            }
            r + &format!("{ind}</Step>\n")
        }
        _ => String::new(),
    }
}

/// The XML text of a project value (the inverse of `parse_project`).
pub fn project_to_xml(m: &Value) -> String {
    let empty = Map::new();
    let o = m.as_object().unwrap_or(&empty);
    let mut r = format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<Project{}>\n",
        attr_list(o, &["schemaVersion", "name", "version", "type", "projectType", "entry"], &["description", "output", "application", "run", "requires", "dependencies", "workflows", "editor"])
    );
    if let Some(d) = o.get("description").and_then(Value::as_str).filter(|d| !d.is_empty()) {
        r.push_str(&format!("  <Description>{}</Description>\n", esc(d, false)));
    }
    if let Some(x) = o.get("output").and_then(Value::as_object) {
        r.push_str(&format!("  <Output{} />\n", attr_list(x, &["directory", "name", "kind", "mode", "keepUnused"], &[])));
    }
    if let Some(x) = o.get("application").and_then(Value::as_object) {
        r.push_str(&format!("  <Application{} />\n", attr_list(x, &["assemblyName", "title", "company", "product", "version", "fileVersion", "copyright", "trademark", "description", "comments", "icon"], &[])));
    }
    if let Some(x) = o.get("editor").and_then(Value::as_object) {
        r.push_str(&format!("  <Editor{} />\n", attr_list(x, &[], &[])));
    }
    if let Some(run) = o.get("run") {
        match run.get("args").and_then(Value::as_array).filter(|a| !a.is_empty()) {
            Some(a) => {
                r.push_str("  <Run>\n");
                for x in a {
                    r.push_str(&format!("    <Arg>{}</Arg>\n", esc(x.as_str().unwrap_or(""), false)));
                }
                r.push_str("  </Run>\n");
            }
            None => r.push_str("  <Run />\n"),
        }
    }
    if let Some(a) = o.get("requires").and_then(Value::as_array).filter(|a| !a.is_empty()) {
        r.push_str("  <Requires>\n");
        for x in a {
            r.push_str(&format!("    <Library>{}</Library>\n", esc(x.as_str().unwrap_or(""), false)));
        }
        r.push_str("  </Requires>\n");
    }
    if let Some(d) = o.get("dependencies").and_then(Value::as_object) {
        if d.is_empty() {
            r.push_str("  <Dependencies />\n");
        } else {
            r.push_str("  <Dependencies>\n");
            for (k, v) in d {
                match v {
                    Value::String(ver) => r.push_str(&format!("    <Dependency name=\"{}\" version=\"{}\" />\n", esc(k, true), esc(ver, true))),
                    Value::Object(spec) => r.push_str(&format!("    <Dependency name=\"{}\"{} />\n", esc(k, true), attr_list(spec, &["path", "git", "rev", "url", "sha256", "version"], &[]))),
                    _ => {}
                }
            }
            r.push_str("  </Dependencies>\n");
        }
    }
    if let Some(w) = o.get("workflows").and_then(Value::as_object) {
        if w.is_empty() {
            r.push_str("  <Workflows />\n");
        } else {
            r.push_str("  <Workflows>\n");
            for (k, v) in w {
                r.push_str(&format!("    <Workflow name=\"{}\">\n", esc(k, true)));
                match v {
                    Value::Array(steps) => steps.iter().for_each(|s| r.push_str(&step_xml(s, "      "))),
                    other => r.push_str(&step_xml(other, "      ")),
                }
                r.push_str("    </Workflow>\n");
            }
            r.push_str("  </Workflows>\n");
        }
    }
    r + "</Project>\n"
}

pub fn solution_to_xml(m: &Value) -> String {
    let empty = Map::new();
    let o = m.as_object().unwrap_or(&empty);
    let mut r = format!("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<Solution{}>\n", attr_list(o, &["schemaVersion", "name", "startup"], &["projects"]));
    for p in o.get("projects").and_then(Value::as_array).into_iter().flatten() {
        r.push_str(&format!("  <Project path=\"{}\" />\n", esc(p.as_str().unwrap_or(""), true)));
    }
    r + "</Solution>\n"
}

/// The text to write for project file `file`: XML for `.cyproj`, pretty JSON for `packages.json`.
pub fn project_text_for(file: &std::path::Path, m: &Value) -> String {
    if file.extension().map(|e| e.eq_ignore_ascii_case("cyproj")).unwrap_or(false) {
        project_to_xml(m)
    } else {
        serde_json::to_string_pretty(m).unwrap_or_default() + "\n"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<!-- a comment -->
<Project schemaVersion="1" name="Demo" version="1.0.0" type="app" entry="src/main.coy">
  <Description>a &amp; b</Description>
  <Output directory="bin" name="Demo" kind="native" mode="auto" keepUnused="true" />
  <Run><Arg>x y</Arg></Run>
  <Requires><Library>Core</Library></Requires>
  <Dependencies><Dependency name="u" version="1.2.3" /><Dependency name="p" path="../p" /></Dependencies>
  <Workflows><Workflow name="hi"><Step><Arg>coyote</Arg><Arg>run</Arg></Step><Step ref="build" /><Step>echo hi</Step></Workflow></Workflows>
</Project>"#;

    #[test]
    fn xml_becomes_the_json_tree() {
        let v = parse_project(XML).unwrap();
        assert_eq!(v["schemaVersion"], 1);
        assert_eq!(v["description"], "a & b");
        assert_eq!(v["output"]["keepUnused"], true);
        assert_eq!(v["run"]["args"][0], "x y");
        assert_eq!(v["requires"][0], "Core");
        assert_eq!(v["dependencies"]["u"], "1.2.3");
        assert_eq!(v["dependencies"]["p"]["path"], "../p");
        assert_eq!(v["workflows"]["hi"][0], json!(["coyote", "run"]));
        assert_eq!(v["workflows"]["hi"][1], "@build");
        assert_eq!(v["workflows"]["hi"][2], "echo hi");
    }

    #[test]
    fn round_trip_and_json_still_loads() {
        let v = parse_project(XML).unwrap();
        assert_eq!(parse_project(&project_to_xml(&v)).unwrap(), v);
        assert_eq!(parse_project(r#"{"schemaVersion":1,"name":"Old"}"#).unwrap()["name"], "Old");
        let s = parse_solution(r#"<Solution schemaVersion="1" name="S" startup="A"><Project path="A" /><Project path="B" /></Solution>"#).unwrap();
        assert_eq!(s["projects"], json!(["A", "B"]));
        assert_eq!(parse_solution(&solution_to_xml(&s)).unwrap(), s);
    }

    #[test]
    fn errors_name_the_line() {
        assert!(parse_project("<Project>\n<Frob/></Project>").unwrap_err().contains("line 2"));
        assert!(parse_project("<Project></Proj>").unwrap_err().contains("does not match"));
        assert!(parse_project("<Project a=\"&bad;\" />").is_err());
    }
}
