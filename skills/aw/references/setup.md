# Native setup (installation and repair only)

From the absolute AW directory, first check only the requested host with
`node scripts/install-agents.mjs --host <codex|opencode|github-copilot>`.
After authorization for those exact target files, add `--apply`. Applying without
an explicit host selection is refused. Without `--apply`, it checks installed profiles and reports drift. It validates
all destinations before writes and refuses unrelated files. Review and back up
changed copies before replacing them; it never silently overwrites user edits.

OpenCode uses same-name symlinks in `~/.config/opencode/agents/`. Remove only
owned, backed-up legacy links; renamed source files do not rename installed
links. Native Codex agents in `~/.codex/agents/` must be regular 0600 files.
Codex's sensitive role reader uses O_NOFOLLOW: a symlink may be discovered but
spawn fails with "agent type is currently not available".

The Copilot CLI discovers user custom agents in `~/.copilot/agents/`. Its
DeepSeek 1017 binding is currently UNSUPPORTED and the generated profile is
disabled. Do not install or execute it until an exact native Copilot binding
is confirmed. The installer refuses `--apply` for an unsupported host before
writing any selected host, including mixed-host requests. Check-only inspection
remains available. A Venice model slug alone does not configure a Copilot provider.

Install both fixed teacher roles from `prompts/profiles.json`. Check the
native Astra 6.3 model and Venice `openai-gpt-63-astra` in the host catalog.
Use [teacher fallback](teacher.md#spend-and-availability) only after a confirmed
availability failure. Model
curation and publication use the installed router's native catalog mechanism;
never edit generated `router-model-*.toml` files. This skill update does not
change the router catalog or restart its service.
Verify DeepSeek 1214 in the Codex Router catalog and OpenCode Venice allowlist.
Check that Terra medium remains installed for [worker fallback](routing.md#worker-fallback).
Preserve the main model and native Ultra configuration.

Restart/reload harnesses after installation; never terminate user sessions.
Run one native child probe per changed profile and verify execution metadata.
Missing capability is BLOCKED_ENVIRONMENT, not an excuse for a fallback.

Sources checked: OpenAI Codex subagents and skills documentation, OpenCode
agents/permissions documentation, installed CLI help, and Codex source
`core/src/agent/role.rs` + `exec-server/src/regular_file.rs` (O_NOFOLLOW).
`opencode --pure` disables external plugins, not global instructions/MCPs;
an isolated smoke does not validate normal usage telemetry.
