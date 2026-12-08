//! The things the IDE does with the toolchain: check, format, run, build, packages, libraries.
use crate::diag::{self, Diagnostic};
use crate::runner::{self, svec, Captured, Exit, Proc};
use crate::toolchain::Toolchain;
use crate::util::{s, Emit};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

fn text_of(c: &Captured) -> String {
    let t = format!("{}{}", c.stdout, c.stderr);
    if t.trim().is_empty() { c.error.clone().unwrap_or_default() } else { t.trim().to_string() }
}

pub fn check(tc: &Toolchain, file: &str, cwd: Option<&Path>) -> Result<Vec<Diagnostic>, String> {
    let r = runner::capture(&tc.need("cdt")?, &svec(&["check", "--json", file]), cwd);
    if let Some(e) = r.error {
        return Err(e);
    }
    diag::parse(&r.stdout).map_err(|e| if r.stderr.trim().is_empty() { e } else { format!("{e}: {}", r.stderr.trim()) })
}

/// Checks unsaved text: writes it next to `file` under a hidden name (so relative `use` paths resolve), checks that,
/// and maps the diagnostics back to `file`.
pub fn check_text(tc: &Toolchain, file: &str, text: &str, cwd: Option<&Path>) -> Result<Vec<Diagnostic>, String> {
    let fp = Path::new(file);
    let base = fp.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp_name = format!(".~studio-{}-{}", std::process::id(), base);
    let tmp = fp.parent().unwrap_or(Path::new(".")).join(&tmp_name);
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    let r = check(tc, &s(&tmp), cwd);
    let _ = std::fs::remove_file(&tmp);
    Ok(r?
        .into_iter()
        .map(|mut d| {
            let is_tmp = Path::new(&d.file).file_name().map(|x| x.to_string_lossy() == tmp_name).unwrap_or(false);
            d.message = d.message.replace(&tmp_name, &base);
            if is_tmp {
                d.file = file.to_string();
            }
            d
        })
        .collect())
}

pub fn format_file(tc: &Toolchain, file: &str, cwd: Option<&Path>) -> Result<String, String> {
    let r = runner::capture(&tc.need("cdt")?, &svec(&["fmt", "--write", file]), cwd);
    if r.code == 0 { Ok(text_of(&r)) } else { Err(text_of(&r)) }
}

