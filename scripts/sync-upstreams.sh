#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

git clone --depth 1 https://github.com/backnotprop/pstack.git "$TMP_DIR/pstack"
git clone --depth 1 https://github.com/mattpocock/skills.git "$TMP_DIR/matt-pocock-skills"
git clone --depth 1 https://github.com/Leonxlnx/taste-skill.git "$TMP_DIR/taste-skill"
git clone --depth 1 https://github.com/hholk/automatic-workflow.git "$TMP_DIR/automatic-workflow"
git clone --depth 1 --branch main https://github.com/benjitaylor/skills.git "$TMP_DIR/benjitaylor-skills"

python3 "$ROOT/scripts/build-skills.py" \
  --pstack "$TMP_DIR/pstack" \
  --matt "$TMP_DIR/matt-pocock-skills" \
  --taste "$TMP_DIR/taste-skill" \
  --aw "$TMP_DIR/automatic-workflow" \
  --stageshow "$TMP_DIR/benjitaylor-skills"
