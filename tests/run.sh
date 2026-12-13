#!/usr/bin/env bash
# Coyote test suite.      tests/run.sh <build-dir> [options] [name-filter]
#   cases/<name>.coy + cases/<name>.out   run on the PVM; stdout must equal the .out file (exit code 0)
#   cases/<name>.in   (optional)          fed to stdin;  cases/<name>.rc (optional) the expected exit code (default 0)
#   projects/<name>/main.coy (+ other files) + expected.out   multi-file programs run on the PVM
#   solutions/<name>/ (a .cysln + its projects) + expected.out (cpx start) or expected.err (cpx check must fail)
#   errors/<name>.coy + errors/<name>.err  must FAIL to compile; every non-empty line of the .err file must appear in the diagnostics
# Options:
#   --gc-stress   also run every case with the garbage collector forced before each allocation
#   --native      also compare PVM and native backend with tools/diff-native.sh (needs clang; programs outside the native subset are skipped)
#   --bless       (re)write the .out files from the current output (review the diff before committing!)
# Exit code: number of failed tests (0 = all passed).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
bin="${1:?usage: tests/run.sh <build-dir> [--gc-stress] [--native] [--bless] [filter]}"; shift
gc=0; native=0; bless=0; filter=""
for a in "$@"; do
  case "$a" in --gc-stress) gc=1;; --native) native=1;; --bless) bless=1;; *) filter="$a";; esac
