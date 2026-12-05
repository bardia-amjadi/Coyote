//! A debugging session: compiles a .coy file, runs `pvm --debug` on it and exposes the line debugger (docs/debugging.md).
use crate::runner::{self, svec, Proc};
use crate::toolchain::Toolchain;
use crate::util::{s, Emit};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

type Waiters = Arc<Mutex<HashMap<String, VecDeque<Sender<Option<Value>>>>>>;

pub struct Debug {
    proc: Proc,
    waiters: Waiters,
    exited: Arc<AtomicBool>,
}

pub enum StartError {
    Compile(String),
    Other(String),
}

fn handle_line(line: &str, waiters: &Waiters, exited: &AtomicBool, emit: &Emit) {
    let line = line.trim();
    if line.is_empty() {
        return;
    }
    let Ok(ev) = serde_json::from_str::<Value>(line) else {
        emit("debug:event", json!({"event": "log", "text": format!("{line}\n")}));
        return;
    };
    let name = ev.get("event").and_then(Value::as_str).unwrap_or("").to_string();
    if let Some(tx) = waiters.lock().ok().and_then(|mut w| w.get_mut(&name).and_then(|q| q.pop_front())) {
        let _ = tx.send(Some(ev.clone()));
    }
    match name.as_str() {
        "output" | "stopped" | "inputRequested" | "runtimeError" => emit("debug:event", ev),
        "exited" => {
            exited.store(true, Ordering::SeqCst);
            emit("debug:event", ev);
        }
        _ => {}
    }
}

pub fn start(tc: &Toolchain, file: &str, cwd: Option<PathBuf>, breakpoints: &[(String, i64)], emit: Emit, on_end: Box<dyn FnOnce() + Send>) -> Result<Debug, StartError> {
    let coyote = tc.need("coyote").map_err(StartError::Other)?;
    let pvm = tc.need("pvm").map_err(StartError::Other)?;
    let tmp = std::env::temp_dir().join(format!("coyote-debug-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)));
    std::fs::create_dir_all(&tmp).map_err(|e| StartError::Other(e.to_string()))?;
    let ml = tmp.join("program.ml");
    let b = runner::capture(&coyote, &svec(&["build", file, "-o", &s(&ml)]), cwd.as_deref());
    if b.code != 0 {
        let _ = std::fs::remove_dir_all(&tmp);
        let t = [b.stderr.as_str(), b.stdout.as_str(), b.error.as_deref().unwrap_or("")].into_iter().find(|x| !x.trim().is_empty()).unwrap_or("").trim().to_string();
        return Err(StartError::Compile(t));
    }
    let waiters: Waiters = Arc::new(Mutex::new(HashMap::new()));
    let exited = Arc::new(AtomicBool::new(false));
    let buf = Arc::new(Mutex::new(String::new()));
    let (w2, x2, e2, b2) = (waiters.clone(), exited.clone(), emit.clone(), buf.clone());
    let on_out: Arc<dyn Fn(String) + Send + Sync> = Arc::new(move |chunk| {
        let mut lines = Vec::new();
        if let Ok(mut b) = b2.lock() {
            b.push_str(&chunk);
            while let Some(i) = b.find('\n') {
                lines.push(b[..i].to_string());
                b.drain(..=i);
            }
        }
        for l in lines {
            handle_line(&l, &w2, &x2, &e2);
        }
    });
    let e3 = emit.clone();
    let on_err: Arc<dyn Fn(String) + Send + Sync> = Arc::new(move |t| e3("debug:event", json!({"event": "log", "text": t})));
    let (w3, x3, e4) = (waiters.clone(), exited.clone(), emit.clone());
    let tmp2 = tmp.clone();
    let proc = runner::start(&pvm, &svec(&["--allow-all", "--debug", &s(&ml)]), cwd.as_deref(), on_out, on_err, Box::new(move |e| {
        if !x3.swap(true, Ordering::SeqCst) {
            e4("debug:event", json!({"event": "exited", "code": e.code}));
        }
        if let Ok(mut w) = w3.lock() {
            for (_, q) in w.drain() {
                for tx in q {
                    let _ = tx.send(None);
                }
            }
        }
        let _ = std::fs::remove_dir_all(&tmp2);
        on_end();
    }))
    .map_err(StartError::Other)?;
    let d = Debug { proc, waiters, exited };
    for (f, l) in breakpoints {
        d.set_breakpoint(f, *l);
    }
    Ok(d)
}

impl Debug {
    fn send(&self, cmd: &str) {
        if !self.exited.load(Ordering::SeqCst) {
            self.proc.write(&format!("{cmd}\n"));
        }
    }
    fn request(&self, cmd: &str, event: &str) -> Option<Value> {
        if self.exited.load(Ordering::SeqCst) {
            return None;
        }
        let (tx, rx) = channel();
        self.waiters.lock().ok()?.entry(event.to_string()).or_default().push_back(tx);
        self.send(cmd);
        rx.recv_timeout(Duration::from_secs(8)).ok().flatten()
    }
    pub fn set_breakpoint(&self, file: &str, line: i64) -> Option<Value> {
        self.request(&format!("break {file} {line}"), "breakpoint")
    }
    pub fn clear_breakpoint(&self, file: &str, line: i64) -> Option<Value> {
        self.request(&format!("unbreak {file} {line}"), "breakpoint")
    }
    pub fn resume(&self) {
        self.send("continue")
    }
    pub fn step_into(&self) {
        self.send("step")
    }
    pub fn step_over(&self) {
        self.send("next")
    }
    pub fn step_out(&self) {
        self.send("out")
    }
    pub fn stack(&self) -> Value {
        self.request("stack", "stack").and_then(|e| e.get("frames").cloned()).unwrap_or(json!([]))
    }
    pub fn variables(&self, frame: i64) -> Value {
        self.request(&format!("vars {frame}"), "vars").and_then(|e| e.get("vars").cloned()).unwrap_or(json!([]))
    }
    pub fn globals(&self) -> Value {
        self.request("globals", "globals").and_then(|e| e.get("vars").cloned()).unwrap_or(json!([]))
    }
    pub fn send_input(&self, text: &str) {
        self.send(&format!("stdin {}", serde_json::to_string(text).unwrap_or_default()));
    }
    pub fn end_input(&self) {
        self.send("stdineof")
    }
    pub fn stop(&self) {
        self.send("quit");
        let p = self.proc.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            p.kill();
        });
    }
}

