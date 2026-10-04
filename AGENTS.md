# hstack maintenance

- `skills/` is generated from the upstream repositories by
  `scripts/sync-upstreams.sh`. Make new upstream changes there, then review the
  generated diff. Put independent skills under `skills/local/`.
- `skills/tdd/SKILL.md` is curated; source versions are retained in
  `curation/sources/` for review during upstream updates.
- Preserve the upstream license notices in `LICENSES/` when changing imported
  content.
- Verify skill names are unique by frontmatter and relative links resolve
  after a sync.
