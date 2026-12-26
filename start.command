#!/bin/bash
# Подвійний клік у Finder запускає гру.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Потрібен Node.js 20 або новіший. Встанови його з https://nodejs.org і запусти файл ще раз."
  read -r -p "Натисни Enter, щоб закрити."
  exit 1
fi
npm start
