#!/bin/sh
# Build everything and force-push it to the gh-pages branch (GitHub Pages).
# The audience page (/, /phone.html) is the one-file phone build; the offline slides file is served too
# (download page: /download.html). Needs public/characters/ on this machine.
set -e
cd "$(dirname "$0")/.."
npm run build:demo
npm run build:phone-file
npm run build:slides-file
out=$(mktemp -d)
cp -R dist-demo/. "$out"
cp dist-slides/phone.html "$out/index.html"
cp dist-slides/phone.html "$out/phone.html"
cp dist-slides/shyoir-slides.html "$out/shyoir-slides.html"
touch "$out/.nojekyll"
cd "$out"
git init -q -b gh-pages
git add -A
git commit -q -m "Deploy $(git -C "$OLDPWD" rev-parse --short HEAD)"
git push -q -f git@github.com:iamdoned/shyoir.git gh-pages
echo "deployed from $out"
