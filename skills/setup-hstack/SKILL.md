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
3. Install all hstack skills for that agent:

   ```bash
   npx skills add hholk/hstack --skill '*' -a <agent> --yes
   ```

   Add `-g` for global installation. Replace `<agent>` with a supported name,
   such as `codex` or `claude-code`.
   Because hstack is private, confirm the machine has GitHub access through
   Git credentials, GitHub CLI, or SSH before running the command.
4. If the target project has its own `AGENTS.md`, report that skills are
   installed under `.agents/skills` and do not rewrite project instructions
   unless the user asks.
5. Verify with `npx skills list -a <agent>` and report the target and scope.

Keep AW, `poteto-mode` and `animatic` in the same Hstack installation. AW loads
Poteto on every activation and uses Animatic's `MEDIA.md` and
`scripts/build-media.mjs`. Archive standalone AW copies as development checkouts,
then point their catalog entries and host links to Hstack. Preserve profiles,
manual-only invocation flags and unrelated enabled skills.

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

## Already-bundled upstreams

hstack vendors upstream skill repositories (pinned in `UPSTREAMS.lock.json`:
`pstack`, `mattpocock/skills`, `Leonxlnx/taste-skill`, `hholk/automatic-workflow`).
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
