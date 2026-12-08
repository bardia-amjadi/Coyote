//! The payload: one zip that is either appended to the setup .exe (one file to hand out) or lying next to it as payload.zip.
//! Entries are `components.json` and `<component id>/<path inside the install folder>`.
//! Only what the payload builder (tools/make_setup_payload.py) writes is supported: stored or deflated entries, no zip64, no encryption.
use flate2::read::DeflateDecoder;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component as PathPart, Path, PathBuf};

#[derive(Clone, Debug)]
pub struct Entry {
    pub name: String,
    method: u16,
    crc: u32,
    csize: u64,
    usize_: u64,
    offset: u64,
}

pub struct Payload {
    file: File,
    entries: Vec<Entry>,
    /// Where the zip starts inside its file: the length of the setup program in front of it (0 for a plain payload.zip).
    pub base: u64,
}

fn u16le(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn u32le(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

/// A name from the zip becomes a path under `dest`; anything that could leave it is refused.
pub fn safe_join(dest: &Path, name: &str) -> Result<PathBuf, String> {
    let rel = Path::new(name);
    let mut out = dest.to_path_buf();
    for p in rel.components() {
        match p {
            PathPart::Normal(s) => {
                let s = s.to_string_lossy();
                if s.contains(':') || s.contains('\\') {
                    return Err(format!("unsafe path in payload: {name}"));
                }
                out.push(&*s);
            }
            PathPart::CurDir => {}
            _ => return Err(format!("unsafe path in payload: {name}")),
        }
    }
    Ok(out)
}

impl Payload {
    pub fn open(path: &Path) -> Result<Payload, String> {
        let mut file = File::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
        let len = file.metadata().map_err(|e| e.to_string())?.len();
        let tail = len.min(65_557);
        file.seek(SeekFrom::Start(len - tail)).map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; tail as usize];
        file.read_exact(&mut buf).map_err(|e| e.to_string())?;
        let at = (0..buf.len().saturating_sub(21)).rev().find(|&i| buf[i..i + 4] == [0x50, 0x4b, 0x05, 0x06]).ok_or("no zip payload found")?;
        let eocd = len - tail + at as u64;
        let count = u16le(&buf, at + 10) as usize;
        let cd_size = u32le(&buf, at + 12) as u64;
        let cd_off = u32le(&buf, at + 16) as u64;
        if count == 0xFFFF || cd_size == 0xFFFF_FFFF || cd_off == 0xFFFF_FFFF {
            return Err("zip64 payloads are not supported".into());
        }
        // a zip glued to the end of an .exe stores offsets from its own start: find that start
        let cd_actual = eocd.checked_sub(cd_size).ok_or("corrupt payload directory")?;
        let base = cd_actual.checked_sub(cd_off).ok_or("corrupt payload directory")?;
        file.seek(SeekFrom::Start(cd_actual)).map_err(|e| e.to_string())?;
        let mut cd = vec![0u8; cd_size as usize];
        file.read_exact(&mut cd).map_err(|e| e.to_string())?;
        let mut entries = Vec::with_capacity(count);
        let mut p = 0usize;
        while p + 46 <= cd.len() && cd[p..p + 4] == [0x50, 0x4b, 0x01, 0x02] {
            let (nl, el, cl) = (u16le(&cd, p + 28) as usize, u16le(&cd, p + 30) as usize, u16le(&cd, p + 32) as usize);
            if p + 46 + nl > cd.len() {
                return Err("corrupt payload directory".into());
            }
            let name = String::from_utf8_lossy(&cd[p + 46..p + 46 + nl]).replace('\\', "/");
            entries.push(Entry { name, method: u16le(&cd, p + 10), crc: u32le(&cd, p + 16), csize: u32le(&cd, p + 20) as u64, usize_: u32le(&cd, p + 24) as u64, offset: base + u32le(&cd, p + 42) as u64 });
            p += 46 + nl + el + cl;
        }
        if entries.len() != count {
            return Err("corrupt payload directory".into());
        }
        Ok(Payload { file, entries, base })
    }

    /// The payload of this setup: the zip at the end of the running .exe, else payload.zip next to it.
    pub fn locate(exe: &Path) -> Result<Payload, String> {
        match Payload::open(exe) {
            Ok(p) if p.has("components.json") => Ok(p),
            _ => {
                let side = exe.parent().unwrap_or(Path::new(".")).join("payload.zip");
                Payload::open(&side).map_err(|_| "This setup has no files to install (no payload found in it or next to it).".to_string())
            }
        }
    }

    pub fn has(&self, name: &str) -> bool {
        self.entries.iter().any(|e| e.name == name)
    }

    /// Uncompressed bytes of everything under `<prefix>/`.
    pub fn size_of(&self, prefix: &str) -> u64 {
        let pre = format!("{}/", prefix.trim_end_matches('/'));
        self.entries.iter().filter(|e| e.name.starts_with(&pre)).map(|e| e.usize_).sum()
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    /// Streams one entry into `out`, checking its CRC. Returns the bytes written.
    fn copy_entry(&mut self, e: &Entry, out: &mut dyn Write, tick: &mut dyn FnMut(u64)) -> Result<u64, String> {
        self.file.seek(SeekFrom::Start(e.offset)).map_err(|x| x.to_string())?;
        let mut h = [0u8; 30];
        self.file.read_exact(&mut h).map_err(|x| x.to_string())?;
        if h[0..4] != [0x50, 0x4b, 0x03, 0x04] {
            return Err(format!("corrupt payload entry {}", e.name));
        }
        let skip = u16le(&h, 26) as i64 + u16le(&h, 28) as i64;
        self.file.seek(SeekFrom::Current(skip)).map_err(|x| x.to_string())?;
        let raw = (&mut self.file).take(e.csize);
        let mut src: Box<dyn Read> = match e.method {
            0 => Box::new(raw),
            8 => Box::new(DeflateDecoder::new(raw)),
            m => return Err(format!("{}: unsupported compression method {m}", e.name)),
        };
        let mut crc = crc32fast::Hasher::new();
        let mut buf = vec![0u8; 256 * 1024];
        let mut total = 0u64;
        loop {
            let n = src.read(&mut buf).map_err(|x| format!("{}: {x}", e.name))?;
            if n == 0 {
                break;
            }
            crc.update(&buf[..n]);
            out.write_all(&buf[..n]).map_err(|x| x.to_string())?;
            total += n as u64;
            tick(n as u64);
        }
        if total != e.usize_ || crc.finalize() != e.crc {
            return Err(format!("{} is damaged (size or checksum mismatch)", e.name));
        }
        Ok(total)
    }

    pub fn read_text(&mut self, name: &str) -> Result<String, String> {
        let e = self.entries.iter().find(|e| e.name == name).cloned().ok_or(format!("{name} is not in the payload"))?;
        let mut v = Vec::new();
        self.copy_entry(&e, &mut v, &mut |_| {})?;
        String::from_utf8(v).map_err(|e| e.to_string())
    }

    /// Extracts every entry under `<prefix>/` into `dest` (without the prefix). `tick` gets the bytes written so far for this call's files.
    pub fn extract(&mut self, prefix: &str, dest: &Path, tick: &mut dyn FnMut(u64)) -> Result<usize, String> {
        let pre = format!("{}/", prefix.trim_end_matches('/'));
        let list: Vec<Entry> = self.entries.iter().filter(|e| e.name.starts_with(&pre)).cloned().collect();
        let mut files = 0;
        for e in list {
            let rel = &e.name[pre.len()..];
            if rel.is_empty() {
                continue;
            }
            let target = safe_join(dest, rel)?;
            if e.name.ends_with('/') {
                std::fs::create_dir_all(&target).map_err(|x| x.to_string())?;
                continue;
            }
            if let Some(d) = target.parent() {
                std::fs::create_dir_all(d).map_err(|x| format!("cannot create {}: {x}", d.display()))?;
            }
            let mut f = File::create(&target).map_err(|x| format!("cannot write {}: {x}", target.display()))?;
            self.copy_entry(&e, &mut f, tick)?;
            files += 1;
        }
        Ok(files)
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// Writes a zip (stored entries, or deflated when `deflate`) the way the payload builder does.
    pub fn make_zip(items: &[(&str, &[u8])], deflate: bool) -> Vec<u8> {
        use flate2::{write::DeflateEncoder, Compression};
        let mut out = Vec::new();
        let mut cd = Vec::new();
        for (name, data) in items {
            let off = out.len() as u32;
            let crc = crc32fast::hash(data);
            let (method, body) = if deflate {
                let mut e = DeflateEncoder::new(Vec::new(), Compression::default());
                e.write_all(data).unwrap();
                (8u16, e.finish().unwrap())
            } else {
                (0u16, data.to_vec())
            };
            let mut lh = vec![0x50, 0x4b, 3, 4, 20, 0, 0, 0];
            lh.extend(method.to_le_bytes());
            lh.extend([0, 0, 0, 0]);
            lh.extend(crc.to_le_bytes());
            lh.extend((body.len() as u32).to_le_bytes());
            lh.extend((data.len() as u32).to_le_bytes());
            lh.extend((name.len() as u16).to_le_bytes());
            lh.extend([0, 0]);
            out.extend(lh);
            out.extend(name.as_bytes());
            out.extend(&body);
            let mut c = vec![0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 0];
            c.extend(method.to_le_bytes());
            c.extend([0, 0, 0, 0]);
            c.extend(crc.to_le_bytes());
            c.extend((body.len() as u32).to_le_bytes());
            c.extend((data.len() as u32).to_le_bytes());
            c.extend((name.len() as u16).to_le_bytes());
            c.extend([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            c.extend(off.to_le_bytes());
            c.extend(name.as_bytes());
            cd.extend(c);
        }
        let cd_off = out.len() as u32;
        out.extend(&cd);
        out.extend([0x50, 0x4b, 5, 6, 0, 0, 0, 0]);
        out.extend((items.len() as u16).to_le_bytes());
        out.extend((items.len() as u16).to_le_bytes());
        out.extend((cd.len() as u32).to_le_bytes());
        out.extend(cd_off.to_le_bytes());
        out.extend([0, 0]);
        out
    }

    #[test]
    fn extracts_stored_and_deflated_even_behind_an_exe() {
        for deflate in [false, true] {
            let d = tempfile::tempdir().unwrap();
            let zip = make_zip(&[("components.json", b"{}"), ("core/bin/coyote.exe", &vec![7u8; 100_000]), ("core/docs/a.md", b"hello"), ("studio/x.txt", b"s")], deflate);
            let mut exe = vec![0x4d, 0x5a];
            exe.extend(vec![0u8; 5000]);
            exe.extend(&zip);
            let f = d.path().join("Setup.exe");
            std::fs::write(&f, &exe).unwrap();
            let mut p = Payload::locate(&f).unwrap();
            assert_eq!(p.read_text("components.json").unwrap(), "{}");
            let dest = d.path().join("out");
            let mut bytes = 0;
            assert_eq!(p.extract("core", &dest, &mut |n| bytes += n).unwrap(), 2);
            assert_eq!(bytes, 100_005);
            assert_eq!(std::fs::read(dest.join("docs/a.md")).unwrap(), b"hello");
            assert!(!dest.join("x.txt").exists());
        }
    }

    #[test]
    fn falls_back_to_payload_zip_next_to_the_exe() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("Setup.exe"), b"MZ plain exe").unwrap();
        assert!(Payload::locate(&d.path().join("Setup.exe")).is_err());
        std::fs::write(d.path().join("payload.zip"), make_zip(&[("components.json", b"{}")], false)).unwrap();
        assert!(Payload::locate(&d.path().join("Setup.exe")).unwrap().has("components.json"));
    }

    #[test]
    fn damaged_entry_and_unsafe_names_are_refused() {
        let d = tempfile::tempdir().unwrap();
        let mut zip = make_zip(&[("core/a.txt", b"abcdef")], false);
        zip[40] ^= 0xff; // flip a data byte: 30-byte header + 10-byte name
        std::fs::write(d.path().join("payload.zip"), &zip).unwrap();
        let mut p = Payload::open(&d.path().join("payload.zip")).unwrap();
        assert!(p.extract("core", &d.path().join("o"), &mut |_| {}).unwrap_err().contains("damaged"));
        assert!(safe_join(d.path(), "../evil").is_err());
        assert!(safe_join(d.path(), "/abs").is_err());
        assert!(safe_join(d.path(), "C:/x").is_err());
        assert!(safe_join(d.path(), "a/b/c.txt").unwrap().ends_with("a/b/c.txt"));
    }

    /// The real payload builder (tools/make_setup_payload.py) and this reader must agree. Skipped when python3 is not installed.
    #[test]
    fn reads_what_the_python_builder_writes() {
        let d = tempfile::tempdir().unwrap();
        let lay = d.path().join("layout");
        std::fs::create_dir_all(&lay).unwrap();
        std::fs::write(lay.join("components.json"), r#"{"components":[{"id":"core","title":"Core","required":true,"payload":"core.zip"}]}"#).unwrap();
        std::fs::write(lay.join("core.zip"), make_zip(&[("bin/a.txt", b"alpha"), ("VERSION", b"1")], true)).unwrap();
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tools/make_setup_payload.py");
        let stub = d.path().join("stub.exe");
        std::fs::write(&stub, vec![0x4du8; 777]).unwrap();
        let out = d.path().join("Setup.exe");
        let Ok(st) = std::process::Command::new("python3").arg(&script).arg(&lay).arg(&out).arg("--stub").arg(&stub).status() else { return };
        assert!(st.success());
        let mut p = Payload::locate(&out).unwrap();
        assert_eq!(p.base, 777);
        let dest = d.path().join("o");
        assert_eq!(p.extract("core", &dest, &mut |_| {}).unwrap(), 2);
        assert_eq!(std::fs::read(dest.join("bin/a.txt")).unwrap(), b"alpha");
    }
}
