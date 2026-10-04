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

## Source-specific setup

Do not run every imported setup skill automatically. First ask which optional
integrations or model preferences the user wants configured, then run only the
matching setup skill. These can change project or agent settings beyond the
skill installation itself.
