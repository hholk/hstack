#!/usr/bin/env bash
set -euo pipefail

# Deploy canonical AGENTS.md and reference docs to local and remote harness environments.
# Usage:
#   ./deploy.sh [--dry-run]            # preview: changes nothing, contacts nothing; exit 2 without --dry-run
#   ./deploy.sh --all                  # local + vps + mac-mini (mac-mini skipped if unreachable)
#   ./deploy.sh --local                # current host only
#   ./deploy.sh --pull                 # git pull --ff-only, then --local
#   ./deploy.sh --vps                  # 1blu VPS (v60346) only; fails if unreachable
#   ./deploy.sh --mac-mini             # Mac mini only; fails if unreachable
#   ./deploy.sh --allow-dirty [...]    # permit deploying from uncommitted changes

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANONICAL="$SCRIPT_DIR/AGENTS.md"
VPS_HOST="${VPS_HOST:-v60346}"
MAC_MINI_HOST="${MAC_MINI_HOST:-mac-mini-von-henrik}"
BACKUP_SUFFIX="bak-$(date +%Y%m%d-%H%M%S)"

ALLOWLIST=(
  "AGENTS.md"
  "SECRETS.md"
  "STACK.md"
  "INFRA.md"
  "SKILLS.md"
  "QUALITY.md"
  "OBSERVABILITY.md"
  "deploy.sh"
  ".gitignore"
  "bin/agents-md-doctor"
  "bin/hholk-secrets"
  "contracts/example-event-registry.json"
  "contracts/log-event.schema.json"
  "contracts/quality-profile.schema.json"
  "reference/check_quality.py"
  "reference/minischema.py"
  "reference/oblog.py"
  "tests/bench_oblog.py"
  "tests/test_oblog.py"
)

HARNESS_TARGETS=(
  "$HOME/.gemini/GEMINI.md"
  "$HOME/.codex/AGENTS.md"
  "$HOME/.claude/CLAUDE.md"
  "$HOME/.config/opencode/AGENTS.md"
)

show_preview() {
  local t rev
  rev="$(git -C "$SCRIPT_DIR" describe --always --dirty 2>/dev/null || echo "no Git metadata")"
  echo "PREVIEW: nothing was changed or contacted. Source: $SCRIPT_DIR @ $rev"
  for t in "${HARNESS_TARGETS[@]}"; do
    if [ "$t" -ef "$CANONICAL" ]; then echo "  unchanged  $t"
    elif [ -e "$t" ] || [ -L "$t" ]; then echo "  back up and relink  $t"
    else echo "  create  $t"; fi
  done
  echo "  remote modes copy: ${ALLOWLIST[*]}"
  echo "Run with --local, --pull, --vps, --mac-mini or --all."
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'  # pipefail: no hash tool means no deploy
  fi
}

require_clean_tree() {
  local dirty git_dir common_dir
  if ! git_dir="$(git -C "$SCRIPT_DIR" rev-parse --path-format=absolute --git-dir 2>/dev/null)"; then
    # Rsynced copy without Git metadata (first deploy to t3mac).
    [ "${ALLOW_DIRTY:-0}" = "1" ] && return 0
    echo "ERROR: $SCRIPT_DIR is not a Git checkout; pass --allow-dirty to deploy a verified copy." >&2
    exit 1
  fi
  common_dir="$(git -C "$SCRIPT_DIR" rev-parse --path-format=absolute --git-common-dir)"
  if [ "$git_dir" != "$common_dir" ]; then
    echo "ERROR: refusing to deploy from a linked worktree; global links would break when it is removed." >&2
    exit 1
  fi
  dirty="$(git -C "$SCRIPT_DIR" status --porcelain)"
  if [ -n "$dirty" ] && [ "${ALLOW_DIRTY:-0}" != "1" ]; then
    echo "ERROR: working tree is dirty; commit the changes or pass --allow-dirty:" >&2
    printf '%s\n' "$dirty" >&2
    exit 1
  fi
}

link_target() {
  local target="$1"
  local dir
  dir="$(dirname "$target")"
  mkdir -p "$dir"
  if { [ -e "$target" ] || [ -L "$target" ]; } && [ "$(readlink "$target")" != "$CANONICAL" ]; then
    cp -pP "$target" "${target}.${BACKUP_SUFFIX}"
    echo "  backup: ${target}.${BACKUP_SUFFIX}"
  fi
  ln -sfn "$CANONICAL" "$target"
}

