#!/usr/bin/env python3
"""Build the Coyote website (GitHub Pages) from README.md, docs/ and docs/learn/.
Usage: python3 tools/make_site.py <out-dir>      (needs: pip install markdown)"""
import os, re, sys, html, shutil
import markdown

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "site")
version = open(os.path.join(root, "VERSION")).read().strip()

LEARN = [f for f in sorted(os.listdir(os.path.join(root, "docs", "learn"))) if f.endswith(".md")]
REF = ["index", "glossary", "language", "grammar", "libraries", "net", "vision", "projects", "cpm", "cpx", "cdt", "solutions", "templates", "compiler", "debugging", "llvm", "ml-spec", "architecture", "installer", "studio-next", "testing", "windows-verification", "HANDOFF"]

def title_of(path, fallback):
    for line in open(path, encoding="utf-8"):
        if line.startswith("# "):
            t = line[2:].strip().replace("`", "")
            t = re.sub(r"\s*[\u2014-]\s*what is implemented today", "", t)
            return re.sub(r"\s*\([^)]*\d+\.\d+[^)]*\)", "", t)
    return fallback

pages = []   # (section, out_rel, src, title)
for f in LEARN:
    pages.append(("Learn", "learn/" + f[:-3] + ".html", os.path.join(root, "docs", "learn", f), title_of(os.path.join(root, "docs", "learn", f), f)))
for n in REF:
    p = os.path.join(root, "docs", n + ".md")
    if os.path.exists(p): pages.append(("Reference", ("docs-map" if n == "index" else n) + ".html", p, title_of(p, n)))
for rel, oname, ttl in (("AGENTS.md", "agents.html", "AGENTS: guide for AI agents"), ("README.md", "readme.html", "README")):
    p = os.path.join(root, rel)
    if os.path.exists(p): pages.append(("For AI agents" if oname == "agents.html" else "Project", oname, p, ttl))
known = {os.path.relpath(s, root).replace("\\", "/"): o for _, o, s, _ in pages}

