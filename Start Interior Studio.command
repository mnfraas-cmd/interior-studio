#!/bin/bash
# Dubbelklik in Finder om Interior Studio te starten (vereist Node.js 20+).
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is niet gevonden. Installeer het via https://nodejs.org en probeer opnieuw."
  read -n 1 -s -r -p "Druk op een toets om te sluiten"
  exit 1
fi
node serve.mjs
