# hstack maintenance

- `skills/` is generated from the upstream repositories by
  `scripts/sync-upstreams.sh`. Make new upstream changes there, then review the
  generated diff. Put independent skills under `skills/local/`.
- `agents-md/` bundles the global harness rules (`AGENTS.md`, reference docs,
  and `deploy.sh`) so `hstack` is the single source for both skills and global
  rules; optimize it continuously via `skills/local/efficient-agents-md/`.
- `skills/tdd/SKILL.md` is curated; source versions are retained in
  `curation/sources/` for review during upstream updates.
- `skills/engineering/ask-matt/SKILL.md` keeps the local `/retro` follow-up;
  the sync script applies it over the upstream router skill.
- StageShow is imported byte-identically. Its upstream 1.1.1 rehearsal-gate
  exit-code fix is covered by `node scripts/test-stageshow-gate.mjs`.
- Preserve the upstream license notices in `LICENSES/` when changing imported
  content.
- Verify skill names are unique by frontmatter and relative links resolve
  after a sync.
- A name must also not collide with a host agent's own built-in skill: a bare
  duplicate makes the host refuse to resolve it and costs an index row in every
  session. Namespace such imports through `RENAMES` in `scripts/build-skills.py`
  (`code-review` → `h-code-review`); the builder repoints quoted and slash
  references automatically.
- hstack bundles its upstreams, so a host that installs one of them separately
  holds every skill twice. `curation/setup-hstack.md` carries the host-side check.