/// Formats text without touching any file of the user's.
pub fn format_text(tc: &Toolchain, text: &str) -> Result<String, String> {
    let dir = std::env::temp_dir().join(format!("coyote-studio-fmt-{}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let f = dir.join("format.coy");
    let res = (|| {
        std::fs::write(&f, text).map_err(|e| e.to_string())?;
        let r = runner::capture(&tc.need("cdt")?, &svec(&["fmt", "--write", &s(&f)]), Some(&dir));
        if r.code != 0 {
            return Err(text_of(&r));
        }
        std::fs::read_to_string(&f).map_err(|e| e.to_string())
    })();
    let _ = std::fs::remove_dir_all(&dir);
    res
}

pub fn show_ml(tc: &Toolchain, file: &str, cwd: Option<&Path>) -> Result<String, String> {
    let r = runner::capture(&tc.need("coyote")?, &svec(&["build", file, "-o", "-"]), cwd);
    if r.code == 0 { Ok(r.stdout) } else { Err(text_of(&r)) }
}

pub fn doctor(tc: &Toolchain) -> Result<String, String> {
    let r = runner::capture(&tc.need("cdt")?, &svec(&["doctor"]), None);
    if r.code == 0 { Ok(text_of(&r)) } else { Err(text_of(&r)) }
}

pub fn versions(tc: &Toolchain) -> Value {
    let mut o = serde_json::Map::new();
    for t in crate::toolchain::TOOLS {
        match tc.tools.get(t) {
            None => o.insert(t.into(), Value::Null),
            Some(p) => {
                let r = runner::capture(p, &svec(&["--version"]), None);
                o.insert(t.into(), json!(if r.code == 0 { r.stdout.trim().to_string() } else { "?".to_string() }))
            }
        };
    }
    Value::Object(o)
}

pub fn user_libs_dir() -> PathBuf {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
    PathBuf::from(home).join("coyote").join("libs")
}

/// Where `cpm template` keeps the user's templates: $COYOTE_TEMPLATES, else ~/coyote/templates.
pub fn user_templates_dir() -> PathBuf {
    if let Ok(e) = std::env::var("COYOTE_TEMPLATES") {
        if !e.is_empty() {
            return PathBuf::from(e);
        }
    }
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
    PathBuf::from(home).join("coyote").join("templates")
}

/// Every directory `use "Name"` searches (see docs/libraries.md), most specific first.
pub fn lib_dirs(tc: &Toolchain, project_root: Option<&Path>) -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Ok(e) = std::env::var("COYOTE_LIBS") {
        v.extend(std::env::split_paths(&e).filter(|p| !p.as_os_str().is_empty()));
    }
    if let Some(r) = project_root {
        // like the compiler: the project folder and every folder above it (a solution keeps its packed libraries in its own folder)
        for a in r.ancestors() {
            v.push(a.join(".coyote").join("libs"));
        }
    }
    if let Some(d) = &tc.dir {
        let d = PathBuf::from(d);
        v.push(d.join("libs"));
        if let Some(p) = d.parent() {
            v.push(p.join("libs"));
        }
    }
    v.push(user_libs_dir());
    let mut seen = Vec::new();
    v.retain(|p| if seen.contains(p) { false } else { seen.push(p.clone()); true });
    v
}

/// Adds a foreign .lib file to a project: checks the header, copies it into `<project>/.coyote/libs` (a folder `use` searches)
/// and returns the library's name, which the caller then lists under `requires`.
pub fn add_foreign_lib(project_root: &Path, file: &Path) -> Result<String, String> {
    let text = std::fs::read_to_string(file).map_err(|e| format!("cannot read {}: {e}", file.display()))?;
    let mut lines = text.lines();
    if lines.next().map(str::trim) != Some("coyote-lib 1") {
        return Err(format!("{} is not a Coyote library (.lib) file", file.display()));
    }
    let name = lines
        .take_while(|l| !l.starts_with("file "))
        .find_map(|l| l.strip_prefix("name ").map(|n| n.trim().to_string()))
        .filter(|n| !n.is_empty() && n.chars().all(|c| c.is_alphanumeric() || c == '.' || c == '_' || c == '-'))
        .ok_or("the library file has no valid name line")?;
    let dir = project_root.join(".coyote").join("libs");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(format!("{name}.lib")), text).map_err(|e| e.to_string())?;
    Ok(name)
}

/// All installed .lib files: the first folder that has a name wins, as in the compiler.
pub fn read_libs(tc: &Toolchain, project_root: Option<&Path>) -> Value {
    let dirs = lib_dirs(tc, project_root);
    let mut seen = std::collections::HashSet::new();
    let mut libs = Vec::new();
    for d in &dirs {
        let Ok(rd) = std::fs::read_dir(d) else { continue };
        let mut names: Vec<String> = rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        for n in names {
            if !n.to_lowercase().ends_with(".lib") || !seen.insert(n.to_lowercase()) {
                continue;
            }
            if let Ok(text) = std::fs::read_to_string(d.join(&n)) {
                libs.push(json!({ "file": s(&d.join(&n)), "text": text }));
            }
        }
    }
    json!({ "dirs": dirs.iter().map(|p| s(p)).collect::<Vec<_>>(), "libs": libs })
}

