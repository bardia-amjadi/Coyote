//! Integrated terminals: a real shell on a pseudo-terminal (ConPTY on Windows).
use crate::util::{Emit, Utf8Chunks};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde_json::json;
use std::io::{Read, Write};
use std::path::Path;

pub struct Term {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
}

pub fn default_shell() -> String {
    if cfg!(windows) {
        for c in ["powershell.exe", "cmd.exe"] {
            return c.to_string();
        }
    }
    std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".into())
}

pub fn open(id: u32, cwd: &Path, cols: u16, rows: u16, shell: Option<&str>, emit: Emit) -> Result<Term, String> {
    let pair = native_pty_system().openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }).map_err(|e| e.to_string())?;
    let mut cmd = CommandBuilder::new(shell.filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(default_shell));
    cmd.cwd(cwd);
    cmd.env("TERM", "xterm-256color");
    let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let killer = child.clone_killer();
    let e2 = emit.clone();
    std::thread::spawn(move || {
        let mut dec = Utf8Chunks::default();
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let t = dec.push(&buf[..n]);
                    if !t.is_empty() {
                        e2("term:data", json!({"id": id, "data": t}));
                    }
                }
            }
        }
    });
    std::thread::spawn(move || {
        let code = child.wait().map(|s| s.exit_code() as i64).unwrap_or(-1);
        emit("term:exit", json!({"id": id, "code": code}));
    });
    Ok(Term { master: pair.master, writer, killer })
}

impl Term {
    pub fn write(&mut self, data: &str) {
        let _ = self.writer.write_all(data.as_bytes());
        let _ = self.writer.flush();
    }
    pub fn resize(&self, cols: u16, rows: u16) {
        let _ = self.master.resize(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 });
    }
    pub fn kill(&mut self) {
        let _ = self.killer.kill();
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    #[test]
    fn shell_runs_commands() {
        let out = Arc::new(Mutex::new(String::new()));
        let o2 = out.clone();
        let emit: Emit = Arc::new(move |n, v| {
            if n == "term:data" {
                o2.lock().unwrap().push_str(v["data"].as_str().unwrap_or(""));
            }
        });
        let mut t = open(1, Path::new("/"), 80, 24, Some("/bin/sh"), emit).unwrap();
        t.write("echo studio-$((20+22))\nexit\n");
        let end = Instant::now() + Duration::from_secs(5);
        while Instant::now() < end && !out.lock().unwrap().contains("studio-42") {
            std::thread::sleep(Duration::from_millis(50));
        }
        t.kill();
        assert!(out.lock().unwrap().contains("studio-42"));
    }
}
