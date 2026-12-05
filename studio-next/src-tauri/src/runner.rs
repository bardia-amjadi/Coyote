//! Runs external programs with streamed output. Never uses a shell.
use crate::util::Utf8Chunks;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone, Default)]
pub struct Exit {
    pub code: i32,
    pub error: Option<String>,
}

#[derive(Clone)]
pub struct Proc {
    child: Arc<Mutex<Child>>,
    stdin: Arc<Mutex<Option<ChildStdin>>>,
}

impl Proc {
    pub fn kill(&self) {
        if let Ok(mut c) = self.child.lock() {
            let _ = c.kill();
        }
    }
    pub fn write(&self, text: &str) {
        if let Ok(mut g) = self.stdin.lock() {
            if let Some(s) = g.as_mut() {
                if s.write_all(text.as_bytes()).is_err() || s.flush().is_err() {
                    *g = None;
                }
            }
        }
    }
    pub fn close_stdin(&self) {
        if let Ok(mut g) = self.stdin.lock() {
            *g = None;
        }
    }
}

fn command(cmd: &str, args: &[String], cwd: Option<&Path>) -> Command {
    let mut c = Command::new(cmd);
    c.args(args);
    if let Some(d) = cwd {
        c.current_dir(d);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

fn pump<R: Read + Send + 'static>(mut r: R, on: Arc<dyn Fn(String) + Send + Sync>) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut dec = Utf8Chunks::default();
        let mut buf = [0u8; 8192];
        loop {
            match r.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let t = dec.push(&buf[..n]);
                    if !t.is_empty() {
                        on(t);
                    }
                }
            }
        }
    })
}

/// Starts `cmd args`; `on_exit` runs after the process ended and its output was delivered.
pub fn start(
    cmd: &str,
    args: &[String],
    cwd: Option<&Path>,
    on_out: Arc<dyn Fn(String) + Send + Sync>,
    on_err: Arc<dyn Fn(String) + Send + Sync>,
    on_exit: Box<dyn FnOnce(Exit) + Send>,
) -> Result<Proc, String> {
    let mut c = command(cmd, args, cwd);
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| if e.kind() == std::io::ErrorKind::NotFound { format!("cannot start '{cmd}' (not found)") } else { e.to_string() })?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let stdin = child.stdin.take();
    let proc = Proc { child: Arc::new(Mutex::new(child)), stdin: Arc::new(Mutex::new(stdin)) };
    let hs: Vec<_> = stdout.map(|o| pump(o, on_out)).into_iter().chain(stderr.map(|e| pump(e, on_err))).collect();
    let waiter = proc.clone();
    thread::spawn(move || {
        let code = loop {
            let st = waiter.child.lock().ok().and_then(|mut c| c.try_wait().ok().flatten());
            if let Some(s) = st {
                break s.code().unwrap_or(128);
            }
            thread::sleep(Duration::from_millis(15));
        };
        for h in hs {
            let _ = h.join();
        }
        waiter.close_stdin();
        on_exit(Exit { code, error: None });
    });
    Ok(proc)
}

#[derive(Debug, Default)]
pub struct Captured {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
    pub error: Option<String>,
}

/// Runs to completion and collects output (stdin is closed).
pub fn capture(cmd: &str, args: &[String], cwd: Option<&Path>) -> Captured {
    let mut c = command(cmd, args, cwd);
    c.stdin(Stdio::null());
    match c.output() {
        Ok(o) => Captured { code: o.status.code().unwrap_or(128), stdout: String::from_utf8_lossy(&o.stdout).into_owned(), stderr: String::from_utf8_lossy(&o.stderr).into_owned(), error: None },
        Err(e) => Captured { code: 127, error: Some(if e.kind() == std::io::ErrorKind::NotFound { format!("cannot start '{cmd}' (not found)") } else { e.to_string() }), ..Default::default() },
    }
}

pub fn svec(a: &[&str]) -> Vec<String> {
    a.iter().map(|s| s.to_string()).collect()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn streams_and_exits() {
        let out = Arc::new(Mutex::new(String::new()));
        let o2 = out.clone();
        let (tx, rx) = mpsc::channel();
        start("sh", &svec(&["-c", "echo one; echo two 1>&2; exit 3"]), None, Arc::new(move |t| o2.lock().unwrap().push_str(&t)), Arc::new(|_| {}), Box::new(move |e| tx.send(e.code).unwrap())).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(5)).unwrap(), 3);
        assert_eq!(out.lock().unwrap().trim(), "one");
    }

    #[test]
    fn stdin_and_kill() {
        let out = Arc::new(Mutex::new(String::new()));
        let o2 = out.clone();
        let (tx, rx) = mpsc::channel();
        let p = start("cat", &[], None, Arc::new(move |t| o2.lock().unwrap().push_str(&t)), Arc::new(|_| {}), Box::new(move |e| tx.send(e.code).unwrap())).unwrap();
        p.write("hello\n");
        p.close_stdin();
        rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(out.lock().unwrap().trim(), "hello");
        let (tx2, rx2) = mpsc::channel();
        let p2 = start("sleep", &svec(&["30"]), None, Arc::new(|_| {}), Arc::new(|_| {}), Box::new(move |e| tx2.send(e.code).unwrap())).unwrap();
        p2.kill();
        rx2.recv_timeout(Duration::from_secs(5)).unwrap();
    }

    #[test]
    fn capture_and_missing() {
        let c = capture("sh", &svec(&["-c", "echo hi"]), None);
        assert_eq!((c.code, c.stdout.trim()), (0, "hi"));
        assert!(capture("definitely-not-a-program", &[], None).error.unwrap().contains("not found"));
        assert!(start("definitely-not-a-program", &[], None, Arc::new(|_| {}), Arc::new(|_| {}), Box::new(|_| {})).is_err());
    }
}
