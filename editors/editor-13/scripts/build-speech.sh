#!/bin/bash
# Build a CPU-only executable from the bundled upstream MIT sources.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
archive="vendor/whisper-cpu-1.6.2.tar.gz"
if [[ -x dist/speech && dist/speech -nt src/server/speech.cpp && dist/speech -nt scripts/build-speech.sh && dist/speech -nt "$archive" ]]; then exit 0; fi
mkdir -p dist
build=$(mktemp -d "$root/dist/speech-build.XXXXXX")
trap 'rm -rf "$build"' EXIT
export TMPDIR="$build"
export CLANG_MODULE_CACHE_PATH="$build/modules"
tar -xzf "$archive" -C "$build"
cd "$build"
flags=(-I. -O3 -DNDEBUG -fPIC -pthread)
libs=(-lm)
if [[ "$(uname -s)" == Darwin ]]; then
  flags+=(-D_XOPEN_SOURCE=600 -D_DARWIN_C_SOURCE -DGGML_USE_ACCELERATE -DACCELERATE_NEW_LAPACK -DACCELERATE_LAPACK_ILP64)
  libs+=(-framework Accelerate)
else
  flags+=(-D_GNU_SOURCE)
fi
echo "Building local caption engine"
"${CXX:-c++}" "${flags[@]}" -std=c++17 -c whisper.cpp -o whisper.o &
whisper=$!
"${CC:-cc}" "${flags[@]}" -std=c11 -c ggml.c -o ggml.o &
ggml=$!
"${CC:-cc}" "${flags[@]}" -std=c11 -c ggml-quants.c ggml-alloc.c ggml-backend.c
wait "$whisper"
wait "$ggml"
"${CXX:-c++}" "${flags[@]}" -std=c++17 "$root/src/server/speech.cpp" ./*.o "${libs[@]}" -o speech
mv speech ../speech
