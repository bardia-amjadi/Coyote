#!/usr/bin/env python3
"""Builds the one-file Coyote setup:  stub (the Tauri setup program)  +  payload zip  ->  Coyote-Setup.exe

  tools/make_setup_payload.py <layout-dir> <out> [--stub Coyote-Setup-stub.exe]

<layout-dir> is what tools/make_setup_layout.py wrote (components.json + one zip per component).
The payload zip holds components.json and, for every component that is shipped (not a download), its files as `<id>/<path>`.
With --stub the zip is appended to the stub, which is how the setup finds it again (it reads the zip from the end of its own .exe);
without it <out> is just the zip (the setup also accepts it as `payload.zip` next to the .exe, handy for testing).
Zip64 is not used on purpose: the setup does not read it, and a payload that big should be split into downloads instead.
"""
import argparse, json, os, shutil, sys, zipfile

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("layout"); ap.add_argument("out"); ap.add_argument("--stub")
    a = ap.parse_args()
    with open(os.path.join(a.layout, "components.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    tmp = a.out + ".payload.tmp"
    n = 0
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9, allowZip64=False) as z:
        z.writestr("components.json", json.dumps(manifest, indent=2))
        for c in manifest["components"]:
            src = os.path.join(a.layout, c.get("payload", ""))
            if not c.get("payload") or not os.path.isfile(src):
                print("not shipped (download or missing):", c["id"]); continue
            with zipfile.ZipFile(src) as zi:
                for info in zi.infolist():
                    if info.is_dir():
                        continue
                    z.writestr(zipfile.ZipInfo(c["id"] + "/" + info.filename, info.date_time), zi.read(info), zipfile.ZIP_DEFLATED, 9)
                    n += 1
    if a.stub:
        with open(a.out, "wb") as out:
            with open(a.stub, "rb") as s: shutil.copyfileobj(s, out)
            with open(tmp, "rb") as p: shutil.copyfileobj(p, out)
        os.remove(tmp)
    else:
        os.replace(tmp, a.out)
    print("wrote", a.out, "with", n, "files")

if __name__ == "__main__":
    sys.exit(main())
