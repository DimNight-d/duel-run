#!/bin/bash
# Викладає public/ на GitHub Pages (гілка gh-pages). Тека js отримує нову назву на кожну версію,
# щоб телефон не змішав старі файли з кешу з новими.
set -euo pipefail
cd "$(dirname "$0")"
ver=$(git rev-parse --short HEAD)
[ -z "$(git status --porcelain)" ] || { echo "Спершу закоміть зміни."; exit 1; }
git fetch -q origin gh-pages
out=$(mktemp -d)
git worktree add -q --detach "$out" origin/gh-pages
trap 'git worktree remove --force "$out"' EXIT
# Тека kardan на сайті належить іншій грі, її викладає publish.sh з репозиторію kardan-game.
git -C "$out" rm -rqf -- . ':!kardan'
cp -R public/. "$out/"
mv "$out/js" "$out/js-$ver"
sed -e "s#js/game.js#js-$ver/game.js#" -e "s#href=\"style.css\"#href=\"style.css?$ver\"#" public/index.html > "$out/index.html"
git -C "$out" add -A
git -C "$out" commit -qm "Версія $ver"
git -C "$out" push -q origin HEAD:gh-pages
echo "Викладено версію $ver. За хвилину буде на сайті."
