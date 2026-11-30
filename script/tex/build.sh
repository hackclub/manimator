#!/bin/sh
# Builds vendor/javascript/tex_paths.js: MathJax's TeX input and SVG output with its DOM-free adaptor, as one ES
# module that runs in the Python worker and in node. Run it again only to change MathJax's version or its packages.
#
#   sh script/tex/build.sh
set -e
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
cp "$root/script/tex/tex_paths.src.js" "$work/"
cd "$work"
npm init -y >/dev/null
npm install --no-audit --no-fund mathjax-full@3.2.2 esbuild@0.28 >/dev/null
npx esbuild tex_paths.src.js --bundle --format=esm --minify --target=es2020 \
  --banner:js="// MathJax 3.2.2 (Apache-2.0, github.com/mathjax/MathJax-src) with script/tex/tex_paths.src.js. Built by script/tex/build.sh." \
  --outfile="$root/vendor/javascript/tex_paths.js"
rm -rf "$work"
