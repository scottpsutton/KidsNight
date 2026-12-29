#!/bin/sh
# Rebuilds the Tailwind styles inside index.html (between the tailwind:start and tailwind:end marks).
# Run it after adding or changing any Tailwind class: sh tools/build-css.sh
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Leave the old built styles out of what gets scanned
sed '/tailwind:start/d' index.html > "$tmp/page.html"
echo '@tailwind base;@tailwind components;@tailwind utilities;' > "$tmp/in.css"
npx --yes tailwindcss@3.4.17 --content "$tmp/page.html" -i "$tmp/in.css" -o "$tmp/out.css" --minify
python3 - "$tmp/out.css" <<'PY'
import re, sys
css = open(sys.argv[1]).read().strip()
page = open('index.html').read()
new, n = re.subn(r'(<style id="tailwind:start">)[^\n]*(</style><!-- tailwind:end -->)', lambda m: m[1] + css + m[2], page)
assert n == 1, 'marks not found in index.html'
open('index.html', 'w').write(new)
print(f'{len(css)} characters of styles built in')
PY
