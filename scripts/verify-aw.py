#!/usr/bin/env python3
"""Verify the upstream-synced AW skill and its installable contracts."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    skill = root / "skills" / "aw"
    lock = json.loads((root / "UPSTREAMS.lock.json").read_text())
    if "automatic-workflow" not in {s["name"] for s in lock["sources"]}:
        raise SystemExit("automatic-workflow is not tracked in UPSTREAMS.lock.json")
    if (skill / "LICENSE").read_bytes() != (root / "LICENSES" / "automatic-workflow-MIT.txt").read_bytes():
        raise SystemExit("AW license notice differs from the vendored license")

    names: dict[str, Path] = {}
    for path in sorted((root / "skills").rglob("SKILL.md")):
        match = re.search(r"(?m)^name:\s*([^\n]+)$", path.read_text())
        if not match:
            raise SystemExit(f"Missing skill name: {path.relative_to(root)}")
        name = match.group(1).strip().strip("'\"")
        if name in names:
            raise SystemExit(f"Duplicate skill name: {name}")
        names[name] = path
    if names.get("aw") != skill / "SKILL.md":
        raise SystemExit("AW is not discoverable under its canonical skill name")
    if len(names) != lock["skill_count"]:
        raise SystemExit("Skill count differs from UPSTREAMS.lock.json")
    for name, required in {
        "poteto-mode": ["SKILL.md"],
        "animatic": ["SKILL.md", "MEDIA.md", "scripts/build-media.mjs"],
    }.items():
        directory = root / "skills" / name
        if names.get(name) != directory / "SKILL.md":
            raise SystemExit(f"AW requires its bundled sibling skill: {name}")
        for relative in required:
            if not (directory / relative).is_file():
                raise SystemExit(f"Incomplete AW dependency: {name}/{relative}")

    for path in sorted(skill.rglob("*.md")):
        text = re.sub(r"(?ms)^```[^\n]*\n.*?^```\s*$", "", path.read_text())
        for link in re.findall(r"\[[^\]]*\]\(([^)]+)\)", text):
            target = link.strip().split(" ")[0].strip("<>").split("#")[0]
            if not target or re.match(r"^[a-zA-Z][\w+.-]*:", target):
                continue
            if not (path.parent / target).exists():
                raise SystemExit(f"Broken AW link: {path.relative_to(root)} -> {target}")

    subprocess.run(["npm", "test"], cwd=skill, check=True)
    benchmark = subprocess.run(
        ["node", "scripts/benchmark.mjs"], cwd=skill, check=True, capture_output=True, text=True
    )
    result = json.loads(benchmark.stdout)
    print(f"Verified {len(names)} unique skills, including AW")
    print(f"AW routing and profiles: {result['routing']['passed']}/{result['routing']['total']}")


if __name__ == "__main__":
    main()