pub fn path_of(p: &str) -> &Path {
    Path::new(p)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn session_answers_requests_and_reports_exit() {
        let d = tempfile::tempdir().unwrap();
        let w = |n: &str, body: &str| {
            let p = d.path().join(n);
            std::fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            s(&p)
        };
        let mut tc = Toolchain::default();
        tc.tools.insert("coyote".into(), w("coyote", r#"echo ml > "$4""#));
        tc.tools.insert("pvm".into(), w("pvm", r#"echo '{"event":"stopped","reason":"breakpoint","file":"a.coy","line":3}'
while read cmd rest; do
  case "$cmd" in
    break) echo '{"event":"breakpoint","ok":true}';;
    stack) echo '{"event":"stack","frames":[{"function":"main","line":3}]}';;
    vars) echo '{"event":"vars","vars":[{"name":"x","value":"1"}]}';;
    quit) echo '{"event":"exited","code":0}'; exit 0;;
  esac
done"#));
        let events = Arc::new(Mutex::new(Vec::<Value>::new()));
        let e2 = events.clone();
        let emit: Emit = Arc::new(move |_, v| e2.lock().unwrap().push(v));
        let (tx, rx) = channel();
        let dbg = start(&tc, "a.coy", None, &[("a.coy".into(), 3)], emit, Box::new(move || { let _ = tx.send(()); })).ok().unwrap();
        assert_eq!(dbg.stack()[0]["function"], "main");
        assert_eq!(dbg.variables(0)[0]["name"], "x");
        dbg.stop();
        rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let ev = events.lock().unwrap();
        assert!(ev.iter().any(|e| e["event"] == "stopped"));
        assert!(ev.iter().any(|e| e["event"] == "exited"));
        assert_eq!(dbg.stack(), json!([]));
    }

    #[test]
    fn compile_error_is_reported() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("coyote");
        std::fs::write(&p, "#!/bin/sh\necho 'syntax error' 1>&2\nexit 1\n").unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut tc = Toolchain::default();
        tc.tools.insert("coyote".into(), s(&p));
        tc.tools.insert("pvm".into(), s(&p));
        match start(&tc, "a.coy", None, &[], Arc::new(|_, _| {}), Box::new(|| {})) {
            Err(StartError::Compile(t)) => assert!(t.contains("syntax error")),
            _ => panic!("expected a compile error"),
        }
    }
}
