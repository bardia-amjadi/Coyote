#!/usr/bin/env python3
"""Builds the folder the Win32 setup installs from:  Coyote-Setup.exe + components.json + one zip per component.

  tools/make_setup_layout.py <stage-dir> <out-dir> [--setup-exe Coyote-Setup.exe] [--url-vision URL] [--url-native URL] [--vision-default]

<stage-dir> is what tools/stage.sh produced. The zips hold paths relative to the install folder, so the setup
just extracts them over it. A component whose files are missing from the stage (for example clang/) is left out.
Optional design packs (everything in vision/styles except Material and Bootstrap) become one component each.
Giving --url-vision makes the Vision UI zip downloadable: it is then NOT copied next to the setup.
"""
import argparse, hashlib, json, os, shutil, sys, zipfile

def add_tree(z, root, prefix, sizes):
    n = 0
    for base, _, files in os.walk(root):
        for f in sorted(files):
            full = os.path.join(base, f)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            z.write(full, (prefix + rel) if prefix else rel)
            sizes[0] += os.path.getsize(full)
            n += 1
    return n

def build(out, name, parts):
    """parts = [(source dir or file, archive prefix)] -> (zip path, installed bytes) or None when empty."""
    sizes = [0]
    path = os.path.join(out, name)
    count = 0
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for src, prefix in parts:
            if os.path.isdir(src):
                count += add_tree(z, src, prefix, sizes)
            elif os.path.isfile(src):
                z.write(src, prefix); sizes[0] += os.path.getsize(src); count += 1
    if count == 0:
        os.remove(path)
        return None
    return path, sizes[0]

def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("stage"); ap.add_argument("out")
    ap.add_argument("--setup-exe"); ap.add_argument("--url-vision"); ap.add_argument("--url-native")
    ap.add_argument("--vision-default", action="store_true", help="tick Vision UI at the start")
    a = ap.parse_args()
    st, out = a.stage, a.out
    version = open(os.path.join(st, "VERSION")).read().strip() if os.path.exists(os.path.join(st, "VERSION")) else "0.0.0"
    shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    J = lambda *p: os.path.join(st, *p)
    defs = [
        dict(id="core", title="Coyote tools and libraries", description="The compiler, the PVM, cpm, cpx, cdt, the standard libraries, docs and samples.",
             required=True, zip="core.zip", parts=[(J("bin"), "bin/"), (J("libs"), "libs/"), (J("docs"), "docs/"), (J("samples"), "samples/"), (J("assets"), "assets/"), (J("coyote.ico"), "coyote.ico"), (J("VERSION"), "VERSION")]),
        dict(id="native", title="Native compiler (LLVM / clang)", description="Builds fast native programs. Needs about 300 MB.",
             zip="native.zip", needs=["core"], url=a.url_native, parts=[(J("clang"), "clang/")]),
        dict(id="studio", title="Coyote Studio", description="The editor: projects, debugger, Vision UI designer, Git, terminal.",
             zip="studio.zip", needs=["core"], parts=[(J("studio"), "studio/")]),
        dict(id="vision", title="Vision UI", description="Windows desktop apps with XML windows (the Windows App (VUI) project type).",
             default=a.vision_default, zip="vision.zip", needs=["core"], url=a.url_vision,
             parts=[(J("vision", "libs"), "libs/"), (J("vision", "styles", "Material.xml"), "vision/styles/Material.xml"), (J("vision", "styles", "Bootstrap.xml"), "vision/styles/Bootstrap.xml")]),
        dict(id="vscode", title="VS Code extension", description="Highlighting, diagnostics and file nesting for .coy files in VS Code.",
             default=False, zip="vscode.zip", needs=["core"], parts=[(J("extras"), "extras/")]),
    ]
    # more Vision UI design packs (vision/styles/*.xml): one optional component each, installed into <app>\vision\styles
    shipped = ("Material", "Bootstrap")
    styles_dir = J("vision", "styles")
    for f in sorted(os.listdir(styles_dir)) if os.path.isdir(styles_dir) else []:
        name, ext = os.path.splitext(f)
        if ext.lower() != ".xml" or name in shipped: continue
        defs.append(dict(id="pack-" + name.lower(), title="Design pack: " + name, description="The " + name + " look for Vision UI windows (colors, fonts and ready-made styles). Add it to a project from the designer.",
                         default=False, zip="pack-" + name.lower() + ".zip", needs=["vision"], parts=[(os.path.join(styles_dir, f), "vision/styles/" + f)]))
    comps = []
    for d in defs:
        built = build(out, d["zip"], d["parts"])
        if not built:
            print("skipped (nothing staged):", d["id"]); continue
        path, size = built
        c = {"id": d["id"], "title": d["title"], "description": d["description"], "payload": d["zip"], "sha256": sha256(path), "sizeBytes": size}
        if d.get("required"): c["required"] = True
        if "default" in d: c["default"] = d["default"]
        if d.get("needs"): c["needs"] = d["needs"]
        if d.get("url"):
            c["url"] = d["url"]
            os.replace(path, os.path.join(out, "_to-upload-" + d["zip"]))   # served from the URL, not shipped with the setup
        comps.append(c)
    manifest = {"product": "Coyote", "version": version, "components": comps,
                "tasks": [{"id": "addtopath", "title": "Add Coyote to my PATH"}, {"id": "assoc", "title": "Open .coy, .cysln and .cytpl files with Coyote"}]}
    with open(os.path.join(out, "components.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2); f.write("\n")
    if os.path.exists(J("coyote.ico")): shutil.copy(J("coyote.ico"), out)
    if a.setup_exe: shutil.copy(a.setup_exe, os.path.join(out, "Coyote-Setup.exe"))
    print("layout written to", out, "with", len(comps), "components")

if __name__ == "__main__":
    sys.exit(main())