deploy_local() {
  echo "==> Local deploy on $(hostname)"
  test -f "$CANONICAL"
  local t
  for t in "${HARNESS_TARGETS[@]}"; do
    if [ -d "$t" ]; then
      echo "ERROR: $t is a directory; nothing was changed." >&2
      exit 1
    fi
  done
  local expected_sha
  expected_sha="$(sha256_file "$CANONICAL")"

  if [ -f "$SCRIPT_DIR/bin/hholk-secrets" ]; then
    mkdir -p "$HOME/.local/bin"
    install -m 0755 "$SCRIPT_DIR/bin/hholk-secrets" "$HOME/.local/bin/hholk-secrets"
    local src_bin_sha dst_bin_sha
    src_bin_sha="$(sha256_file "$SCRIPT_DIR/bin/hholk-secrets")"
    dst_bin_sha="$(sha256_file "$HOME/.local/bin/hholk-secrets")"
    if [ "$src_bin_sha" != "$dst_bin_sha" ]; then
      echo "ERROR: checksum mismatch on $HOME/.local/bin/hholk-secrets" >&2
      exit 1
    fi
    echo "  ok: $HOME/.local/bin/hholk-secrets (sha256: $dst_bin_sha)"
  fi

  local targets=("${HARNESS_TARGETS[@]}")
  for t in "${targets[@]}"; do
    link_target "$t"
  done

  if [ -d "$HOME/.hermes/profiles/coding" ]; then
    link_target "$HOME/.hermes/profiles/coding/SOUL.md"
    link_target "$HOME/.hermes/profiles/coding/AGENTS.md"
    targets+=(
      "$HOME/.hermes/profiles/coding/SOUL.md"
      "$HOME/.hermes/profiles/coding/AGENTS.md"
    )
  fi

  for t in "${targets[@]}"; do
    local actual_sha
    actual_sha="$(sha256_file "$t")"
    if [ "$actual_sha" != "$expected_sha" ]; then
      echo "ERROR: checksum mismatch on $t" >&2
      exit 1
    fi
    echo "  ok: $t -> $(readlink "$t")"
  done
  echo "  sha256: $expected_sha"
}

on_host() {
  local remote="$1"
  shift
  ssh -o BatchMode=yes -o ConnectTimeout=5 "$remote" "$@"
}

# Runs on the remote host; without a hash tool every check fails.
REMOTE_SHA='sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }'

# Refuse to overwrite edits made on the host. The first time, when no manifest exists yet, keep a full copy.
guard_remote_copy() {
  local remote="$1" root="$2"
  if ! on_host "$remote" "$REMOTE_SHA; cd '$root' 2>/dev/null || exit 0
    if [ -f .deployed.sha256 ]; then sha -c .deployed.sha256 >/dev/null 2>&1 && rm .deployed.sha256  # an interrupted deploy counts as a first one
    else cp -pR . '../agents-md.$BACKUP_SUFFIX'; fi"; then
    echo "ERROR: $remote:$root was edited there since the last deploy, or could not be checked." >&2
    echo "       Bring those edits into Git, then remove $root/.deployed.sha256 on that host." >&2
    return 1
  fi
}

# One connection for all files. For a plain copy the verified manifest is kept for the next guard.
verify_remote() {
  local remote="$1" root="$2" keep="$3" f
  for f in "${ALLOWLIST[@]}"; do printf '%s  %s\n' "$(sha256_file "$SCRIPT_DIR/$f")" "$f"; done |
    on_host "$remote" "$REMOTE_SHA; cd '$root' && m=\$(cat) && printf '%s\n' \"\$m\" | sha -c - >/dev/null &&
      if [ '$keep' = keep ]; then printf '%s\n' \"\$m\" > .deployed.sha256; fi" || {
    echo "ERROR: checksum mismatch on $remote:$root" >&2
    return 1
  }
  echo "  ok: $remote:$root (${#ALLOWLIST[@]} files verified)"
}

copy_allowlist() {
  (cd "$SCRIPT_DIR" && rsync -az -R -e "ssh -o BatchMode=yes -o ConnectTimeout=5" "${ALLOWLIST[@]}" "$1:$2")
}

