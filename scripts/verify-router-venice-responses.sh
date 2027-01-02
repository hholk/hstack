#!/usr/bin/env bash
set -euo pipefail

ROUTER_ROOT="${CODEX_ROUTER_INSTALL_DIR:-$HOME/.local/share/codex-router}"
STATE_DIR="${MODEL_ROUTER_STATE_DIR:-${CODEX_ROUTER_STATE_DIR:-${STATE_DIR:-$HOME/.codex/codex-router}}}"
HSTACK_ROOT="${HSTACK_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
export MODEL_ROUTER_STATE_DIR="$STATE_DIR"
MODEL="venice-responses/deepseek-v4-1-flash-1017"
SPEC="${TMPDIR:-/tmp}/aw-router-mini-parity-spec.$$"
LIVE="${TMPDIR:-/tmp}/aw-router-mini-parity-live.$$"
trap 'rm -f "$SPEC" "$LIVE"' EXIT

fail() {
  printf 'VERIFY FAIL: %s\n' "$*" >&2
  exit 1
}

[[ -x "$ROUTER_ROOT/bin/test-model" ]] || fail "router live-test CLI unavailable"
[[ -f "$STATE_DIR/generic-providers.json" ]] || fail "generic provider state missing"
[[ -f "$STATE_DIR/user-models.json" ]] || fail "curated model state missing"
[[ -f "$STATE_DIR/merged-models.json" ]] || fail "published model catalog missing"
[[ -f "$STATE_DIR/enabled-providers.json" ]] || fail "provider selection missing"

STATE_DIR="$STATE_DIR" node --input-type=module <<'JS' >"$SPEC"
import { readFileSync } from "node:fs";
import path from "node:path";

const state = process.env.STATE_DIR;
const model = "venice-responses/deepseek-v4-1-flash-1017";
const provider = JSON.parse(readFileSync(path.join(state, "generic-providers.json"), "utf8"))
  .providers?.find((entry) => entry.id === "venice-responses");
const curated = JSON.parse(readFileSync(path.join(state, "user-models.json"), "utf8"))
  .models?.find((entry) => entry.slug === model);
const published = JSON.parse(readFileSync(path.join(state, "merged-models.json"), "utf8"))
  .models?.find((entry) => entry.slug === model);
const selected = JSON.parse(readFileSync(path.join(state, "enabled-providers.json"), "utf8"))
  .providers;
const expectedEfforts = ["none", "low", "high", "max"];
const efforts = (entry) => new Set((entry || []).map((item) => item.effort));
const sameSet = (actual, expected) =>
  actual.size === expected.length && expected.every((value) => actual.has(value));

