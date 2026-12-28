---
name: free-up
description: "Audit disk usage, stale project states, git worktrees, caches, and outdated local or configured AI models, then safely reclaim space in a second approved phase. Use when the user asks to free up disk space, clean up old project artifacts, prune worktrees, or identify obsolete AI models."
---

# Free Up

Reclaim disk space without breaking live services, dirty worktrees, or unbacked primary data. Always run **Phase 1 (read-only audit)** first and wait for the user's explicit selection before entering **Phase 2 (deletion)**.

## Phase 1: Read-only audit

1. **Record the baseline**: run `df -h` on the data volume (on macOS `/System/Volumes/Data`) for real used space, available space, capacity, and inodes. Treat `du -sh` as logical size only because APFS clones share blocks.
   - *Done when:* baseline `Used`, `Avail`, `%`, and `iused` are recorded.
2. **Scan known hotspots with bounded depth**: use `du -sh` on direct hotspot directories and `find <root> -maxdepth 4 ... -prune` for build outputs. If a directory walk stalls on hundreds of thousands of small files, cancel it and switch to `ls -lhS` plus file counts.
   - **Projects & hidden trash:** `~/Projects` (`target/`, `node_modules/`, `build/`, `dist/`, `.venv/`, `.runtime/`, `.cache/`, empty dirs, duplicate checkouts, hidden trash such as `.rifts/*/.trash`).
   - **Agent & tool state:** `~/.t3/{projects,scratch,worktrees,userdata}`, `~/.local/{share,state}` (including release dirs, batch dirs, and telemetry logs), `~/.codex/worktrees`, `~/install`.
   - **System & package caches:** `~/Library/{Application Support,Caches,Developer}`, `~/.npm`, `~/Library/pnpm`, `~/.cache/uv`, `~/.rustup` toolchains, `~/Downloads/*.dmg`, Apple Container / Docker / OrbStack images and snapshots.
   - **AI models:** `~/.cache/huggingface/hub` (inspect symlinks to distinguish per-repo `blobs/` from shared `hub/blobs/`), `~/.lmstudio`, `~/Projects/*/.local/models`, `~/Projects/omlx`, `~/Library/Application Support/{Skyfall,FluidAudio}`, `~/.local/share/{phonon,stitchcraft-*}`, `~/.darkbloom`.
   - *Done when:* every top consumer is mapped to a concrete path, logical size, and modified date.
3. **Check live owners and references** before classifying anything as removable:
   - **Processes, ports & open files:** `ps aux`, `launchctl list`, listening ports, and `lsof` on candidate logs, SQLite DBs, and vendor directories.
   - **Callers & configs:** grep `~/Projects`, `~/Library/LaunchAgents`, `~/.config`, and `~/.codex` for candidate service ports, socket paths, LaunchAgent labels, and model IDs (never print secrets or tokens).
   - **Git safety:** for every worktree or duplicate checkout, record `git status -s` and check `git merge-base --is-ancestor HEAD main` **and** `origin/main`. For unmerged Rust worktrees, measure `target/` separately.
   - **Remote-copy claims:** when the user expects caches or backups to live on a server, verify reachability, health payload (release SHA and `master`/`slave` role), and remote directory sizes over SSH. Keep local data that is absent or larger than the remote copy.
   - **AI models:** compare active LaunchAgents, running servers, and current configs (`serve.sh`, `config.toml`, `opencode.json`, `model-health.json`, `daemon-state.json`) against local weights to spot scratch leftovers, dual formats (MLX + GGUF), orphan `mmproj` files, empty HF stubs, and superseded versions. Also list older API model IDs seen in health logs.
   - *Done when:* every candidate has an owner/reference status and no secret values appear in output.
4. **Classify into four tiers** and return one concise report:
   - **Safe now:** orphaned `.trash`, rotated logs not open in `lsof`, rebuildable `target/`/`build/`, old toolchains, `.dmg` installers, package/browser/dev caches, unreadable container images, scratch downloads.
   - **Verify first:** clean merged worktrees (separate `target/` size for unmerged Rust worktrees), inactive old release folders (keep running SHAs), unused legacy DBs (closed in `lsof`, old mtime).
   - **Decouple, then remove:** services/models with active callers or running servers — migrate/remove caller entries, validate configs, stop/reload the service, then delete weights.
   - **Hold:** dirty worktrees, open DBs (defer `VACUUM` until closed), unverified remote caches/master data, primary project databases and archives, models explicitly kept by the user.

Close Phase 1 with:
- Prioritized tables (safe now, worktrees/checkouts/backups, large DBs/primary data, AI models split into active vs. outdated/redundant vs. API IDs).
- Recommended execution order (largest safe wins first).
- `CHANGES / NOT TOUCHED / CONCERNS` noting gaps and `UNKNOWN` items.

## Phase 2: Safe execution (after approval)

Run only the items the user approved, leaving anything with conflict or data-loss risk untouched:

1. **Extract insights before deleting telemetry or backup dirs** (e.g., summarize `aw/runs.jsonl` outcomes, token/cache ratios, and friction before removing `aw/backups`).
2. **Delete contents safely**: use `find <dir> -mindepth 1 -maxdepth 1 -exec rm -rf {} +` rather than shell globs like `.??*` that abort under zsh `nomatch`. For active log directories, skip files reported open by `lsof`.
3. **Retire coupled services cleanly**: remove caller references from router/agent configs, validate JSON/YAML syntax, stop the old server, reload the caller daemon, and confirm the port is free before deleting model weights or venvs.
4. **Prune git state cleanly**: remove clean merged worktrees with `git worktree remove`, then run `git worktree prune`. For unmerged or dirty worktrees, delete only approved rebuildable build folders (`target/`).
5. **Re-measure and verify**: run `df -h` to report **real** freed space (before, after, delta, inodes) and health-check every surviving service (`curl` / `launchctl list` / kept model paths).

Close Phase 2 with `CHANGES / NOT TOUCHED / CONCERNS`, listing exact before/after `df -h` numbers, every deliberately skipped item with its reason, and the next optional cleanup candidates.