/// Packs a library project into out/<name>.lib; with `install` the file is also copied to ~/coyote/libs.
pub fn pack_library(tc: &Toolchain, root: &Path, install: bool) -> Value {
    let info = crate::project::read_manifest(root);
    let Some(m) = info.manifest else { return json!({"ok": false, "output": format!("cannot read the project file: {}", info.error.unwrap_or_default())}) };
    let name = m.get("name").and_then(Value::as_str).unwrap_or("").to_string();
    let out = root.join("out").join(format!("{}.lib", name.to_lowercase()));
    let _ = std::fs::create_dir_all(out.parent().unwrap_or(root));
    let coyote = match tc.need("coyote") { Ok(c) => c, Err(e) => return json!({"ok": false, "output": e}) };
    let r = runner::capture(&coyote, &svec(&["lib", "pack", &s(root), "-o", &s(&out)]), Some(root));
    let output = text_of(&r);
    if r.code != 0 {
        return json!({"ok": false, "output": output});
    }
    if !install {
        return json!({"ok": true, "output": output, "file": s(&out)});
    }
    let dest = user_libs_dir().join(out.file_name().unwrap_or_default());
    let _ = std::fs::create_dir_all(dest.parent().unwrap_or(root));
    match std::fs::copy(&out, &dest) {
        Ok(_) => json!({"ok": true, "output": output, "file": s(&out), "installedTo": s(&dest)}),
        Err(e) => json!({"ok": false, "output": e.to_string()}),
    }
}

// ---- runs ----

/// The one running program (or debug session) at a time.
#[derive(Clone, Default)]
pub struct RunSlot {
    inner: Arc<Mutex<Option<RunHandle>>>,
}

#[derive(Clone)]
pub struct RunHandle {
    pub killed: Arc<std::sync::atomic::AtomicBool>,
    pub current: Arc<Mutex<Option<Proc>>>,
}

impl RunSlot {
    pub fn busy(&self) -> bool {
        self.inner.lock().map(|g| g.is_some()).unwrap_or(false)
    }
    fn claim(&self, h: RunHandle) -> bool {
        let Ok(mut g) = self.inner.lock() else { return false };
        if g.is_some() {
            return false;
        }
        *g = Some(h);
        true
    }
    fn release(&self) {
        if let Ok(mut g) = self.inner.lock() {
            *g = None;
        }
    }
    pub fn stop(&self) {
        if let Ok(g) = self.inner.lock() {
            if let Some(h) = g.as_ref() {
                h.killed.store(true, std::sync::atomic::Ordering::SeqCst);
                if let Some(p) = h.current.lock().ok().and_then(|c| c.clone()) {
                    p.kill();
                }
            }
        }
    }
    pub fn write(&self, text: &str) {
        if let Ok(g) = self.inner.lock() {
            if let Some(p) = g.as_ref().and_then(|h| h.current.lock().ok().and_then(|c| c.clone())) {
                p.write(text);
            }
        }
    }
    pub fn close_stdin(&self) {
        if let Ok(g) = self.inner.lock() {
            if let Some(p) = g.as_ref().and_then(|h| h.current.lock().ok().and_then(|c| c.clone())) {
                p.close_stdin();
            }
        }
    }
}

fn new_handle() -> RunHandle {
    RunHandle { killed: Arc::new(std::sync::atomic::AtomicBool::new(false)), current: Arc::new(Mutex::new(None)) }
}

fn out_cb(emit: &Emit, ev: &'static str, phase: &'static str) -> Arc<dyn Fn(String) + Send + Sync> {
    let e = emit.clone();
    Arc::new(move |t| e(ev, json!({"phase": phase, "text": t})))
}