const checks = {
  provider:
    provider?.baseUrl === "https://api.venice.ai/api/v1" &&
    provider?.adapter === "openai-responses" &&
    provider?.enabled === true,
  credentialRef: typeof provider?.credentialRef === "string" &&
    /^cred_[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/.test(provider.credentialRef),
  selection: Array.isArray(selected) && !selected.includes("venice-responses"),
  preservedProviders: ["grok-oauth", "venice", "opencode-free"].every((id) => selected.includes(id)),
  curated:
    curated?.provider === "venice-responses" &&
    curated?.upstreamModel === "deepseek-v4-1-flash-1017" &&
    curated?.defaultEffort === "high" &&
    sameSet(efforts(curated.reasoningLevels), expectedEfforts) &&
    curated?.contextWindow === 1000000 &&
    curated?.autoCompact === 850000 &&
    curated?.supportsToolSearch === true,
  published:
    published?.default_reasoning_level === "high" &&
    sameSet(efforts(published.supported_reasoning_levels), expectedEfforts) &&
    published?.context_window === 1000000 &&
    published?.auto_compact_token_limit === 850000 &&
    published?.supports_search_tool === true,
};

for (const [name, ok] of Object.entries(checks)) {
  if (!ok) {
    console.error(`VERIFY FAIL: ${name}`);
    process.exit(1);
  }
}
process.stdout.write(JSON.stringify({
  provider: provider.id,
  protocol: provider.adapter,
  baseUrl: provider.baseUrl,
  credentialConfigured: checks.credentialRef,
  model,
  efforts: [...efforts(curated.reasoningLevels)],
  defaultEffort: curated.defaultEffort,
  contextWindow: curated.contextWindow,
  selectedProviders: selected,
}) + "\n");
JS

STATE_DIR="$STATE_DIR" python3 - <<'PY'
import json
import os
from pathlib import Path
import tomllib

config_root = Path(os.environ.get("CODEX_HOME", str(Path.home() / ".codex")))
model = "venice-responses/deepseek-v4-1-flash-1017"
settings = json.loads((Path(os.environ["STATE_DIR"]) / "multi-agent-settings.json").read_text())
assert model in settings.get("enabled", []), "Responses model not selected for subagents"
assert model not in settings.get("disabled", []), "Responses model explicitly disabled"
assert settings.get("efforts", {}).get(model) == "high", "subagent effort not pinned to high"

for name in ["aw-worker", "aw-reviewer", "router-model-venice-responses-deepseek-v4-1-flash-1017"]:
    agent = tomllib.loads((config_root / "agents" / f"{name}.toml").read_text())
    assert agent.get("model_provider") == "codex-router", f"{name}: provider mismatch"
    assert agent.get("model") == model, f"{name}: model mismatch"
    assert agent.get("model_reasoning_effort") == "high", f"{name}: effort mismatch"
    if name.startswith("aw-"):
        assert agent.get("agents", {}).get("enabled") is False, f"{name}: recursive delegation enabled"
    if name == "aw-reviewer":
        assert agent.get("sandbox_mode") == "read-only", "reviewer is not read-only"

config = tomllib.loads((config_root / "config.toml").read_text())
provider = config.get("model_providers", {}).get("codex-router", {})
assert provider.get("wire_api") == "responses", "Codex provider protocol mismatch"
assert provider.get("base_url", "").startswith("http://127.0.0.1:4202/"), "Codex provider is not local router"
PY

for artifact in \
  "$HSTACK_ROOT/curation/codex-router-venice-responses.md" \
  "$HSTACK_ROOT/scripts/setup-router-venice-responses.sh" \
  "$HSTACK_ROOT/scripts/verify-router-venice-responses.sh"; do
  [[ -f "$artifact" ]] || fail "hstack artifact missing: $artifact"
  git -C "$HSTACK_ROOT" ls-files --error-unmatch "${artifact#"$HSTACK_ROOT/"}" >/dev/null ||
    fail "hstack artifact is not tracked: $artifact"
done

"$ROUTER_ROOT/bin/test-model" "$MODEL" --live --yes --effort=high --json >"$LIVE"
jq -e '
  .model == "venice-responses/deepseek-v4-1-flash-1017" and
  .ok == true and
  ([.results[] | select(.ok == true) | .name] | index("basic response")) != null and
  ([.results[] | select(.ok == true) | .name] | index("streaming")) != null and
  ([.results[] | select(.ok == true) | .name] | index("tool calling")) != null and
  ([.results[] | select(.ok == true) | .name] | index("stateless tool result")) != null and
  ([.results[] | select(.ok == true) | .name] | index("compaction")) != null
' "$LIVE" >/dev/null || fail "live response/tool/compaction checks failed"

route="$(jq -c '{provider,protocol,baseUrl,credentialConfigured,model,efforts,defaultEffort,contextWindow,selectedProviders}' "$SPEC")"
live="$(jq -c '{model,ok,checks:[.results[]|{name,ok,status}]}' "$LIVE")"
printf 'PASS route=%s\n' "$route"
printf 'PASS live=%s\n' "$live"
printf 'PASS hstack=3 tracked artifacts\n'
