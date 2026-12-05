//! Small shared helpers: the event emitter type, path text, UTF-8 chunk decoding.
use serde_json::Value;
use std::path::Path;
use std::sync::Arc;

/// Sends an event to the UI (`emit("run:out", json)`). The Tauri layer provides it; tests use a recorder.
pub type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;

pub fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// Decodes a byte stream in chunks without splitting a multi-byte character: the incomplete tail is kept for the next call.
#[derive(Default)]
pub struct Utf8Chunks {
    tail: Vec<u8>,
}

impl Utf8Chunks {
    pub fn push(&mut self, bytes: &[u8]) -> String {
        self.tail.extend_from_slice(bytes);
        match std::str::from_utf8(&self.tail) {
            Ok(t) => {
                let out = t.to_string();
                self.tail.clear();
                out
            }
            Err(e) => {
                let good = e.valid_up_to();
                // an error_len means real garbage in the middle: decode lossily up to the end; otherwise keep the incomplete tail
                if e.error_len().is_some() {
                    let out = String::from_utf8_lossy(&self.tail).into_owned();
                    self.tail.clear();
                    out
                } else {
                    let out = String::from_utf8_lossy(&self.tail[..good]).into_owned();
                    self.tail.drain(..good);
                    out
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_split_across_chunks() {
        let bytes = "héllo €".as_bytes();
        let mut d = Utf8Chunks::default();
        let mut out = String::new();
        for b in bytes.chunks(1) {
            out.push_str(&d.push(b));
        }
        assert_eq!(out, "héllo €");
    }
}
