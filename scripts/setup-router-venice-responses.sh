#!/usr/bin/env bash
set -euo pipefail

ROUTER_ROOT="${CODEX_ROUTER_INSTALL_DIR:-$HOME/.local/share/codex-router}"
STATE_DIR="${MODEL_ROUTER_STATE_DIR:-${CODEX_ROUTER_STATE_DIR:-${STATE_DIR:-$HOME/.codex/codex-router}}}"
HSTACK_ROOT="${HSTACK_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
export MODEL_ROUTER_STATE_DIR="$STATE_DIR"
MODEL="venice-responses/deepseek-v4-1-flash-1017"
UPSTREAM_MODEL="deepseek-v4-1-flash-1017"
BASE_URL="https://api.venice.ai/api/v1"
KEY_FILE="$STATE_DIR/venice-api-key.secret"
ROUTER="$ROUTER_ROOT/bin/codex-router"

die() {
  printf 'setup-router-venice-responses: %s\n' "$*" >&2
  exit 1
}

[[ -x "$ROUTER" ]] || die "router CLI not executable: $ROUTER"
[[ -d "$STATE_DIR" ]] || die "router state directory missing: $STATE_DIR"
[[ -f "$KEY_FILE" && ! -L "$KEY_FILE" ]] || die "existing regular Venice key file missing"
command -v jq >/dev/null || die "jq is required"
python3 -c 'import tomllib' || die "Python 3.11+ with tomllib is required"

# Fail before changing state if this router revision lacks the required APIs.
ROUTER_ROOT="$ROUTER_ROOT" node --input-type=module <<'JS'
import { pathToFileURL } from "node:url";
import path from "node:path";
for (const [file, names] of [
  ["file-security.mjs", ["writePrivateJson"]],
  ["user-models.mjs", ["readUserModels", "writeUserModels", "userModelEntry"]],
  ["multi-agent-state.mjs", ["setMultiAgentModel", "setSubagentEffort"]],
]) {
  const module = await import(pathToFileURL(path.join(process.env.ROUTER_ROOT, "src", file)));
  for (const name of names) {
    if (typeof module[name] !== "function") throw new Error(`Unsupported router API: ${file}:${name}`);
  }
  if (file === "user-models.mjs" && module.userModelEntry({
    providerId: "venice-responses", upstreamId: "deepseek-v4-1-flash-1017",
    metadata: { supportsToolSearch: true },
  }).supportsToolSearch !== true) {
    throw new Error("Router must preserve supportsToolSearch metadata; update it before running setup");
  }
}
JS

provider_json="$("$ROUTER_ROOT/bin/providers" generic show venice-responses --json 2>/dev/null || true)"
if [[ -z "$provider_json" ]]; then
  "$ROUTER_ROOT/bin/providers" generic add venice-responses \
    --name 'Venice Responses' \
    --base-url "$BASE_URL" \
    --adapter openai-responses \
    --description 'Direct Venice Responses route for curated models' \
    --json >/dev/null
else
  "$ROUTER_ROOT/bin/providers" generic edit venice-responses \
    --name 'Venice Responses' \
    --base-url "$BASE_URL" \
    --adapter openai-responses \
    --description 'Direct Venice Responses route for curated models' \
    --json >/dev/null
fi

configured="$("$ROUTER_ROOT/bin/providers" generic credential venice-responses status --json |
  jq -r '.configured')"
if [[ "$configured" != "true" ]]; then
  "$ROUTER_ROOT/bin/providers" generic credential venice-responses set --stdin --json \
    <"$KEY_FILE" >/dev/null
fi

if ! jq -e --arg slug "$MODEL" '.models[]? | select(.slug == $slug)' \
  "$STATE_DIR/user-models.json" >/dev/null; then
  "$ROUTER_ROOT/bin/providers" generic add-model venice-responses "$UPSTREAM_MODEL" --json >/dev/null
fi

STATE_DIR="$STATE_DIR" ROUTER_ROOT="$ROUTER_ROOT" \
  node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const stateDir = process.env.STATE_DIR;
const routerRoot = process.env.ROUTER_ROOT;
const { writePrivateJson } = await import(
  pathToFileURL(path.join(routerRoot, "src/file-security.mjs")).href
);
const { readUserModels, writeUserModels } = await import(
  pathToFileURL(path.join(routerRoot, "src/user-models.mjs")).href
);
const slug = "venice-responses/deepseek-v4-1-flash-1017";
const models = readUserModels();
const index = models.findIndex((model) => model.slug === slug);
if (index < 0) throw new Error(`missing curated model ${slug}`);
models[index] = {
  ...models[index],
  displayName: "deepseek-V4-1-Flash-1017 (curated)",
  description:
    "User-curated venice-responses model; metadata verified against the MacBook Pro live catalog and Venice /models.",
  defaultEffort: "high",
  reasoningLevels: [
    { effort: "none", description: "No reasoning" },
    { effort: "low", description: "Quick reasoning" },
    { effort: "high", description: "Deep reasoning" },
    { effort: "max", description: "Maximum reasoning" },
  ],
  contextWindow: 1000000,
  autoCompact: 850000,
  inputModalities: ["text"],
  supportsToolSearch: true,
};
writeUserModels(models);

const selectionPath = path.join(stateDir, "enabled-providers.json");
const selection = JSON.parse(readFileSync(selectionPath, "utf8"));
// Generic providers use their own enabled flag. The built-in provider list
// rejects their IDs; remove only the entry written by the initial repair.
if (selection.providers?.includes("venice-responses")) {
  writePrivateJson(selectionPath, {
    ...selection,
    providers: selection.providers.filter((id) => id !== "venice-responses"),
  });
}
JS

"$ROUTER_ROOT/bin/control" picker set "$MODEL" show >/dev/null
"$ROUTER_ROOT/bin/control" subagents effort "$MODEL" high >/dev/null
if ! jq -e --arg model "$MODEL" '
  ((.enabled // []) | index($model)) != null and
  ((.disabled // []) | index($model)) == null
' "$STATE_DIR/multi-agent-settings.json" >/dev/null 2>&1; then
  "$ROUTER_ROOT/bin/control" subagents set "$MODEL" on >/dev/null
fi
"$ROUTER_ROOT/bin/control" apply >/dev/null

node "$HSTACK_ROOT/skills/aw/scripts/install-agents.mjs" --host codex --apply >/dev/null
"$HSTACK_ROOT/scripts/verify-router-venice-responses.sh"