CSS = """:root{--bg:#fbfbfd;--fg:#1c2130;--mut:#667085;--ac:#5b4bdb;--ac2:#0ea5e9;--cd:#f2f3f8;--bd:#e2e5ee;--code:#12151f;--codefg:#e6e9f2;--hd:rgba(251,251,253,.85)}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0f1117;--fg:#e6e9f2;--mut:#9aa3b8;--ac:#8b7dff;--ac2:#38bdf8;--cd:#171a24;--bd:#262b3a;--code:#0a0c12;--hd:rgba(15,17,23,.85)}}
:root[data-theme=dark]{--bg:#0f1117;--fg:#e6e9f2;--mut:#9aa3b8;--ac:#8b7dff;--ac2:#38bdf8;--cd:#171a24;--bd:#262b3a;--code:#0a0c12;--hd:rgba(15,17,23,.85)}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font:16px/1.7 Inter,system-ui,-apple-system,Segoe UI,sans-serif;background:var(--bg);color:var(--fg)}
header{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:18px;padding:0 24px;height:56px;background:var(--hd);backdrop-filter:blur(10px);border-bottom:1px solid var(--bd)}
header .logo{font-weight:800;font-size:18px;color:var(--fg);text-decoration:none;display:flex;gap:8px;align-items:center}header .logo i{width:22px;height:22px;border-radius:7px;background:linear-gradient(135deg,var(--ac),var(--ac2));display:inline-block}
header .ver{font-size:12px;color:var(--mut);border:1px solid var(--bd);border-radius:20px;padding:1px 8px}header .sp{flex:1}header a.top{color:var(--mut);text-decoration:none;font-size:14px}header a.top:hover{color:var(--ac)}
header button{border:1px solid var(--bd);background:var(--cd);color:var(--fg);border-radius:8px;height:32px;padding:0 10px;cursor:pointer}
.wrap{display:flex;max-width:1240px;margin:0 auto}
nav{width:270px;flex:none;padding:22px 16px 40px 24px;position:sticky;top:56px;height:calc(100vh - 56px);overflow:auto;border-right:1px solid var(--bd)}
nav h4{margin:20px 0 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut)}nav a{display:block;padding:5px 10px;margin:1px 0;border-radius:8px;color:var(--fg);text-decoration:none;font-size:14px}
nav a:hover{background:var(--cd)}nav a.cur{background:linear-gradient(90deg,color-mix(in srgb,var(--ac) 18%,transparent),transparent);color:var(--ac);font-weight:600}
main{flex:1;min-width:0;max-width:820px;padding:34px 44px 80px}
main h1{font-size:2.2em;line-height:1.2;margin:.2em 0 .6em;letter-spacing:-.02em}main h2{margin-top:2em;padding-top:.4em;border-top:1px solid var(--bd);letter-spacing:-.01em}main h3{margin-top:1.6em}
a{color:var(--ac)}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.9em}:not(pre)>code{background:var(--cd);border:1px solid var(--bd);border-radius:6px;padding:1px 6px}
pre{background:var(--code);color:var(--codefg);padding:16px 18px;border-radius:12px;overflow:auto;line-height:1.55;box-shadow:0 1px 0 rgba(255,255,255,.04) inset,0 6px 20px rgba(0,0,0,.12)}pre code{font-size:13.5px}
.k{color:#c4a7ff}.s{color:#9be59b}.c{color:#7d869c;font-style:italic}.n{color:#ffb86b}.t{color:#6ec8ff}
table{border-collapse:collapse;width:100%;font-size:.95em}th{background:var(--cd);text-align:left}td,th{border:1px solid var(--bd);padding:7px 12px}blockquote{margin:1em 0;padding:.4em 1em;border-left:4px solid var(--ac);background:var(--cd);border-radius:0 10px 10px 0;color:var(--mut)}
.pager{display:flex;justify-content:space-between;gap:12px;margin-top:56px}.pager a{flex:1;border:1px solid var(--bd);border-radius:12px;padding:12px 16px;text-decoration:none;color:var(--fg);background:var(--cd)}.pager a:hover{border-color:var(--ac)}.pager small{display:block;color:var(--mut)}.pager .r{text-align:right}
.hero{padding:56px 0 30px}.hero h1{font-size:3.4em;margin:0 0 .2em;background:linear-gradient(120deg,var(--ac),var(--ac2));-webkit-background-clip:text;background-clip:text;color:transparent}.hero p.lead{font-size:1.25em;color:var(--mut);max-width:640px}
.btns{display:flex;gap:12px;margin:22px 0}.btn{display:inline-block;padding:10px 20px;border-radius:10px;text-decoration:none;font-weight:600;border:1px solid var(--bd);color:var(--fg);background:var(--cd)}.btn.p{background:linear-gradient(120deg,var(--ac),var(--ac2));color:#fff;border:0}
.feat{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin:18px 0}.feat div{border:1px solid var(--bd);border-radius:14px;padding:16px;background:var(--cd)}.feat b{display:block;margin-bottom:4px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.cards a{border:1px solid var(--bd);border-radius:12px;padding:14px;background:var(--cd);text-decoration:none;color:var(--fg)}.cards a:hover{border-color:var(--ac);transform:translateY(-1px)}.cards small{display:block;color:var(--mut)}
@media(max-width:860px){nav{display:none;position:fixed;inset:56px 0 0 0;width:auto;height:auto;z-index:4;background:var(--bg)}body.open nav{display:block}main{padding:22px 18px}.menu{display:inline-block!important}}
.menu{display:none}"""

JS = """(function(){var K=/\\b(use|class|method|constructor|public|hidden|shared|readonly|field|property|get|set|return|if|else|while|for|in|of|foreach|var|try|catch|finally|throw|new|true|false|null|override|base|here|enum|switch|case|default|break|continue|interface|and|or|not|string|int|long|byte|boolean|float|double|void|array|map|obj|dyn)\\b/g;
function esc(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
document.querySelectorAll('pre code').forEach(function(el){var t=el.textContent;if(el.className.indexOf('xml')>=0||/^\\s*</.test(t)){el.innerHTML=esc(t).replace(/(&lt;\\/?)([A-Za-z.]+)/g,'$1<span class=t>$2</span>').replace(/(\\w+)=(&quot;|")/g,'<span class=n>$1</span>=$2');return}
var out='',re=/(#[^\\n]*|\\/\\/[^\\n]*)|("(?:[^"\\\\\\n]|\\\\.)*")|(\\b\\d+(?:\\.\\d+)?\\b)/g,i=0,m;
function kw(s){return esc(s).replace(K,'<span class=k>$1</span>')}
while((m=re.exec(t))){out+=kw(t.slice(i,m.index));out+=m[1]?'<span class=c>'+esc(m[1])+'</span>':m[2]?'<span class=s>'+esc(m[2])+'</span>':'<span class=n>'+m[3]+'</span>';i=re.lastIndex}
out+=kw(t.slice(i));el.innerHTML=out});
var b=document.getElementById('theme');if(b){b.onclick=function(){var d=document.documentElement,c=d.getAttribute('data-theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');var n=c==='dark'?'light':'dark';d.setAttribute('data-theme',n);try{localStorage.setItem('theme',n)}catch(e){}}}
try{var s=localStorage.getItem('theme');if(s)document.documentElement.setAttribute('data-theme',s)}catch(e){}
var m=document.getElementById('menu');if(m)m.onclick=function(){document.body.classList.toggle('open')}})();"""

