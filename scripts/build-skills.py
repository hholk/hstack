#!/usr/bin/env python3
"""Build hstack's installable skills from two upstream checkouts."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def copy_tree(source: Path, destination: Path) -> None:
    if not source.is_dir():
        raise SystemExit(f"Missing upstream skill directory: {source}")
    shutil.copytree(source, destination, dirs_exist_ok=True)


def replace_skill_name(skill_file: Path, new_name: str, description: str) -> None:
    text = skill_file.read_text(encoding="utf-8")
    text, count = re.subn(r"(?m)^name:\s*teach\s*$", f"name: {new_name}", text, count=1)
    if count != 1:
        raise SystemExit(f"Could not rename skill in {skill_file}")
    text, count = re.subn(r"(?m)^description:.*$", f'description: "{description}"', text, count=1)
    if count != 1:
        raise SystemExit(f"Could not update description in {skill_file}")
    skill_file.write_text(text, encoding="utf-8")


def preserve_ask_matt_retro(skill_file: Path, source_snapshot: Path) -> None:
    text = skill_file.read_text(encoding="utf-8")
    source_snapshot.write_text(text, encoding="utf-8")
    old = (
        "Its post-mortem hands off to **`/improve-codebase-architecture`** "
        "when the real finding is that there's no good seam to lock the bug down."
    )
    curated = (
        "Once the fix is in, run **`/retro`** in the same session to ask what "
        "would have prevented the bug; where the real finding is that there's "
        "no good seam to lock it down, that's a job for "
        "**`/improve-codebase-architecture`**."
    )
    if old in text:
        text = text.replace(old, curated, 1)
    elif curated not in text:
        raise SystemExit(
            "The upstream ask-matt guidance changed. Review it before refreshing "
            "the local /retro curation."
        )
    skill_file.write_text(text, encoding="utf-8")


def build(pstack: Path, matt: Path) -> None:
    output = ROOT / "skills"
    local = output / "local"
    preserved_local = ROOT / ".skills-local-preserved"
    if preserved_local.exists():
        shutil.rmtree(preserved_local)
    if local.exists():
        shutil.move(str(local), str(preserved_local))
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)

    pstack_skills = pstack / "skills"
    matt_skills = matt / "skills"
    for source in sorted(pstack_skills.iterdir()):
        if not source.is_dir() or source.name in {"tdd", "teach"}:
            continue
        copy_tree(source, output / source.name)

    teach_source = pstack_skills / "teach"
    teach_target = output / "teach-code"
    copy_tree(teach_source, teach_target)
    replace_skill_name(
        teach_target / "SKILL.md",
        "teach-code",
        "Explain how code works and why it is structured that way. Use when the user asks to understand a change, subsystem, or code path.",
    )

    for category in sorted(matt_skills.iterdir()):
        if not category.is_dir():
            continue
        for source in sorted(category.iterdir()):
            if source == matt_skills / "engineering" / "tdd":
                continue
            if source.is_dir():
                copy_tree(source, output / category.name / source.name)

    preserve_ask_matt_retro(
        output / "engineering" / "ask-matt" / "SKILL.md",
        ROOT / "curation" / "sources" / "matt-ask-matt.md",
    )

    tdd_source = matt_skills / "engineering" / "tdd"
    tdd_target = output / "tdd"
    copy_tree(tdd_source, tdd_target)
    (tdd_target / "SKILL.md").write_text(
        (ROOT / "curation" / "tdd.md").read_text(encoding="utf-8"), encoding="utf-8"
    )
    for source_name, source_file in [
        ("pstack-tdd.md", pstack_skills / "tdd" / "SKILL.md"),
        ("matt-pocock-tdd.md", tdd_source / "SKILL.md"),
    ]:
        (ROOT / "curation" / "sources" / source_name).write_text(
            source_file.read_text(encoding="utf-8"), encoding="utf-8"
        )

    setup_target = output / "setup-hstack"
    setup_target.mkdir(parents=True)
    shutil.copyfile(ROOT / "curation" / "setup-hstack.md", setup_target / "SKILL.md")

    if preserved_local.exists():
        shutil.move(str(preserved_local), str(output / "local"))

    for markdown_file in output.rglob("*.md"):
        original = markdown_file.read_text(encoding="utf-8")
        normalized = original.rstrip() + "\n"
        if normalized != original:
            markdown_file.write_text(normalized, encoding="utf-8")

    names: dict[str, str] = {}
    for skill_file in sorted(output.rglob("SKILL.md")):
        text = skill_file.read_text(encoding="utf-8")
        match = re.search(r"(?m)^name:\s*([^\n]+)$", text)
        if not match:
            raise SystemExit(f"Missing skill name in {skill_file}")
        name = match.group(1).strip().strip("'\"")
        if name in names:
            raise SystemExit(f"Duplicate skill name {name}: {names[name]} and {skill_file}")
        names[name] = str(skill_file.relative_to(ROOT))

    licenses = ROOT / "LICENSES"
    licenses.mkdir(exist_ok=True)
    shutil.copyfile(pstack / "LICENSE", licenses / "pstack-MIT.txt")
    shutil.copyfile(matt / "LICENSE", licenses / "matt-pocock-skills-MIT.txt")

    lock = {
        "sources": [
            {
                "name": "pstack",
                "repository": "https://github.com/backnotprop/pstack",
                "commit": subprocess.check_output(
                    ["git", "-C", str(pstack), "rev-parse", "HEAD"], text=True
                ).strip(),
            },
            {
                "name": "matt-pocock-skills",
                "repository": "https://github.com/mattpocock/skills",
                "commit": subprocess.check_output(
                    ["git", "-C", str(matt), "rev-parse", "HEAD"], text=True
                ).strip(),
            },
        ],
        "skill_count": len(names),
    }
    (ROOT / "UPSTREAMS.lock.json").write_text(json.dumps(lock, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pstack", type=Path, required=True)
    parser.add_argument("--matt", type=Path, required=True)
    args = parser.parse_args()
    build(args.pstack.resolve(), args.matt.resolve())


if __name__ == "__main__":
    main()
