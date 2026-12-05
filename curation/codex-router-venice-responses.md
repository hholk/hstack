# Codex Router Venice Responses parity

Status as of 2026-10-26 on `mac-m2-henrik.local` (Mac14,3), the Mac mini.

## Baseline evidence

The sanitized MacBook Pro baseline came from the live `t3mac` connector, whose
environment identifies `MacBook Pro von Henrik`. Its catalog reports provider
instance `codex` with:

- `venice-responses/deepseek-v4-1-flash-1017`, label
  `deepseek-V4-1-Flash-1017 (curated)`, efforts `none,low,high,max`, default
  `high`
- `venice-responses/claude-opus-5-5`, efforts
  `low,medium,high,xhigh,max`, default `medium`

This is a sanitized runtime-catalog baseline, not a copy of the MacBook's
configuration files. SSH ports 22, 2222, 22222, and 2200 were closed, and the
connector does not expose a remote config-file read. No broader parity claim is
made.

Before this repair the mini listed enabled providers `grok-oauth`, `venice`, and
`opencode-free`. Its DeepSeek 1017 entry was `venice/deepseek-v4-1-flash-1017`
through the Chat Completions gateway. The router checkout was commit `eb5acc9`
and did not publish a qualified `venice-responses/` route. The provider and
model differed concretely from the MacBook catalog above.

## Mini repair

The repair adds one protected generic provider without replacing existing
providers or credentials:

- provider id: `venice-responses`
- base URL: `https://api.venice.ai/api/v1`
- adapter/protocol: `openai-responses`
- credential: the mini's existing local Venice key, referenced by an opaque
  `cred_` id in router state; no secret is copied into hstack
- model: `venice-responses/deepseek-v4-1-flash-1017`
- default effort: `high`
- efforts: `none`, `low`, `high`, `max`
- context / compaction: `1000000` / `850000`
- client tool discovery: enabled

The generic provider uses its own enabled flag; its ID is not added to the
built-in provider selection file. The existing `venice/deepseek-v4-1-flash-1017`
route and all unrelated provider selection remain present. `aw-worker` and `aw-reviewer` are installed from the
AW-generated sources with `model_provider = "codex-router"`, the qualified
Responses model, and effort `high`.

The Responses model is also explicitly selected for router-managed subagents
with effort `high`. Its generated agent is
`router_venice_responses_deepseek_v4_1_flash_1017`. Existing legacy agents keep
their own distinct names. AW child profiles deliberately have `[agents]
enabled = false` to prevent recursive delegation; the reviewer additionally
uses the read-only sandbox.

Venice's official `/models` catalog advertises function calling and reasoning
for `deepseek-v4-1-flash-1017`. A direct sanitized probe returned HTTP 200 with
model `deepseek-v4-1-flash-1017` and output `ROUTE_OK`. The installed router's
live test then exercised basic response, streaming, function calling,
stateless tool-result replay, and compaction through the routed model.

## Reproduction

Run from this reviewable checkout only after authorizing router-owned changes on
the Mac mini:

```bash
./scripts/setup-router-venice-responses.sh
./scripts/verify-router-venice-responses.sh
```

The setup script imports the mini's existing Venice credential into the router's
protected credential store over stdin. It does not print the key, edit
generated `skills/aw` files, change the MacBook, or modify unrelated provider
credentials.

Prerequisites: the stable Codex Router checkout with generic-provider,
subagent-effort, and curation APIs, `supportsToolSearch` metadata preservation,
Node.js, jq, and Python 3.11+ (`tomllib`). The mini has an existing local change
allowing that metadata in `src/user-models.mjs`; unmodified `eb5acc9` does not.
The script checks required exports and metadata preservation before changing configuration. It
honors `MODEL_ROUTER_STATE_DIR` / `CODEX_ROUTER_STATE_DIR` consistently for
router commands and module imports, and defaults to this hstack checkout for
the AW installation. It does not upgrade or replace the router checkout.

Verification parses the agent TOMLs, checks the selected Responses model and
its explicit effort, checks the generated router agent and read-only reviewer,
requires the three hstack files to be tracked by Git, and performs the five
live Responses tests. It does not prove that a local commit has been pushed;
remote publication must be checked separately.

The narrow live verification used for this repair is also installable as:

```bash
install -m 700 scripts/verify-router-venice-responses.sh \
  /tmp/aw-router-mini-parity-verify.sh
bash /tmp/aw-router-mini-parity-verify.sh
```

## Caveats

- The installed checkout is an older router revision with existing local fixes.
  This repair uses its native generic-provider and curation mechanisms rather
  than replacing the checkout. Replaying on an older or unmodified checkout
  without the required capabilities stops at preflight; it is not a router
  updater and does not reproduce those local source changes.
- `providers generic test venice-responses` requests Venice's large `/models`
  response and can exceed this revision's 64 KiB self-test limit. That probe is
  catalog reachability only; verification therefore asserts the route settings
  and executes real Responses generations with a tool call.
- This router revision's `subagents explain` can falsely report a generic
  provider as disabled because it checks only built-in provider selection.
  The generic provider's enabled flag, generated agent, and real delegation
  are the evidence for this route. Do not add a generic provider ID to the
  built-in selection list to silence that diagnostic.
- No MacBook files, credentials, caller secrets, or unrelated models were
  changed. The active T3 task was not restarted.
- The runtime-catalog baseline establishes the DeepSeek route and effort
  ladder only. It does not establish parity for every MacBook model, its
  default provider, or the full contents of `~/.codex`.
