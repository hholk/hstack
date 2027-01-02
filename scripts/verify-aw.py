#!/usr/bin/env python3
"""Verify the upstream-synced AW skill and its installable contracts."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

AW_ROUTING_DOCUMENTS = ("SKILL.md", "references/hstack.md", "references/ui-ux.md")
OPTIONAL_SKILLS = {"control-cli", "control-ui", "create-skill", "deslop", "reverse-engineer-anything"}
SKILL_SLUG = r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*"
SKILL_REFERENCE = rf"((?:{SKILL_SLUG}/)*{SKILL_SLUG}(?:-\*)?)"
CODED_NAME = re.compile(rf"`/?{SKILL_REFERENCE}`")
SIBLING_PATH = re.compile(r"(?<![./])\.\./\.\./([a-z][\w.-]*(?:/[\w.-]+)+)")
NAMED_SKILL = re.compile(
    rf"\b(?:resolve|invoke|reuse|load|read|consult|skill|relevant)\s+(?:the\s+)?`{SKILL_REFERENCE}`",
    re.IGNORECASE,
)


def optional_skill(name: str) -> bool:
    # verify-* skills are provided by each project. The others are documented
    # in AW as external, optional or built into the host.
    slug = name.rsplit("/", 1)[-1]
    return slug.startswith("verify-") or slug in OPTIONAL_SKILLS


def unfenced(text: str) -> str:
    return re.sub(r"(?ms)^```[^\n]*\n.*?^```[ \t]*$", "", text)


def verify_hstack_references(
    skill: Path, names: dict[str, Path], known_references: set[str],
) -> None:
    skills = skill.parent
    installed = names.keys() | {
        path.parent.relative_to(skills).as_posix() for path in names.values()
    }
    for relative in AW_ROUTING_DOCUMENTS:
        path = skill / relative
        source = unfenced(path.read_text(encoding="utf-8"))
        referenced = {
            name for name in CODED_NAME.findall(source)
            if name.startswith("principle-") or name in known_references
        }
        referenced.update(NAMED_SKILL.findall(source))
        skill_columns = None
        for line in source.splitlines():
            if not line.lstrip().startswith("|"):
                skill_columns = None
                continue
            cells = line.strip().strip("|").split("|")
            if skill_columns is None:
                skill_columns = [
                    index for index, cell in enumerate(cells)
                    if re.search(r"\b(?:skills?|hstack)\b", cell, re.IGNORECASE)
                ]
                continue
            for index in skill_columns:
                if index < len(cells):
                    referenced.update(CODED_NAME.findall(cells[index]))

        for name in sorted(referenced):
            if name.removeprefix("skills/") not in installed and not optional_skill(name):
                raise SystemExit(f"Missing Hstack skill referenced in {relative}: {name}")
        for sibling in SIBLING_PATH.findall(source):
            if optional_skill(sibling.split("/")[0]):
                continue
            candidate = skills / sibling
            if not candidate.exists() or not candidate.resolve().is_relative_to(skills.resolve()):
                raise SystemExit(f"Missing Hstack sibling referenced in {relative}: ../../{sibling}")


def verify_benchmark(skill: Path, result: dict) -> str | None:
    snapshot = json.loads((skill / "benchmarks/latest.json").read_text(encoding="utf-8"))
    if "budgets" in result:
        if result["budgets"].get("pass") is not True:
            raise SystemExit("AW benchmark budgets failed")
        return None
    if (
        result.get("playbook_version") == "acceptance-routing-v6"
        and snapshot.get("version") == "v4"
        and not snapshot.get("playbook_version")
        and snapshot.get("live", {}).get("status") == "historical-not-current"
    ):
        return "AW benchmark snapshot is historical. Verified the live routing and profiles."
    if snapshot.get("playbook_version") != result["playbook_version"] or (
        snapshot.get("entrypoint", {}).get("estimated_tokens") != result["entrypoint"]["estimated_tokens"]
    ):
        raise SystemExit("AW benchmark snapshot differs from current playbook version or entrypoint token count")
    return None


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    skill = root / "skills" / "aw"
    lock = json.loads((root / "UPSTREAMS.lock.json").read_text())
    if "automatic-workflow" not in {s["name"] for s in lock["sources"]}:
        raise SystemExit("automatic-workflow is not tracked in UPSTREAMS.lock.json")
    if (skill / "LICENSE").read_bytes() != (root / "LICENSES" / "automatic-workflow-MIT.txt").read_bytes():
        raise SystemExit("AW license notice differs from the vendored license")

    all_skill_files = sorted((root / "skills").rglob("SKILL.md"))
    skill_dirs = {path.parent for path in all_skill_files}
    top_level_skills = [
        path
        for path in all_skill_files
        if not any(ancestor in skill_dirs for ancestor in path.parent.parents)
    ]
    names: dict[str, Path] = {}
    for path in top_level_skills:
        frontmatter = re.match(r"---\n(.*?)\n---(?:\n|$)", path.read_text(encoding="utf-8"), re.DOTALL)
        match = re.search(r"(?m)^name:[ \t]*([^\n]+)$", frontmatter[1]) if frontmatter else None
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
        "poteto-mode": ["SKILL.md", "poteto-core.md"],
        "animatic": ["SKILL.md", "MEDIA.md", "scripts/build-media.mjs"],
    }.items():
        directory = root / "skills" / name
        if names.get(name) != directory / "SKILL.md":
            raise SystemExit(f"AW requires its bundled sibling skill: {name}")
        for relative in required:
            if not (directory / relative).is_file():
                raise SystemExit(f"Incomplete AW dependency: {name}/{relative}")

    digest = root / "skills/poteto-mode/poteto-core.md"
    if len(digest.read_text(encoding="utf-8")) > 3600:
        raise SystemExit("Poteto core exceeds the 3600-character contract ceiling")
    manifest = json.loads((root / "skills-manifest.json").read_text(encoding="utf-8"))
    known_references = {entry["name"] for entry in manifest["skills"]}
    for entry in manifest["skills"]:
        known_references.add(entry["path"])
        known_references.add(entry["path"].removeprefix("skills/"))
    verify_hstack_references(skill, names, known_references)

    for path in sorted(skill.rglob("*.md")):
        text = unfenced(path.read_text(encoding="utf-8"))
        for link in re.findall(r"\[[^\]]*\]\(([^)]+)\)", text):
            target = link.strip().split(" ")[0].strip("<>").split("#")[0]
            if not target or re.match(r"^[a-zA-Z][\w+.-]*:", target):
                continue
            sibling = SIBLING_PATH.fullmatch(target)
            if sibling and optional_skill(sibling[1].split("/")[0]):
                continue
            if not (path.parent / target).exists():
                raise SystemExit(f"Broken AW link: {path.relative_to(root)} -> {target}")

    subprocess.run(["npm", "test"], cwd=skill, check=True)
    benchmark = subprocess.run(
        ["node", "scripts/benchmark.mjs"], cwd=skill, check=True, capture_output=True, text=True
    )
    result = json.loads(benchmark.stdout)
    note = verify_benchmark(skill, result)
    if note:
        print(note)
    print(f"Verified {len(names)} unique skills, including AW")
    print(f"AW routing and profiles: {result['routing']['passed']}/{result['routing']['total']}")


if __name__ == "__main__":
    main()
