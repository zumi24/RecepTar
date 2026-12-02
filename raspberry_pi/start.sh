#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -d "venv" ]; then
  echo "Python virtuális környezet (venv) létrehozása..."
  python3 -m venv venv
fi

source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

export PORT="${PORT:-5050}"
echo "ReceptTár indítása a helyi hálózaton: http://0.0.0.0:${PORT}"
python app.py
