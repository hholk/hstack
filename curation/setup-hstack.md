---
name: setup-hstack
description: "Install or update hstack skills for the agent and project you are using. Use when the user asks to set up hstack, configure its skills, or refresh an installation."
---

# Set up hstack

Install hstack for the requested agent and scope, then verify the installed
skills. Keep installation project-local unless the user explicitly requests a
global setup.

## Install

1. Resolve the target agent from the user's request or the active environment.
   If neither identifies it, ask which agent to configure.
2. Resolve scope. Use the current project by default. Use global scope only
   when the user asks for it.
3. Read `skills-manifest.json` from the release you are installing. Pass the
   names marked `tier: "core"` after `--skill` in
   `npx skills add hholk/hstack --skill <names> -a <agent> --yes`.
   Add names marked `tier: "experimental"` only when the user opts in.
   The release keeps their upstream sources under `skills/in-progress/`.
   Add `-g` for global installation. Use a supported agent name such as
   `codex` or `claude-code`. hstack is private and requires Git credentials,
   GitHub CLI, or SSH.
4. If the target project has its own `AGENTS.md`, report that skills are
   installed under `.agents/skills` and do not rewrite project instructions
   unless the user asks.
5. Verify with `npx skills list -a <agent>` and report the target and scope.

Keep AW, `poteto-mode` and `animatic` in the same Hstack installation. AW v9
loads `poteto-mode/poteto-core.md` for style and judgment. Explicit
`/poteto-mode` still loads the full skill. Keep Animatic's `MEDIA.md` and
`scripts/build-media.mjs` with its skill.

## Update

Run the update command from the project where skills were installed:

```bash
npx skills update -p -y
```

For global skills, run `npx skills update -g -y`. The upstream refresh workflow
opens a weekly PR in hstack; merging that PR makes the new versions available
to installations. The Skills CLI does not schedule client-side updates, so
explain how to schedule the appropriate update command if the user requests
automatic updates on this machine.

## Release links and catalog

For installations backed by `~/.local/share/hstack-releases`, run the doctor
from the release checkout. Replace `<release>` with an installed release name.

```bash
python3 scripts/sync-release-links.py --check --target-release <release> --exclude-in-progress
python3 scripts/sync-release-links.py --apply --target-release <release> --exclude-in-progress
```

The first command reports release counts, stale paths and broken links as JSON.
The second atomically switches `current`, normalizes managed host links and
catalog paths, and reports the resulting state. With `--exclude-in-progress`,
it removes managed experimental host links and disables their catalog entries.
Omit that flag for an installation that opted in.

Add `--preserve-unbundled` to both commands when optional skills still have a
working `SKILL.md` in an older release and are absent from the target. The report
lists those links and catalog entries under `preserved_unbundled`. Broken
unbundled paths still block the rollout.

The defaults cover the Codex and OpenCode global skill directories and
`~/install/catalog/catalog.json`. Use `--host-dir` for other skill directories
and `--catalog` for a different catalog.

## Already-bundled upstreams

hstack vendors upstream skill repositories (pinned in `UPSTREAMS.lock.json`:
`pstack`, `mattpocock/skills`, `Leonxlnx/taste-skill`, `hholk/automatic-workflow`,
and `benjitaylor/skills` (`stageshow`)).
Every skill of those upstreams ships inside hstack.

So a host that also installs one of them separately holds each of those skills
**twice** — two index rows per turn, and a name that resolves to whichever copy
wins. After installing or updating hstack:

1. List the host's own skills and look for names hstack also installs
   (`find <skills-dir> -name SKILL.md`, compare `name:` in the frontmatter).
2. Where the copies are identical (or one is clearly older), keep the hstack copy
   and remove or archive the loose one. Reversible: archive, do not delete.
3. Imported names that would collide with the host agent's own built-in skill are
   namespaced with an `h-` prefix at build time (`h-code-review` in Hermes), so
   the built-in keeps its bare name and both stay reachable.

## Source-specific setup

Do not run every imported setup skill automatically. First ask which optional
integrations or model preferences the user wants configured, then run only the
matching setup skill. These can change project or agent settings beyond the
skill installation itself.
