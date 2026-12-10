#!/usr/bin/env python3
"""Build the Coyote website (GitHub Pages) from README.md, docs/ and docs/learn/.
Usage: python3 tools/make_site.py <out-dir>      (needs: pip install markdown)"""
import os, re, sys, html, shutil
import markdown

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "site")
version = open(os.path.join(root, "VERSION")).read().strip()

LEARN = [f for f in sorted(os.listdir(os.path.join(root, "docs", "learn"))) if f.endswith(".md")]
REF = ["language", "libraries", "vision", "projects", "cpm", "compiler", "debugging", "templates", "installer", "studio-next", "testing", "architecture"]

def title_of(path, fallback):
    for line in open(path, encoding="utf-8"):
        if line.startswith("# "): return line[2:].strip()
    return fallback

pages = []   # (section, out_rel, src, title)
for f in LEARN:
    pages.append(("Learn", "learn/" + f[:-3] + ".html", os.path.join(root, "docs", "learn", f), title_of(os.path.join(root, "docs", "learn", f), f)))
for n in REF:
    p = os.path.join(root, "docs", n + ".md")
    if os.path.exists(p): pages.append(("Reference", n + ".html", p, title_of(p, n)))
known = {os.path.relpath(s, root).replace("\\", "/"): o for _, o, s, _ in pages}

CSS = """:root{--bg:#fff;--fg:#1d2330;--mut:#667;--ac:#2f6fed;--cd:#f3f5f9;--bd:#dde2ea}
@media(prefers-color-scheme:dark){:root{--bg:#14171d;--fg:#e4e8f0;--mut:#98a;--ac:#7aa7ff;--cd:#1d222b;--bd:#2c333f}}
*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,sans-serif;background:var(--bg);color:var(--fg);display:flex;min-height:100vh}
nav{width:260px;flex:none;padding:20px;border-right:1px solid var(--bd);background:var(--cd);position:sticky;top:0;height:100vh;overflow:auto}
nav h4{margin:18px 0 6px;font-size:12px;text-transform:uppercase;color:var(--mut)}nav a{display:block;padding:3px 0;color:var(--fg);text-decoration:none;font-size:14px}
nav a:hover,nav a.cur{color:var(--ac)}main{flex:1;max-width:860px;padding:32px 40px}a{color:var(--ac)}
pre{background:var(--cd);border:1px solid var(--bd);padding:12px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,Consolas,monospace;font-size:.92em}
table{border-collapse:collapse}td,th{border:1px solid var(--bd);padding:4px 10px}.hero{padding:24px 0}.hero h1{font-size:2.4em;margin:0}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}.cards a{border:1px solid var(--bd);border-radius:10px;padding:14px;background:var(--cd);text-decoration:none;color:var(--fg)}
@media(max-width:800px){body{display:block}nav{width:auto;height:auto;position:static}main{padding:20px}}"""

def nav(cur, depth):
    pre = "../" * depth
    s = f'<a href="{pre}index.html"><b>Coyote {version}</b></a>'
    sec = None
    for section, o, _, t in pages:
        if section != sec: s += f"<h4>{section}</h4>"; sec = section
        s += f'<a href="{pre}{o}"{" class=cur" if o == cur else ""}>{html.escape(t)}</a>'
    return s

def fix_links(body, src, depth):
    def rep(m):
        href = m.group(1)
        if re.match(r"^(https?:|#|mailto:)", href): return m.group(0)
        path, _, frag = href.partition("#")
        target = os.path.normpath(os.path.join(os.path.dirname(src), path))
        rel = os.path.relpath(target, root).replace("\\", "/")
        if rel in known: return 'href="' + "../" * depth + known[rel] + ("#" + frag if frag else "") + '"'
        return m.group(0)
    return re.sub(r'href="([^"]+)"', rep, body)

def render(src):
    return markdown.markdown(open(src, encoding="utf-8").read(), extensions=["fenced_code", "tables", "toc"])

def write(rel, title, body, depth):
    path = os.path.join(out, rel); os.makedirs(os.path.dirname(path), exist_ok=True)
    pre = "../" * depth
    open(path, "w", encoding="utf-8").write(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} - Coyote</title><link rel="stylesheet" href="{pre}style.css"></head><body><nav>{nav(rel, depth)}</nav><main>{body}</main></body></html>""")

os.makedirs(out, exist_ok=True)
open(os.path.join(out, "style.css"), "w").write(CSS)
for section, o, src, t in pages:
    depth = o.count("/")
    write(o, t, fix_links(render(src), src, depth), depth)

first = pages[0][1]
cards = "".join(f'<a href="{o}"><b>{html.escape(t)}</b></a>' for s, o, _, t in pages if s == "Learn")
refs = "".join(f'<a href="{o}"><b>{html.escape(t)}</b></a>' for s, o, _, t in pages if s == "Reference")
home = f"""<div class="hero"><h1>Coyote</h1><p>A small, readable programming language with its own compiler, VM, package manager, GUI framework (Vision UI) and visual designer (Studio). Version {version}.</p>
<p><a href="{first}">Start learning &rarr;</a></p></div>
<h2>Learn the language</h2><div class="cards">{cards}</div>
<h2>Reference</h2><div class="cards">{refs}</div>
<h2>A first program</h2><pre><code>use "Standard"

Shell.PrintLine("Hello, Coyote!")</code></pre>"""
write("index.html", "Coyote", home, 0)
open(os.path.join(out, ".nojekyll"), "w").write("")
print("site:", len(pages) + 1, "pages ->", out)