deploy_vps() {
  echo "==> Remote deploy to 1blu VPS ($VPS_HOST)"
  if ! on_host "$VPS_HOST" 'true' 2>/dev/null; then
    echo "ERROR: SSH to VPS $VPS_HOST not reachable with BatchMode key." >&2
    return 1
  fi

  guard_remote_copy "$VPS_HOST" /root/Projects/agents-md
  on_host "$VPS_HOST" 'mkdir -p /root/Projects/agents-md'
  copy_allowlist "$VPS_HOST" /root/Projects/agents-md/

  on_host "$VPS_HOST" '
    set -e
    CANON="/root/Projects/agents-md/AGENTS.md"
    if [ -d /root/.hermes/profiles/coding ]; then
      for f in /root/.hermes/profiles/coding/SOUL.md /root/.hermes/profiles/coding/AGENTS.md; do
        if [ -d "$f" ]; then
          echo "ERROR: $f is a directory; nothing was changed." >&2
          exit 1
        fi
      done
      for f in /root/.hermes/profiles/coding/SOUL.md /root/.hermes/profiles/coding/AGENTS.md; do
        if { [ -e "$f" ] || [ -L "$f" ]; } && [ "$(readlink "$f")" != "$CANON" ]; then
          cp -pP "$f" "${f}.bak-$(date +%Y%m%d-%H%M%S)"
        fi
        ln -sfn "$CANON" "$f"
      done
    fi
  '

  verify_remote "$VPS_HOST" /root/Projects/agents-md keep
}

deploy_mac_mini() {
  local explicit="${1:-0}"
  echo "==> Remote deploy to Mac mini ($MAC_MINI_HOST)"
  if ! on_host "$MAC_MINI_HOST" 'true' 2>/dev/null; then
    if [ "$explicit" = "1" ]; then
      echo "ERROR: SSH to $MAC_MINI_HOST not reachable with BatchMode key." >&2
      return 1
    fi
    echo "  skip: SSH to $MAC_MINI_HOST not reachable with BatchMode key."
    echo "        Sync via git on t3mac: cd ~/Projects/agents-md && git pull --ff-only && ./deploy.sh --local"
    return 0
  fi

  # A Git checkout there has its own writer: update it through Git, never over it.
  if on_host "$MAC_MINI_HOST" 'test -d "$HOME/Projects/agents-md/.git"'; then
    on_host "$MAC_MINI_HOST" '"$HOME/Projects/agents-md/deploy.sh" --pull'
    verify_remote "$MAC_MINI_HOST" Projects/agents-md git
    return
  fi

  guard_remote_copy "$MAC_MINI_HOST" Projects/agents-md
  on_host "$MAC_MINI_HOST" 'mkdir -p "$HOME/Projects/agents-md"'
  copy_allowlist "$MAC_MINI_HOST" Projects/agents-md/
  on_host "$MAC_MINI_HOST" '
    chmod +x "$HOME/Projects/agents-md/deploy.sh" "$HOME/Projects/agents-md/bin/hholk-secrets" &&
    "$HOME/Projects/agents-md/deploy.sh" --local --allow-dirty
  '
  verify_remote "$MAC_MINI_HOST" Projects/agents-md keep
}

ALLOW_DIRTY=0
DRY_RUN=0
MODE=""
for arg in "$@"; do
  case "$arg" in
    --allow-dirty) ALLOW_DIRTY=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --local|--pull|--vps|--mac-mini|--all)
      if [ -n "$MODE" ]; then
        echo "ERROR: multiple modes specified: $MODE and $arg" >&2
        exit 2
      fi
      MODE="$arg"
      ;;
    *)
      echo "Usage: $0 [--all|--local|--pull|--vps|--mac-mini] [--allow-dirty|--dry-run]" >&2
      exit 2
      ;;
  esac
done
if [ "$DRY_RUN" = 1 ] || [ -z "$MODE" ]; then
  show_preview
  # Exit 2 without --dry-run: a script that expected a deploy must notice that nothing happened.
  [ "$DRY_RUN" = 1 ] && exit 0 || exit 2
fi

require_clean_tree

case "$MODE" in
  --local)
    deploy_local
    ;;
  --pull)
    git -C "$SCRIPT_DIR" pull --ff-only
    deploy_local
    ;;
  --vps)
    deploy_vps
    ;;
  --mac-mini)
    deploy_mac_mini 1
    ;;
  --all)
    # Check the required remote first, so a failure leaves every host unchanged.
    if ! on_host "$VPS_HOST" 'true' 2>/dev/null; then
      echo "ERROR: $VPS_HOST not reachable; nothing was changed." >&2
      exit 1
    fi
    deploy_local
    deploy_vps
    deploy_mac_mini 0
    ;;
esac