/// Compiles `file` to a temporary .ml and runs it on the PVM. Events: run:out / run:err {phase, text}, run:exit {code, phase}.
pub fn run_file(tc: &Toolchain, slot: &RunSlot, file: &str, cwd: Option<PathBuf>, emit: Emit) -> Result<(), String> {
    let coyote = tc.need("coyote")?;
    let pvm = tc.need("pvm")?;
    let h = new_handle();
    if !slot.claim(h.clone()) {
        return Err("something is already running".into());
    }
    let slot = slot.clone();
    let file = file.to_string();
    std::thread::spawn(move || {
        let tmp = std::env::temp_dir().join(format!("coyote-studio-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)));
        let _ = std::fs::create_dir_all(&tmp);
        let ml = tmp.join("program.ml");
        let b = runner::capture(&coyote, &svec(&["build", &file, "-o", &s(&ml)]), cwd.as_deref());
        let finish = |code: i32, phase: &str| {
            let _ = std::fs::remove_dir_all(&tmp);
            slot.release();
            emit("run:exit", json!({"code": code, "phase": phase}));
        };
        if b.code != 0 {
            let t = if b.stderr.is_empty() { if b.stdout.is_empty() { b.error.clone().unwrap_or_default() } else { b.stdout.clone() } } else { b.stderr.clone() };
            emit("run:err", json!({"phase": "compile", "text": t}));
            return finish(b.code, "compile");
        }
        if h.killed.load(std::sync::atomic::Ordering::SeqCst) {
            return finish(130, "run");
        }
        let (tx, rx) = std::sync::mpsc::channel();
        let started = runner::start(&pvm, &svec(&["--allow-all", "--unbuffered", &s(&ml)]), cwd.as_deref(), out_cb(&emit, "run:out", "run"), out_cb(&emit, "run:err", "run"), Box::new(move |e: Exit| { let _ = tx.send(e); }));
        match started {
            Ok(p) => {
                if let Ok(mut c) = h.current.lock() {
                    *c = Some(p);
                }
                let e = rx.recv().unwrap_or_default();
                finish(e.code, "run")
            }
            Err(e) => {
                emit("run:err", json!({"phase": "run", "text": format!("{e}\n")}));
                finish(127, "run")
            }
        }
    });
    Ok(())
}

fn run_tool(slot: &RunSlot, tool: String, args: Vec<String>, root: PathBuf, emit: Emit) -> Result<(), String> {
    let h = new_handle();
    if !slot.claim(h.clone()) {
        return Err("something is already running".into());
    }
    let slot2 = slot.clone();
    let e2 = emit.clone();
    let started = runner::start(&tool, &args, Some(&root), out_cb(&emit, "run:out", "run"), out_cb(&emit, "run:err", "run"), Box::new(move |e: Exit| {
        slot2.release();
        e2("run:exit", json!({"code": e.code, "phase": "run"}));
    }));
    match started {
        Ok(p) => {
            if let Ok(mut c) = h.current.lock() {
                *c = Some(p);
            }
            Ok(())
        }
        Err(e) => {
            slot.release();
            Err(e)
        }
    }
}

/// Runs a cpx workflow of the project in `root`.
pub fn run_workflow(tc: &Toolchain, slot: &RunSlot, root: &Path, workflow: &str, emit: Emit) -> Result<(), String> {
    run_tool(slot, tc.need("cpx")?, svec(&["-C", &s(root), workflow]), root.to_path_buf(), emit)
}

pub fn run_cpm(tc: &Toolchain, slot: &RunSlot, root: &Path, args: &[String], emit: Emit) -> Result<(), String> {
    let mut a = svec(&["-C", &s(root)]);
    a.extend_from_slice(args);
    run_tool(slot, tc.need("cpm")?, a, root.to_path_buf(), emit)
}

/// `cpm init` for a new project of the given kind ("app", "library", "vui", or "template:<name or file>").
pub fn new_project(tc: &Toolchain, parent: &Path, name: &str, kind: &str) -> Result<String, String> {
    let dir = parent.join(name);
    if dir.is_dir() && std::fs::read_dir(&dir).map(|mut r| r.next().is_some()).unwrap_or(false) {
        return Err("the folder already exists and is not empty".into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut args = svec(&["-C", &s(&dir), "init", name]);
    match kind {
        k if k.starts_with("template:") => args.extend(svec(&["--template", &k["template:".len()..]])),
        "vui" => args.push("--vision".into()),
        "library" => args.extend(svec(&["--cyproj", "--library"])),
        _ => args.push("--cyproj".into()),
    }
    let r = runner::capture(&tc.need("cpm")?, &args, Some(&dir));
    if r.code == 0 { Ok(s(&dir)) } else { Err(text_of(&r)) }
}

/// One of the `cpm template` or `cpm sln` commands, run in `dir`; Ok is its output.
pub fn cpm_capture(tc: &Toolchain, dir: &Path, args: &[&str]) -> Result<String, String> {
    let mut a = svec(&["-C", &s(dir)]);
    a.extend(svec(args));
    let r = runner::capture(&tc.need("cpm")?, &a, Some(dir));
    if r.code == 0 { Ok(text_of(&r)) } else { Err(text_of(&r)) }
}

/// The templates `cpm template list` knows: `id <TAB> title <TAB> built-in|user [<TAB> description]` per line.
pub fn template_list(tc: &Toolchain) -> Result<Vec<Value>, String> {
    let out = cpm_capture(tc, &std::env::temp_dir(), &["template", "list"])?;
    Ok(out
        .lines()
        .filter_map(|l| {
            let f: Vec<&str> = l.trim_end_matches('\r').split('\t').collect();
            (f.len() >= 3).then(|| json!({"id": f[0], "title": f[1], "source": f[2], "description": f.get(3).copied().unwrap_or(""), "projectType": f.get(4).copied().unwrap_or("")}))
        })
        .collect())
}

/// Runs the solution file `file` with cpx (`build`, `start`, `check`, ...).
pub fn run_solution(tc: &Toolchain, slot: &RunSlot, file: &Path, workflow: &str, emit: Emit) -> Result<(), String> {
    let dir = file.parent().unwrap_or(Path::new(".")).to_path_buf();
    run_tool(slot, tc.need("cpx")?, svec(&["-S", &s(file), workflow]), dir, emit)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn fake_tool(dir: &Path, name: &str, script: &str) -> String {
        let p = dir.join(name);
        std::fs::write(&p, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        s(&p)
    }

    fn tc_with(d: &Path, tools: &[(&str, &str)]) -> Toolchain {
        let mut tc = Toolchain::default();
        for (n, script) in tools {
            tc.tools.insert(n.to_string(), fake_tool(d, n, script));
        }
        tc.dir = Some(s(d));
        tc
    }

    #[test]
    fn templates_are_listed_and_used() {
        let d = tempfile::tempdir().unwrap();
        let tc = tc_with(d.path(), &[("cpm", r#"if [ "$3" = template ]; then printf 'vui/notepad\tNotepad\tbuilt-in\tA note\twindows-app-vui\nMy App\tMy App\tuser\tdemo\n'; else echo "$@" > "$2/args.txt"; fi"#)]);
        let l = template_list(&tc).unwrap();
        assert_eq!(l.len(), 2);
        assert_eq!(l[1]["id"], "My App");
        assert_eq!(l[1]["source"], "user");
        assert_eq!(l[1]["description"], "demo");
        assert_eq!(l[0]["projectType"], "windows-app-vui");
        let made = new_project(&tc, d.path(), "Shiny", "template:My App").unwrap();
        let args = std::fs::read_to_string(Path::new(&made).join("args.txt")).unwrap();
        assert!(args.contains("init Shiny --template My App"), "{args}");
    }

    #[test]
    fn foreign_lib_is_copied_and_named() {
        let d = tempfile::tempdir().unwrap();
        let src = d.path().join("x.lib");
        std::fs::write(&src, "coyote-lib 1\nname Fancy.Math\nversion 1.0.0\nfile a.coy 3\nabc\n").unwrap();
        let proj = d.path().join("proj");
        assert_eq!(add_foreign_lib(&proj, &src).unwrap(), "Fancy.Math");
        assert!(proj.join(".coyote/libs/Fancy.Math.lib").exists());
        std::fs::write(&src, "nope").unwrap();
        assert!(add_foreign_lib(&proj, &src).is_err());
    }

    #[test]
    fn lib_dirs_include_ancestors() {
        let tc = Toolchain::default();
        let dirs = lib_dirs(&tc, Some(Path::new("/sln/App")));
        assert!(dirs.contains(&PathBuf::from("/sln/App/.coyote/libs")));
        assert!(dirs.contains(&PathBuf::from("/sln/.coyote/libs")));
    }

    #[test]
    fn check_maps_temp_file_back() {
        let d = tempfile::tempdir().unwrap();
        let tc = tc_with(d.path(), &[("cdt", r#"printf '[{"file":"%s","line":1,"column":2,"message":"bad in %s","severity":"error"}]' "$3" "$3""#)]);
        let f = d.path().join("a.coy");
        std::fs::write(&f, "x").unwrap();
        let r = check_text(&tc, &s(&f), "var x", None).unwrap();
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].file, s(&f));
        assert!(r[0].message.ends_with("bad in a.coy") || r[0].message.contains("a.coy"));
        assert!(std::fs::read_dir(d.path()).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().starts_with(".~studio-")));
    }

    #[test]
    fn run_file_emits_events_and_blocks_second_run() {
        let d = tempfile::tempdir().unwrap();
        let tc = tc_with(d.path(), &[("coyote", r#"echo ml > "$4""#), ("pvm", "echo hello; echo oops 1>&2; exit 2")]);
        let events = Arc::new(Mutex::new(Vec::<(String, Value)>::new()));
        let e2 = events.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        let emit: Emit = Arc::new(move |n, v| {
            e2.lock().unwrap().push((n.to_string(), v));
            if n == "run:exit" {
                let _ = tx.send(());
            }
        });
        let slot = RunSlot::default();
        run_file(&tc, &slot, "x.coy", None, emit.clone()).unwrap();
        assert!(run_file(&tc, &slot, "x.coy", None, emit).is_err());
        rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        let ev = events.lock().unwrap();
        assert!(ev.iter().any(|(n, v)| n == "run:out" && v["text"].as_str().unwrap().contains("hello")));
        assert!(ev.iter().any(|(n, v)| n == "run:err" && v["text"].as_str().unwrap().contains("oops")));
        let exit = ev.iter().find(|(n, _)| n == "run:exit").unwrap();
        assert_eq!(exit.1["code"], 2);
        drop(ev);
        std::thread::sleep(std::time::Duration::from_millis(50));
        assert!(!slot.busy());
    }

    #[test]
    fn compile_failure_reports_phase() {
        let d = tempfile::tempdir().unwrap();
        let tc = tc_with(d.path(), &[("coyote", "echo broken 1>&2; exit 1"), ("pvm", "exit 0")]);
        let events = Arc::new(Mutex::new(Vec::<(String, Value)>::new()));
        let e2 = events.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        let emit: Emit = Arc::new(move |n, v| { e2.lock().unwrap().push((n.to_string(), v)); if n == "run:exit" { let _ = tx.send(()); } });
        run_file(&tc, &RunSlot::default(), "x.coy", None, emit).unwrap();
        rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        let ev = events.lock().unwrap();
        assert!(ev.iter().any(|(n, v)| n == "run:err" && v["phase"] == "compile"));
        assert_eq!(ev.last().unwrap().1["phase"], "compile");
    }

    #[test]
    fn libs_first_folder_wins() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(a.path().join(".coyote/libs")).unwrap();
        std::fs::write(a.path().join(".coyote/libs/x.lib"), "A").unwrap();
        let bin = b.path().join("bin");
        std::fs::create_dir_all(b.path().join("libs")).unwrap();
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(b.path().join("libs/x.lib"), "B").unwrap();
        std::fs::write(b.path().join("libs/y.lib"), "Y").unwrap();
        let tc = Toolchain { dir: Some(s(&bin)), ..Default::default() };
        let v = read_libs(&tc, Some(a.path()));
        let libs = v["libs"].as_array().unwrap();
        assert_eq!(libs.len(), 2);
        assert_eq!(libs[0]["text"], "A");
    }
}