def nav(cur, depth):
    pre = "../" * depth
    s = ""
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

def write(rel, title, body, depth, extra=""):
    path = os.path.join(out, rel); os.makedirs(os.path.dirname(path), exist_ok=True)
    pre = "../" * depth
    open(path, "w", encoding="utf-8").write(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} - Coyote</title><meta name="description" content="Coyote: a small, readable programming language with its own compiler, VM, GUI framework and visual designer."><link rel="stylesheet" href="{pre}style.css"></head><body>
<header><button class="menu" id="menu" aria-label="Menu">&#9776;</button><a class="logo" href="{pre}index.html"><i></i>Coyote</a><span class="ver">{version}</span><span class="sp"></span><a class="top" href="{pre}{first}">Learn</a><a class="top" href="{pre}language.html">Reference</a><button id="theme" aria-label="Theme">&#9680;</button></header>
<div class="wrap"><nav>{nav(rel, depth)}</nav><main>{body}{extra}</main></div><script src="{pre}site.js"></script></body></html>""")

def pager(i, depth):
    pre = "../" * depth
    prev = pages[i - 1] if i > 0 else None
    nxt = pages[i + 1] if i + 1 < len(pages) else None
    h = '<div class="pager">'
    h += f'<a href="{pre}{prev[1]}"><small>Previous</small>{html.escape(prev[3])}</a>' if prev else "<span></span>"
    h += f'<a class="r" href="{pre}{nxt[1]}"><small>Next</small>{html.escape(nxt[3])}</a>' if nxt else "<span></span>"
    return h + "</div>"

os.makedirs(out, exist_ok=True)
open(os.path.join(out, "style.css"), "w").write(CSS)
open(os.path.join(out, "site.js"), "w").write(JS)
first = pages[0][1]
for i, (section, o, src, t) in enumerate(pages):
    depth = o.count("/")
    write(o, t, fix_links(render(src), src, depth), depth, pager(i, depth))

cards = "".join(f'<a href="{o}"><b>{html.escape(t)}</b></a>' for s, o, _, t in pages if s == "Learn")
refs = "".join(f'<a href="{o}"><b>{html.escape(t)}</b></a>' for s, o, _, t in pages if s == "Reference")
home = f"""<div class="hero"><h1>Coyote</h1><p class="lead">A small, readable programming language with its own compiler, virtual machine, package manager, GUI framework (Vision UI) and a visual designer. Version {version}.</p>
<div class="btns"><a class="btn p" href="{first}">Start learning</a><a class="btn" href="language.html">Language reference</a></div></div>
<div class="feat"><div><b>Readable</b>Classes, generics, exceptions, closures and a standard library in plain, consistent syntax.</div>
<div><b>Native GUI apps</b>Vision UI: describe windows in XML, with Grid, Dock and Wrap layouts, tables, trees, tabs and dialogs.</div>
<div><b>Designer is a wizard</b>The Studio designer only edits the XML file; everything it does you can also write by hand.</div>
<div><b>Batteries included</b>JSON, XML, collections, files, text, time and processes in the Standard libraries.</div></div>
<h2>A first program</h2><pre><code>use "Standard"

Shell.PrintLine("Hello, Coyote!")</code></pre>
<h2>A window in XML</h2><pre><code class="xml">&lt;Window ns="MyApp.Windows" name="MainWindow"&gt;
    &lt;Meta&gt;&lt;Basic title="Hello" width="480" height="320" /&gt;&lt;/Meta&gt;
    &lt;Grid columns="90,*" rows="auto,auto,*" gap="8"&gt;
        &lt;Label text="Name" row="0" col="0" /&gt;&lt;TextBox id="name" row="0" col="1" /&gt;
        &lt;Table row="2" col="0" colSpan="2"&gt;&lt;Column title="Name" width="200" /&gt;&lt;/Table&gt;
    &lt;/Grid&gt;
&lt;/Window&gt;</code></pre>
<h2>Learn the language</h2><div class="cards">{cards}</div>
<h2>Reference</h2><div class="cards">{refs}</div>"""
write("index.html", "Coyote", home, 0)
open(os.path.join(out, ".nojekyll"), "w").write("")
print("site:", len(pages) + 1, "pages ->", out)
