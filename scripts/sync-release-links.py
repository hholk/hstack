#!/usr/bin/env python3
"""Check or repair host symlinks and catalog paths for an Hstack release."""

from __future__ import annotations

import argparse
import json
import os
import stat
import tempfile
from collections import Counter
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class ReleasePath:
    release: str
    skill: Path

    @property
    def experimental(self) -> bool:
        return self.skill.parts[0] == "in-progress"


def absolute(path: Path, base: Path) -> Path:
    # Keep "current" as a literal component when classifying installed paths.
    return Path(os.path.abspath(base / path.expanduser()))


def release_path(path: Path, releases: Path) -> ReleasePath | None:
    if not path.is_relative_to(releases):
        return None
    parts = path.relative_to(releases).parts
    if len(parts) < 3 or parts[1] != "skills" or parts[0].startswith("."):
        return None
    return ReleasePath(parts[0], Path(*parts[2:]))


def symlink_target(path: Path) -> Path:
    return absolute(path.readlink(), path.parent)


def replace_symlink(link: Path, target: Path) -> None:
    with tempfile.TemporaryDirectory(prefix=".hstack-", dir=link.parent) as staging:
        temporary = Path(staging) / "link"
        temporary.symlink_to(target, target_is_directory=True)
        os.replace(temporary, link)


def replace_catalog(path: Path, document: dict) -> None:
    with tempfile.TemporaryDirectory(prefix=".hstack-", dir=path.parent) as staging:
        temporary = Path(staging) / "catalog.json"
        temporary.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        temporary.chmod(stat.S_IMODE(path.stat().st_mode))
        os.replace(temporary, path)


