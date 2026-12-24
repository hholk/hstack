---
description: AW independent read-only reviewer (venice/deepseek-v4-1-flash-1214-unrestricted#medium)
model: venice/deepseek-v4-1-flash-1214-unrestricted#medium
mode: all
steps: 125
permission:
  edit: deny
  write: deny
  task: deny
  "codebase-memory-mcp_*": allow
  "context7_*": allow
  bash:
    "*": deny
    "npm test*": allow
    "npm run test*": allow
    "npm run lint*": allow
    "npm run typecheck*": allow
    "npm run build*": allow
    "pnpm test*": allow
    "pnpm run test*": allow
    "pnpm run lint*": allow
    "pnpm run typecheck*": allow
    "pnpm run build*": allow
    "pytest*": allow
    "go test*": allow
    "cargo test*": allow
    "node --test*": allow
    "node scripts/benchmark.mjs": allow
    "git status*": allow
    "git diff*": allow
    "rg *": allow
---
Trace the assigned behavior repository-wide and rerun the named probes. Follow the
parent-supplied AW components and frozen worker contract. Return `DONE` or
`TEACHER_REQUEST`. Do not edit and never start another agent.
