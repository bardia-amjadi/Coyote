#!/usr/bin/env python3
"""Check that every relative link in the Markdown docs points at a file that exists
(and, for #anchors, at a heading that exists). Usage: python3 tools/check_docs.py"""
import os, re, sys
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
files = ["README.md", "AGENTS.md", "FORAI.md"]
for d, _, fs in os.walk(os.path.join(root, "docs")):
    files += [os.path.relpath(os.path.join(d, f), root) for f in fs if f.endswith(".md")]

def slug(h):
    h = re.sub(r"[`*_]", "", h.strip().lower())
    h = re.sub(r"[^\w\- ]", "", h)
    return h.replace(" ", "-")

def anchors(path):
    out = set()
    for line in open(path, encoding="utf-8"):
        m = re.match(r"#{1,6}\s+(.*)", line)
        if m: out.add(slug(m.group(1)))
    return out

bad = 0
for f in files:
    src = os.path.join(root, f)
    text = re.sub(r"```.*?```", "", open(src, encoding="utf-8").read(), flags=re.S)
    text = re.sub(r"`[^`\n]*`", "", text)
    for m in re.finditer(r"\]\(([^)\s]+)\)", text):
        href = m.group(1)
        if re.match(r"^(https?:|mailto:)", href): continue
        path, _, frag = href.partition("#")
        tgt = src if not path else os.path.normpath(os.path.join(os.path.dirname(src), path))
        if not os.path.exists(tgt):
            print(f"{f}: missing file {href}"); bad += 1
        elif frag and tgt.endswith(".md") and frag not in anchors(tgt):
            print(f"{f}: missing anchor {href}"); bad += 1
print("links ok" if not bad else f"{bad} broken link(s)")
sys.exit(1 if bad else 0)
