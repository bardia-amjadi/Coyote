#!/usr/bin/env bash
# Builds and runs the portable tests of the setup core with whatever C++ compiler is installed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
cxx="${CXX:-c++}"
"$cxx" -std=c++17 -Wall -Wextra -Wshadow -Wconversion -O1 -o "$out/test_core" "$here/test_core.cpp" "$here/../setup_core.cpp"
"$out/test_core"
