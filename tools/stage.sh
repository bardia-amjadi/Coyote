#!/usr/bin/env bash
# Collects everything the Windows installer packs into one directory.
#   tools/stage.sh <toolchain-bin-dir> <studio-app-dir> <stage-dir> [vsix-file]
#   <studio-app-dir> is the NEW Studio (Tauri): a folder with CoyoteStudio.exe. The old Electron Studio is optional: set COYOTE_STUDIO_CLASSIC_DIR to its folder.
# Layout: bin/ (tools), libs/ (standard.lib), vision/libs/ (visionui.lib), studio/ (Coyote Studio), studio-classic/ (old Electron Studio, only when COYOTE_STUDIO_CLASSIC_DIR is set; CI no longer builds it), vision/styles/ (design packs), docs/, samples/, assets/brand/ (logo, unmodified), extras/, coyote.ico
set -euo pipefail
bin="$1"; studio="$2"; stage="$3"; vsix="${4:-}"
root="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$stage"
mkdir -p "$stage/bin" "$stage/libs" "$stage/studio" "$stage/docs" "$stage/samples" "$stage/assets/brand" "$stage/extras"
for t in coyote pvm cpm cpx cdt coyote-llvm; do
  f="$bin/$t.exe"; [ -f "$f" ] || f="$bin/$t"
  [ -f "$f" ] || { echo "stage: missing tool $t in $bin" >&2; exit 1; }
  cp "$f" "$stage/bin/"
done
[ -f "$bin/libs/standard.lib" ] || { echo "stage: $bin/libs/standard.lib is missing (build the stdlib target)" >&2; exit 1; }
cp "$bin"/libs/*.lib "$stage/libs/"
# Vision UI is an optional installer component: it lives in vision/libs/ and is copied into {app}\libs when chosen.
mkdir -p "$stage/vision/libs"
[ -f "$stage/libs/visionui.lib" ] && mv "$stage/libs/visionui.lib" "$stage/vision/libs/"
cp -r "$studio"/. "$stage/studio/"
[ -f "$stage/studio/CoyoteStudio.exe" ] || { echo "stage: CoyoteStudio.exe not found in $studio" >&2; exit 1; }
# design packs (Vision UI): optional installer components; Material and Bootstrap are also copied into every new Vision project
mkdir -p "$stage/vision/styles"
cp "$root"/vision/styles/*.xml "$stage/vision/styles/"
if [ -n "${COYOTE_STUDIO_CLASSIC_DIR:-}" ] && [ -d "$COYOTE_STUDIO_CLASSIC_DIR" ]; then
  mkdir -p "$stage/studio-classic"
  cp -r "$COYOTE_STUDIO_CLASSIC_DIR"/. "$stage/studio-classic/"
  [ -f "$stage/studio-classic/CoyoteStudio.exe" ] || { echo "stage: CoyoteStudio.exe not found in $COYOTE_STUDIO_CLASSIC_DIR" >&2; exit 1; }
fi
if [ -n "${COYOTE_CLANG_DIR:-}" ] && [ -d "$COYOTE_CLANG_DIR" ]; then
  mkdir -p "$stage/clang"
  cp -r "$COYOTE_CLANG_DIR"/. "$stage/clang/"
fi
cp "$root"/docs/*.md "$stage/docs/"
cp "$root"/samples/* "$stage/samples/"
cp "$root"/assets/brand/* "$stage/assets/brand/"
cp "$root/installer-app/src-tauri/icons/icon.ico" "$stage/coyote.ico"
cp "$root/VERSION" "$stage/VERSION"
[ -n "$vsix" ] && [ -f "$vsix" ] && cp "$vsix" "$stage/extras/coyote-vscode.vsix"
[ -f "$stage/extras/coyote-vscode.vsix" ] || echo "(no VS Code extension packaged: the 'vscode' component will be empty)" > "$stage/extras/README.txt"
echo "staged into $stage"