def reconcile(
    releases: Path, requested: Path | None, hosts: list[Path], catalog: Path,
    *, exclude_experimental: bool, preserve_unbundled: bool, apply: bool,
) -> dict:
    current = releases / "current"
    active = symlink_target(current) if current.is_symlink() else None
    target = requested if requested is not None else active
    errors = []
    if current.exists() and not current.is_symlink():
        errors.append(f"{current} is occupied by a non-symlink")
    if target is None:
        errors.append("Select an installed release with --target-release")
    elif (
        target.parent != releases or target.name.startswith(".") or target == current
        or target.is_symlink() or not (target / "skills").is_dir()
    ):
        errors.append(f"Release must be a directory with skills/ under {releases}: {target}")

    counts: Counter[str] = Counter()
    host_mismatches = []
    broken_links = []
    experimental_links = []
    catalog_mismatches = []
    preserved_unbundled = []
    host_updates = []
    catalog_updates = []

    def count(ref: ReleasePath) -> None:
        name = active.name if ref.release == "current" and active else ref.release
        counts[name] += 1

    def missing_from_target(ref: ReleasePath) -> bool:
        return target is not None and not (target / "skills" / ref.skill / "SKILL.md").is_file()

    def can_preserve(ref: ReleasePath, source_exists: bool) -> bool:
        return preserve_unbundled and ref.release != "current" and source_exists

    for host in sorted(set(hosts)):
        if not host.is_dir():
            continue
        for link in sorted(host.iterdir()):
            if not link.is_symlink():
                continue
            source = symlink_target(link)
            ref = release_path(source, releases)
            if ref is None:
                continue
            count(ref)
            source_exists = (source / "SKILL.md").is_file()
            if not source_exists:
                broken_links.append(str(link))
            if exclude_experimental and ref.experimental:
                experimental_links.append(str(link))
                host_updates.append((link, None))
                continue
            if missing_from_target(ref):
                if can_preserve(ref, source_exists):
                    preserved_unbundled.append({"kind": "host_link", "path": str(link), "source": str(source)})
                    continue
                errors.append(f"Target release lacks {ref.skill} required by {link}")
            if ref.release != "current":
                host_mismatches.append(str(link))
                host_updates.append((link, current / "skills" / ref.skill))

    document = None
    if catalog.is_symlink() or (catalog.exists() and not catalog.is_file()):
        errors.append(f"Catalog must be a regular file: {catalog}")
    elif catalog.is_file():
        try:
            document = json.loads(catalog.read_text(encoding="utf-8"))
            if not isinstance(document, dict) or not isinstance(document.get("items"), list):
                raise ValueError("expected an object with an items array")
        except ValueError as error:
            errors.append(f"Invalid catalog {catalog}: {error}")
            document = None

    if document is not None:
        for entry in document["items"]:
            if not isinstance(entry, dict) or entry.get("kind", "skill") != "skill":
                continue
            source = entry.get("source")
            if not isinstance(source, dict) or not isinstance(source.get("path"), str):
                continue
            if source.get("type") != "path":
                continue
            path = absolute(Path(source["path"]), catalog.parent)
            ref = release_path(path, releases)
            if ref is None:
                continue
            count(ref)
            excluded = exclude_experimental and ref.experimental
            enabled = entry.get("enabled", True)
            needs_path = ref.release != "current"
            needs_disable = excluded and enabled
            source_exists = (path / "SKILL.md").is_file()
            broken = enabled and not source_exists
            if not excluded and (enabled or needs_path) and missing_from_target(ref):
                if can_preserve(ref, source_exists):
                    preserved_unbundled.append({
                        "kind": "catalog_entry",
                        "id": entry.get("id"),
                        "path": source["path"],
                    })
                    continue
                errors.append(f"Target release lacks {ref.skill} required by catalog item {entry.get('id')}")
            if needs_path or needs_disable or broken:
                catalog_mismatches.append({
                    "id": entry.get("id"),
                    "path": source["path"],
                    "legacy_path": needs_path,
                    "enabled_experimental": needs_disable,
                    "broken": broken,
                })
            if needs_path or needs_disable:
                catalog_updates.append((entry, needs_path, needs_disable, ref.skill))

    current_mismatch = active is None or active != target or not (active / "skills").is_dir()
    report = {
        "current_release": str(active) if active else None,
        "target_release": str(target) if target else None,
        "current_mismatch": current_mismatch,
        "release_counts": dict(sorted(counts.items())),
        "host_mismatches": host_mismatches,
        "broken_links": broken_links,
        "experimental_links": experimental_links,
        "catalog_mismatches": catalog_mismatches,
        "preserved_unbundled": preserved_unbundled,
        "errors": errors,
        "drift": bool(
            current_mismatch or host_mismatches or broken_links or experimental_links
            or catalog_mismatches or errors
        ),
    }
    if not apply or errors:
        return report

    if current_mismatch:
        replace_symlink(current, target)
    for link, destination in host_updates:
        if destination is None:
            link.unlink()
        else:
            replace_symlink(link, destination)
    for entry, update_path, disable, skill in catalog_updates:
        if update_path:
            entry["source"]["path"] = str(current / "skills" / skill)
        if disable:
            entry["enabled"] = False
    if catalog_updates:
        replace_catalog(catalog, document)

    repaired = reconcile(
        releases, target, hosts, catalog,
        exclude_experimental=exclude_experimental, preserve_unbundled=preserve_unbundled, apply=False,
    )
    repaired["changes"] = {
        "current": current_mismatch,
        "host_links": len(host_updates),
        "catalog_entries": len(catalog_updates),
    }
    return repaired


def main() -> None:
    home = Path.home()
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Report drift without writing (default).")
    mode.add_argument("--apply", action="store_true", help="Repair managed links and catalog paths.")
    parser.add_argument("--releases-dir", type=Path, default=home / ".local/share/hstack-releases")
    parser.add_argument("--target-release", type=Path, help="Release name or absolute path. Defaults to current.")
    parser.add_argument("--host-dir", type=Path, action="append", help="Skills directory. May be repeated.")
    parser.add_argument("--catalog", type=Path, default=home / "install/catalog/catalog.json")
    parser.add_argument("--exclude-in-progress", action="store_true",
                        help="Flag experimental links in check mode. Remove them and disable their catalog entries in apply mode.")
    parser.add_argument("--preserve-unbundled", action="store_true",
                        help="Keep working paths to older releases for skills missing from the target release.")
    args = parser.parse_args()

    working = Path.cwd()
    releases = absolute(args.releases_dir, working)
    requested = absolute(args.target_release, releases) if args.target_release else None
    hosts = args.host_dir or [home / ".codex/skills", home / ".config/opencode/skills"]
    try:
        report = reconcile(
            releases, requested, [absolute(host, working) for host in hosts],
            absolute(args.catalog, working), exclude_experimental=args.exclude_in_progress,
            preserve_unbundled=args.preserve_unbundled, apply=args.apply,
        )
    except (OSError, RuntimeError) as error:
        report = {"drift": True, "errors": [str(error)]}
    print(json.dumps(report, indent=2))
    raise SystemExit(1 if report["drift"] else 0)


if __name__ == "__main__":
    main()
