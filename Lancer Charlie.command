#!/bin/bash
# Double-cliquez sur ce fichier pour lancer Charlie Wealth (Mac).
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo ""
  echo "Charlie Wealth a besoin de Node.js (version 20 ou plus récente)."
  echo "La page de téléchargement s'ouvre : installez la version LTS, puis relancez ce fichier."
  open "https://nodejs.org/fr/download"
  read -r -p "Appuyez sur Entrée pour fermer cette fenêtre."
  exit 1
fi

node lancer.mjs