done
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
pass=0; fail=0
ok()  { pass=$((pass+1)); echo "  ok    $1"; }
# Line endings do not matter (Windows checkouts and consoles may use CRLF).
same() { cmp -s <(tr -d '\r' <"$1") <(tr -d '\r' <"$2"); }
bad() { fail=$((fail+1)); echo "  FAIL  $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/        /' | head -12; }

echo "== cases (PVM)"
for src in "$here"/cases/*.coy; do
  n="$(basename "$src" .coy)"; [[ -n "$filter" && "$n" != *"$filter"* ]] && continue
  in=/dev/null; [ -f "$here/cases/$n.in" ] && in="$here/cases/$n.in"
  if [ $bless = 1 ]; then "$bin/coyote" run "$src" <"$in" >"$here/cases/$n.out" 2>/dev/null; echo "  blessed $n"; continue; fi
  if [ ! -f "$here/cases/$n.out" ]; then bad "$n" "missing $n.out (run with --bless)"; continue; fi
  "$bin/coyote" run "$src" <"$in" >"$tmp/$n.out" 2>"$tmp/$n.err"; rc=$?
  want=0; [ -f "$here/cases/$n.rc" ] && want="$(tr -d '[:space:]' <"$here/cases/$n.rc")"
  if [ "$rc" != "$want" ]; then bad "$n" "exit code $rc, expected $want: $(head -3 "$tmp/$n.err")"
  elif ! same "$tmp/$n.out" "$here/cases/$n.out"; then bad "$n" "$(diff "$here/cases/$n.out" "$tmp/$n.out")"
  else ok "$n"; fi
  if [ $gc = 1 ]; then
    if "$bin/coyote" build "$src" -o "$tmp/$n.ml" 2>/dev/null; then
      "$bin/pvm" --gc-stress --allow-all "$tmp/$n.ml" <"$in" >"$tmp/$n.gc" 2>/dev/null
      if same "$tmp/$n.gc" "$here/cases/$n.out"; then ok "$n (gc-stress)"; else bad "$n (gc-stress)" "$(diff "$here/cases/$n.out" "$tmp/$n.gc")"; fi
    else bad "$n (gc-stress)" "compile failed"; fi
  fi
done

echo "== projects (several files)"
for d in "$here"/projects/*/; do
  n="$(basename "$d")"; [[ -n "$filter" && "$n" != *"$filter"* ]] && continue
  if [ $bless = 1 ]; then "$bin/coyote" run "$d/main.coy" >"$d/expected.out" 2>/dev/null; echo "  blessed $n"; continue; fi
  "$bin/coyote" run "$d/main.coy" >"$tmp/$n.out" 2>"$tmp/$n.err" </dev/null
  if same "$tmp/$n.out" "$d/expected.out"; then ok "project $n"; else bad "project $n" "$(diff "$d/expected.out" "$tmp/$n.out"; head -3 "$tmp/$n.err")"; fi
done

echo "== solutions (several projects)"
# solutions/<name>/ holds a .cysln and its projects. expected.out: `cpx start` must print it; expected.err: `cpx check` must fail with those lines.
for d in "$here"/solutions/*/; do
  n="$(basename "$d")"; [[ -n "$filter" && "$n" != *"$filter"* ]] && continue
  rm -rf "$tmp/sln-$n"; cp -r "$d" "$tmp/sln-$n"
  if [ -f "$d/expected.out" ]; then
    "$bin/cpx" -q -C "$tmp/sln-$n" start </dev/null 2>"$tmp/$n.err" | grep -v '^packed ' >"$tmp/$n.out"
    if same "$tmp/$n.out" "$d/expected.out"; then ok "solution $n"; else bad "solution $n" "$(diff "$d/expected.out" "$tmp/$n.out"; head -3 "$tmp/$n.err")"; fi
  else
    if "$bin/cpx" -q -C "$tmp/sln-$n" check >"$tmp/$n.diag" 2>&1; then bad "solution $n" "was accepted"; continue; fi
    missing=""
    while IFS= read -r line; do
      [ -z "$line" ] && continue
      grep -qF -- "$line" "$tmp/$n.diag" || missing="$missing"$'\n'"missing diagnostic: $line"
    done <"$d/expected.err"
    if [ -n "$missing" ]; then bad "solution $n" "$missing$(cat "$tmp/$n.diag")"; else ok "solution $n"; fi
  fi
done

echo "== project templates (cpm template)"
if [ -z "$filter" ] || [[ "template" == *"$filter"* ]]; then
  t="$tmp/tpl"; mkdir -p "$t/p" "$t/q"; export COYOTE_TEMPLATES="$t/store"
  "$bin/cpm" -C "$t/p" init MyApp --vision >/dev/null; echo "notes" >"$t/p/readme.txt"; printf '\000\001\377' >"$t/p/logo.bin"
  chk() { if eval "$2"; then ok "template: $1"; else bad "template: $1" "$(eval "$2" 2>&1 | head -3)"; fi; }
  chk "export to a file" '"$bin/cpm" -C "$t/p" template export -o "$t/my.cytpl" --name "My App" --description demo >/dev/null && [ -s "$t/my.cytpl" ]'
  chk "import" '"$bin/cpm" template import "$t/my.cytpl" >/dev/null && "$bin/cpm" template list | grep -q "^My App"'
  chk "import refuses a duplicate" '! "$bin/cpm" template import "$t/my.cytpl" 2>/dev/null && "$bin/cpm" template import "$t/my.cytpl" --force >/dev/null'
  chk "new project from a template" '"$bin/cpm" -C "$t/q" init Shiny --template "My App" >/dev/null && [ -f "$t/q/Shiny.cyproj" ] && grep -q Shiny "$t/q/windows/MainWindow.xml" && ! grep -rq MyApp "$t/q" && cmp -s "$t/p/logo.bin" "$t/q/logo.bin"'
  chk "template never overwrites" '! "$bin/cpm" -C "$t/q" init Shiny --template "My App" 2>/dev/null'
  chk "built-in template name" '"$bin/cpm" -C "$t/r" init Lib --template library >/dev/null && grep -q library "$t/r/packages.json"'
  chk "unsafe template is refused" 'echo "{\"schemaVersion\":1,\"name\":\"x\",\"files\":[{\"path\":\"../e\",\"text\":\"\"}]}" >"$t/bad.cytpl" && ! "$bin/cpm" template import "$t/bad.cytpl" 2>/dev/null'
  chk "remove" '"$bin/cpm" template remove "My App" >/dev/null && ! "$bin/cpm" template list | grep -q "^My App"'
  chk "sln add/startup/remove" 'cp -r "$here/solutions/chain" "$t/s" && "$bin/cpm" -C "$t/s" sln startup App >/dev/null && "$bin/cpm" -C "$t/s" sln remove App >/dev/null && ! grep -q "\"App\"" "$t/s/Chain.cysln" && "$bin/cpm" -C "$t/s" sln add App >/dev/null && grep -q "\"App\"" "$t/s/Chain.cysln"'
  unset COYOTE_TEMPLATES
fi

echo "== built-in project templates (every one is created, then run or packed)"
if [ -z "$filter" ] || [[ "builtin" == *"$filter"* ]]; then
  if command -v python3 >/dev/null; then
    if python3 "$here/../tools/embed_native_hosts.py" --check >/dev/null 2>&1; then ok "native hosts: generated file is up to date"; else bad "native hosts: generated file" "run python3 tools/embed_native_hosts.py"; fi
    if python3 "$here/../tools/make_builtin_templates.py" --check >/dev/null 2>&1; then ok "builtin templates: generated file is up to date"; else bad "builtin templates: generated file" "run python3 tools/make_builtin_templates.py"; fi
  fi
  abin="$(cd "$bin" && pwd)"
  while IFS=$'\t' read -r id title source desc ptype; do
    [ "$source" = "built-in" ] || continue
    d="$tmp/bt/${id//\//-}"; mkdir -p "$d"
    if ! "$bin/cpm" -C "$d" init Sample --template "$id" >/dev/null 2>"$d.err"; then bad "builtin $id" "$(cat "$d.err")"; continue; fi
    if [ "$ptype" = "library" ]; then
      if (cd "$d" && "$abin/coyote" lib pack . -o "$d/out.lib" >/dev/null 2>"$d.err"); then ok "builtin $id"; else bad "builtin $id" "$(head -3 "$d.err")"; fi
    else
      if "$bin/cpx" -q -C "$d" start </dev/null >"$d.out" 2>"$d.err"; then ok "builtin $id"; else bad "builtin $id" "$(head -3 "$d.err")"; fi
    fi
  done < <("$bin/cpm" template list)
fi

echo "== XML project files (.cyproj / .cysln)"
if [ -z "$filter" ] || [[ "xml" == *"$filter"* ]]; then
  x="$tmp/xml"; mkdir -p "$x/old" "$x/new" "$x/bad"
  chk() { if eval "$2"; then ok "xml: $1"; else bad "xml: $1" "$(eval "$2" 2>&1 | head -3)"; fi; }
  printf '{"schemaVersion":1,"name":"Old","version":"1.0.0","type":"app","entry":"src/main.coy","description":"a & b","output":{"directory":"bin","name":"Old","keepUnused":true},"run":{"args":["x y"]},"requires":["Standard"],"dependencies":{"u":"1.2.3"},"workflows":{"hi":[["coyote","run","src/main.coy"],"@build"]}}' >"$x/old/Old.cyproj"
  mkdir -p "$x/old/src"; echo 'use "Standard"' >"$x/old/src/main.coy"
  chk "old JSON project still loads" '"$bin/cpx" -q -C "$x/old" check'
  chk "convert writes XML" '"$bin/cpm" -C "$x/old" convert >/dev/null && head -c 5 "$x/old/Old.cyproj" | grep -q "<?xml" && [ -f "$x/old/Old.cyproj.bak" ]'
  chk "converted project loads (workflows, args, escapes kept)" '"$bin/cpx" -q -C "$x/old" list | grep -q hi && grep -q "a &amp; b" "$x/old/Old.cyproj" && grep -q "x y" "$x/old/Old.cyproj"'
  chk "convert is idempotent" '"$bin/cpm" -C "$x/old" convert | grep -q "already XML"'
  chk "init writes XML" '"$bin/cpm" -C "$x/new" init Fresh --cyproj >/dev/null && head -c 5 "$x/new/Fresh.cyproj" | grep -q "<?xml" && "$bin/cpx" -q -C "$x/new" check'
  printf '<Project schemaVersion="1" name="B"><Frob/></Project>' >"$x/bad/B.cyproj"
  chk "unknown XML element is an error" '! "$bin/cpx" -q -C "$x/bad" check 2>"$x/bad.err" && grep -q "unknown element <Frob>" "$x/bad.err"'
  # executable properties (icon, assembly name, version information)
  a="$x/app"; mkdir -p "$a/src"; echo 'use "Standard"' >"$a/src/main.coy"
  python3 - "$a/i.png" <<'PY'
import struct,sys,zlib
w=h=32
raw=b''.join(b'\0'+b'\xff\x80\x00\xff'*w for _ in range(h))
def ch(t,d): c=struct.pack('>I',len(d))+t+d; return c+struct.pack('>I',zlib.crc32(t+d))
open(sys.argv[1],'wb').write(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,6,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b''))
PY
  printf '<?xml version="1.0" encoding="utf-8"?>\n<Project schemaVersion="1" name="Demo" version="1.2.3" type="app" entry="src/main.coy">\n  <Application assemblyName="MyDemo" title="My Demo" company="Acme" product="Demo Suite" copyright="(c) Acme" icon="i.png"/>\n</Project>\n' >"$a/Demo.cyproj"
  : >"$a/x.exe"
  chk "application section loads" '"$bin/cpx" -q -C "$a" check'
  chk "stamp dry run reads the project" '"$bin/cpm" -C "$a" stamp "$a/x.exe" --dry-run --dump-version "$a/v.bin" | grep -q "company='"'"'Acme'"'"'" && python3 -c "import sys;d=open(sys.argv[1],\"rb\").read().decode(\"utf-16le\",\"ignore\");sys.exit(0 if \"Demo Suite\" in d and \"x.exe\" in d else 1)" "$a/v.bin"'
  chk "stamp checks the icon" '"$bin/cpm" -C "$a" stamp "$a/x.exe" --dry-run | grep -q "^icon:"'
  chk "stamp rejects a bad version" '! "$bin/cpm" -C "$a" stamp "$a/x.exe" --app-version 1.x --dry-run 2>/dev/null'
  chk "application survives convert" '"$bin/cpm" -C "$a" convert >/dev/null; grep -q "Demo Suite" "$a/Demo.cyproj"'
  printf '<Project schemaVersion="1" name="B2" entry="src/main.coy"><Application version="x.y"/></Project>' >"$x/bad/B.cyproj"
  chk "bad application version is an error" '! "$bin/cpx" -q -C "$x/bad" check 2>"$x/bad2.err"; grep -qi "version" "$x/bad2.err"'
fi

echo "== Vision design packs (vision/styles)"
if [ -z "$filter" ] || [[ "packs" == *"$filter"* ]]; then
  pk="$tmp/packs"; mkdir -p "$pk/styles" "$pk/models"
  cp "$here/../vision/styles/"*.xml "$pk/styles/"
  printf '{ "Targeting": { "Platform": "Windows" }, "Logging": { "Level": "Error" } }' >"$pk/appsettings.json"
  cat >"$pk/main.coy" <<'COY'
use "Standard"
use "VisionUI"
var builder = ApplicationBuilder.Create()
builder.Configuration.Setup("appsettings.json")
var app = builder.Build()
app.LoadProjectFiles()
int n = 0
in (var p of app.Styles.Packs) {
    string ns = p.Ns
    string name = ns.Substring(17, ns.Length() - 17)
    string xml = "<Window ns=\"T\" name=\"W\"><Meta><Basic title=\"" + name + "\" width=\"400\" height=\"300\" /><Import src=\"" + ns + "\" type=\"Style\" /></Meta>" +
        "<Label text=\"Hi\" style=\"" + name + ".Heading\" /><Button text=\"Go\" style=\"" + name + ".DangerButton\" /><Card style=\"" + name + ".Card\"><Link text=\"x\" style=\"" + name + ".Link\" /></Card></Window>"
    var a = ApplicationBuilder.Create().Build()
    a.Styles = app.Styles
    a.MapText(xml, name + ".xml", new Window())
    a.Prepare()
    n = n + 1
}
Shell.PrintLine("packs ok: " + n)
COY
  if absbin="$(cd "$bin" && pwd)"; (cd "$pk" && "$absbin/coyote" run main.coy >out.txt 2>err.txt) && grep -q "packs ok: 8" "$pk/out.txt"; then ok "all 8 design packs load and apply"; else bad "design packs" "$(cat "$pk/out.txt" "$pk/err.txt" | head -5)"; fi
  # the setup layout: Material + Bootstrap travel with Vision UI, every other pack is its own optional component
  st="$tmp/stage"; mkdir -p "$st/bin" "$st/libs" "$st/docs" "$st/samples" "$st/assets" "$st/studio" "$st/vision/libs" "$st/vision/styles" "$st/extras"
  : >"$st/bin/coyote.exe"; : >"$st/libs/standard.lib"; : >"$st/studio/CoyoteStudio.exe"; : >"$st/vision/libs/visionui.lib"; : >"$st/coyote.ico"; echo 0.0.0 >"$st/VERSION"
  cp "$here/../vision/styles/"*.xml "$st/vision/styles/"
  if python3 "$here/../tools/make_setup_layout.py" "$st" "$tmp/stage-out" >/dev/null && python3 -c "
import json,sys
ids=[c['id'] for c in json.load(open(sys.argv[1]))['components']]
sys.exit(0 if 'pack-nord' in ids and 'pack-material' not in ids and 'studioclassic' not in ids and 'vision' in ids else 1)" "$tmp/stage-out/components.json"; then ok "setup layout: design packs are components"; else bad "setup layout" "pack components wrong"; fi
  if python3 "$here/../tools/make_style_packs.py" --check >/dev/null; then ok "design packs up to date"; else bad "design packs out of date" "run python3 tools/make_style_packs.py"; fi
fi

echo "== network (tests/net: HttpListener server + HttpClient client in two programs)"
if [ -z "$filter" ] || [[ "net" == *"$filter"* ]]; then
  nt="$tmp/net"; mkdir -p "$nt"
  : >"$nt/port"; rm -f "$nt/port"
  timeout 120 "$bin/coyote" run "$here/net/server.coy" -- "$nt/port" >"$nt/server.out" 2>&1 &
  srv=$!
  timeout 120 "$bin/coyote" run "$here/net/client.coy" -- "$nt/port" "$nt" >"$nt/client.out" 2>&1
  wait $srv 2>/dev/null
  if diff -q "$nt/client.out" "$here/net/client.out" >/dev/null; then ok "http client (get, post, redirect, 404, download, resume, steps)"; else bad "http client" "$(diff "$nt/client.out" "$here/net/client.out" | head -5)"; fi
  if diff -q "$nt/server.out" "$here/net/server.out" >/dev/null; then ok "http listener (requests seen by the server)"; else bad "http listener" "$(diff "$nt/server.out" "$here/net/server.out" | head -5)"; fi
  if [ $native = 1 ]; then
    for n in server client; do "$bin/coyote" build "$here/net/$n.coy" -o "$nt/$n.ml" && "$bin/coyote-llvm" --native-only "$nt/$n.ml" -o "$nt/$n.bin" >"$nt/$n.llvm" 2>&1; done
    if [ -x "$nt/server.bin" ] && [ -x "$nt/client.bin" ]; then
      rm -f "$nt/port"; mkdir -p "$nt/nat"
      timeout 120 "$nt/server.bin" "$nt/port" >"$nt/server.nat" 2>&1 &
      srv=$!
      timeout 120 "$nt/client.bin" "$nt/port" "$nt/nat" >"$nt/client.nat" 2>&1
      wait $srv 2>/dev/null
      if diff -q "$nt/client.nat" "$here/net/client.out" >/dev/null && diff -q "$nt/server.nat" "$here/net/server.out" >/dev/null; then ok "http client + listener, native executables"; else bad "native http" "$(diff "$nt/client.nat" "$here/net/client.out" | head -5)"; fi
    else bad "native http build" "$(head -3 "$nt/server.llvm" "$nt/client.llvm" 2>/dev/null)"; fi
  fi
fi

echo "== download manager template (tests/net/dm_*.coy: the template's queue against a local web server)"
if [ -z "$filter" ] || [[ "download" == *"$filter"* ]] || [[ "net" == *"$filter"* ]]; then
  abin="$(cd "$bin" && pwd)"; dm="$tmp/dm"; rm -rf "$dm"; mkdir -p "$dm"
  if "$abin/cpm" -C "$dm/p" init Dl --template vui/downloadmanager >/dev/null 2>&1 && cp "$here/net/dm_main.coy" "$dm/p/src/dm_main.coy"; then
    timeout 120 "$abin/coyote" run "$here/net/dm_server.coy" -- "$dm/port" >"$dm/server.out" 2>&1 &
    srv=$!
    (cd "$dm/p" && timeout 120 "$abin/coyote" run src/dm_main.coy -- "$dm/port" >"$dm/client.out" 2>&1)
    wait $srv 2>/dev/null
    if diff -q "$dm/client.out" "$here/net/dm.out" >/dev/null; then ok "download manager: queue, resume, 404, names, saved list"; else bad "download manager" "$(diff "$dm/client.out" "$here/net/dm.out" | head -5)"; fi
  else bad "download manager" "cannot create the project from the template"; fi
fi

echo "== sample apps (tests/apps: Todo, Contacts, Settings, Chat, Stopwatch driven headless)"
for d in "$here"/apps/*/; do
  n="$(basename "$d")"
  if [ -n "$filter" ] && [[ "apps" != *"$filter"* ]] && [[ "$n" != *"$filter"* ]]; then continue; fi
  abin="$(cd "$bin" && pwd)"; ap="$tmp/app-$n"; rm -rf "$ap"; mkdir -p "$ap"; cp -r "$d"/. "$ap"/
  if (cd "$ap" && timeout 60 "$abin/coyote" run src/drive.coy >"$ap/out.txt" 2>&1) && diff -q "$ap/out.txt" "$d/expected.out" >/dev/null; then ok "app $n"; else bad "app $n" "$(diff "$d/expected.out" "$ap/out.txt" | head -6)"; fi
  if [ $native = 1 ]; then
    if (cd "$ap" && "$abin/coyote" build src/drive.coy -o "$ap/n.ml" && "$abin/coyote-llvm" --native-only "$ap/n.ml" -o "$ap/n.bin" >"$ap/n.log" 2>&1 && timeout 60 "$ap/n.bin" >"$ap/n.out" 2>&1) && diff -q "$ap/n.out" "$d/expected.out" >/dev/null; then ok "app $n, native executable"; else bad "app $n, native executable" "$(head -3 "$ap/n.log" 2>/dev/null; diff "$d/expected.out" "$ap/n.out" 2>/dev/null | head -4)"; fi
  fi
done

echo "== website (tools/make_site.py)"
if [ -z "$filter" ] || [[ "site" == *"$filter"* ]]; then
  if python3 -c "import markdown" 2>/dev/null; then
    if python3 "$here/../tools/make_site.py" "$tmp/site" >/dev/null && [ -f "$tmp/site/index.html" ] && [ -f "$tmp/site/learn/01-hello.html" ]; then echo "  ok    site builds"; pass=$((pass+1)); else echo "  FAIL  site build"; fail=$((fail+1)); fi
  else echo "  skip  (python 'markdown' not installed)"; fi
fi
  if python3 "$here/../tools/check_docs.py" >/dev/null; then echo "  ok    doc links resolve"; pass=$((pass+1)); else echo "  FAIL  doc links (run python3 tools/check_docs.py)"; fail=$((fail+1)); fi

echo "== learning lessons (docs/learn: every runnable snippet runs)"
if [ -z "$filter" ] || [[ "learn" == *"$filter"* ]]; then
  ln="$tmp/learn"; mkdir -p "$ln"
  python3 - "$here/../docs/learn" "$ln" <<'PY'
import re, sys, os, glob
n = 0
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.md'))):
    for i, m in enumerate(re.finditer(r'```coy\n(.*?)```', open(f, encoding='utf-8').read(), re.S)):
        open(os.path.join(sys.argv[2], f"{os.path.basename(f)[:-3]}-{i}.coy"), 'w').write(m.group(1)); n += 1
print(n)
PY
  for f in "$ln"/*.coy; do
    b="$(basename "$f" .coy)"
    if "$bin/coyote" run "$f" >"$ln/$b.out" 2>"$ln/$b.err" </dev/null; then ok "lesson $b"; else bad "lesson $b" "$(head -3 "$ln/$b.err")"; fi
  done
fi

echo "== errors (must not compile)"
for src in "$here"/errors/*.coy; do
  n="$(basename "$src" .coy)"; [[ -n "$filter" && "$n" != *"$filter"* ]] && continue
  if "$bin/coyote" check "$src" >"$tmp/$n.diag" 2>&1; then bad "$n" "compiled without errors"; continue; fi
  missing=""
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    grep -qF -- "$line" "$tmp/$n.diag" || missing="$missing"$'\n'"missing diagnostic: $line"
  done <"$here/errors/$n.err"
  if [ -n "$missing" ]; then bad "$n" "$missing"; else ok "$n"; fi
done

if [ $native = 1 ]; then
  echo "== native vs PVM"
  out="$("$here/../tools/diff-native.sh" "$bin" "$here"/cases/*.coy 2>&1)"; echo "$out" | sed 's/^/  /'
  n=$(echo "$out" | grep -c ": DIFFERENT"); fail=$((fail+n))
fi

echo "== $pass passed, $fail failed"
exit $fail
