#!/usr/bin/env python3
"""Build hstack's installable skills from the upstream checkouts."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PSTACK_HELP_PREFIX = "https://github.com/cursor/plugins/blob/main/pstack/"
STAGESHOW_SKILL = "stageshow"
# One reviewed local overlay, applied only to the exact upstream version. A new
# upstream revision must be reviewed rather than silently losing this gate fix.
STAGESHOW_PATCH_BASE_COMMIT = "802057409787133703c56001080169e347305572"
STAGESHOW_FILM_BASE_BLOB = "d1c82a20332f4c847c8fea9f2b5b0a14347190e1"
STAGESHOW_GATE_ORIGINAL = b"  process.exitCode = result.exitCode\n}\n\nconst shots = []"
STAGESHOW_GATE_FIXED = b"  process.exitCode = Math.max(result.exitCode, process.exitCode || 0)\n}\n\nconst shots = []"


def patch_stageshow_gate(film: Path, upstream_commit: str) -> None:
    """Apply a single auditable overlay while checking the unmodified upstream bytes."""
    if upstream_commit != STAGESHOW_PATCH_BASE_COMMIT:
        raise SystemExit(
            "StageShow upstream commit changed: review the rehearsal gate fix "
            "and update the pinned overlay before refreshing upstreams."
        )
    source = film.read_bytes()
    git_blob = hashlib.sha1(f"blob {len(source)}\0".encode() + source).hexdigest()
    if git_blob != STAGESHOW_FILM_BASE_BLOB:
        raise SystemExit(
            "StageShow film.mjs differs from the reviewed upstream blob: "
            "refusing to apply the local rehearsal gate overlay."
        )
    if source.count(STAGESHOW_GATE_ORIGINAL) != 1:
        raise SystemExit("StageShow rehearsal gate patch anchor missing or ambiguous")
    film.write_bytes(source.replace(STAGESHOW_GATE_ORIGINAL, STAGESHOW_GATE_FIXED))


def copy_tree(source: Path, destination: Path) -> None:
    if not source.is_dir():
        raise SystemExit(f"Missing upstream skill directory: {source}")
    shutil.copytree(source, destination, dirs_exist_ok=True)


def copy_skill_root(source: Path, destination: Path) -> None:
    """Copy a repo that is itself a skill, skipping VCS metadata."""
    destination.mkdir(parents=True)
    for entry in sorted(source.iterdir()):
        if entry.name == ".git":
            continue
        target = destination / entry.name
        if entry.is_dir():
            copy_tree(entry, target)
        else:
            shutil.copy2(entry, target)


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


def git_commit(repository: Path) -> str:
    return subprocess.check_output(
        ["git", "-C", str(repository), "rev-parse", "HEAD"], text=True
    ).strip()


# Imported names that would collide with a host agent's own built-in skill. A bare
# duplicate makes the host refuse to resolve the name ("ambiguous: use one of ...")
# and adds a second index row to every session of every environment, so collision-prone
# imports are namespaced instead. `code-review` ships inside Hermes itself.
RENAMES = {
    # Hermes ships `code-review`; awesome-design-skills ships a *design-style* `retro`.
    "engineering/code-review": "h-code-review",
    "engineering/retro": "h-retro",
}


def rewrite_skill_references(output: Path, old: str, new: str) -> int:
    """Repoint backticked / quoted / slash references at a renamed skill.

    Prose ("the code review") stays untouched: only `x`, "x" and /x are forms that
    name the skill. Returns the number of rewritten occurrences.
    """
    pattern = re.compile(
        r"(?<![\w-])(?P<prefix>[`\"/])" + re.escape(old) + r"(?P<suffix>[`\"])"
    )
    touched = 0
    for markdown_file in sorted(output.rglob("*.md")):
        if markdown_file == output / "poteto-mode/SKILL.md":
            continue
        text = markdown_file.read_text(encoding="utf-8")
        updated, count = pattern.subn(
            lambda match: f"{match.group('prefix')}{new}{match.group('suffix')}", text
        )
        if count:
            markdown_file.write_text(updated, encoding="utf-8")
            touched += count
    return touched


def apply_collision_renames(output: Path) -> None:
    """Namespace imported skills that shadow a host agent's built-in skill name.

    Tolerant of an already-renamed tree, so it can also be re-applied to a host
    installation that is not built from a clean output directory.
    """
    for relative, new_name in RENAMES.items():
        source = output / relative
        target = source.with_name(new_name)
        if not source.is_dir():
            if target.is_dir():
                rewrite_skill_references(output, source.name, new_name)
                continue
            raise SystemExit(f"Missing imported skill to rename: {source}")
        if target.exists():
            raise SystemExit(f"Rename target already exists: {target}")
        old_name = source.name
        source.rename(target)
        skill_file = target / "SKILL.md"
        text = skill_file.read_text(encoding="utf-8")
        text, count = re.subn(
            r"(?m)^name:\s*" + re.escape(old_name) + r"\s*$", f"name: {new_name}", text, count=1
        )
        if count != 1:
            raise SystemExit(f"Could not rename skill in {skill_file}")
        skill_file.write_text(text, encoding="utf-8")
        rewrite_skill_references(output, old_name, new_name)



def curate_pstack_help(help_dir: Path, pstack: Path, pstack_commit: str) -> None:
    """Keep pstack-help links valid in hstack's installed skill tree."""
    if not help_dir.is_dir():
        raise SystemExit(f"Missing pstack help skill directory: {help_dir}")
    source_base = f"https://github.com/backnotprop/pstack/blob/{pstack_commit}/"
    source_root = pstack.resolve()
    teach_target = (help_dir.parent / "teach-code" / "SKILL.md").resolve()
    if not teach_target.is_file():
        raise SystemExit(f"Missing curated pstack teach skill: {teach_target}")
    old_guidance = (
        "The links here point into the installed plugin, which the user may not "
        "be able to open, so give the user the file's public copy: "
        f"`{PSTACK_HELP_PREFIX}` followed by its path."
    )
    new_guidance = (
        "Links to included skills point into the installed hstack tree; when a "
        "user cannot open one, give them its public pstack source at "
        f"`{source_base}` followed by the upstream skill path. README and docs "
        "links point directly to verified, commit-pinned sources."
    )

    for markdown_file in sorted(help_dir.rglob("*.md")):
        text = markdown_file.read_text(encoding="utf-8")

        def link_to_pinned_source(match: re.Match[str]) -> str:
            target = match.group(1)
            path, separator, fragment = target.partition("#")
            if path != "../../README.md" and not path.startswith("../../docs/"):
                return match.group(0)

            upstream_path = path.removeprefix("../../")
            resolved = (source_root / upstream_path).resolve()
            if source_root not in resolved.parents or not resolved.is_file():
                raise SystemExit(
                    f"pstack help references a missing upstream file: {upstream_path}"
                )
            url = f"{source_base}{upstream_path}"
            if separator:
                url += f"#{fragment}"
            return f"]({url})"

        text = re.sub(r"\]\(([^)]+)\)", link_to_pinned_source, text)

        if markdown_file == help_dir / "SKILL.md":
            if old_guidance in text:
                text = text.replace(old_guidance, new_guidance, 1)
            elif new_guidance not in text:
                raise SystemExit(
                    "The pstack help source-link guidance changed. Review it "
                    "before refreshing the local curation."
                )

            old_teach_link = "../teach/SKILL.md"
            new_teach_link = "../teach-code/SKILL.md"
            if old_teach_link in text:
                text = text.replace(old_teach_link, new_teach_link)
            elif new_teach_link not in text:
                raise SystemExit(
                    "The pstack help teach link changed. Review it before "
                    "refreshing the local curation."
                )

        text = re.sub(r"/teach(?![\w-])", "/teach-code", text)
        markdown_file.write_text(text, encoding="utf-8")



def curate_poteto_core(root: Path) -> None:
    digest = (root / "curation/poteto-core-rules.md").read_text(encoding="utf-8")
    digest = digest.rstrip() + "\n"
    if not (300 <= len(digest.split()) <= 500 and len(digest) <= 3200):
        raise SystemExit("Poteto core must contain 300–500 words and at most 3200 characters")
    (root / "skills/poteto-mode/poteto-core.md").write_text(digest, encoding="utf-8")


def write_skill_manifest(root: Path) -> int:
    entries = {}
    for skill_file in sorted((root / "skills").rglob("SKILL.md")):
        text = skill_file.read_text(encoding="utf-8")
        match = re.search(r"(?m)^name:\s*([^\n]+)$", text)
        if not match:
            raise SystemExit(f"Missing skill name in {skill_file}")
        name = match.group(1).strip().strip("'\"")
        if name in entries:
            raise SystemExit(f"Duplicate skill name {name}: {entries[name]['path']} and {skill_file}")
        path = skill_file.parent.relative_to(root)
        entries[name] = {
            "name": name,
            "path": path.as_posix(),
            "tier": "experimental" if path.parts[1:2] == ("in-progress",) else "core",
        }
    manifest = {"version": 1, "skills": list(entries.values())}
    (root / "skills-manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    return len(entries)


def build(pstack: Path, matt: Path, taste: Path, aw: Path, stageshow: Path) -> None:
    pstack_commit = git_commit(pstack)
    matt_commit = git_commit(matt)
    taste_commit = git_commit(taste)
    aw_commit = git_commit(aw)
    stageshow_commit = git_commit(stageshow)
    output = ROOT / "skills"
    local = output / "local"
    preserve_root = Path(tempfile.mkdtemp(prefix="hstack-local-"))
    preserved_local = preserve_root / "local"
    try:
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

        curate_pstack_help(output / "poteto-help", pstack, pstack_commit)

        for category in sorted(matt_skills.iterdir()):
            if not category.is_dir():
                continue
            for source in sorted(category.iterdir()):
                if source == matt_skills / "engineering" / "tdd":
                    continue
                if source.is_dir():
                    copy_tree(source, output / category.name / source.name)

        copy_tree(taste / "skills" / "taste-skill", output / "taste-skill")

        # Keep the optimized package when the upstream PR moves or disappears.
        for skill_file in list(output.rglob("SKILL.md")):
            if re.search(r"(?m)^name:\s*animatic\s*$", skill_file.read_text()):
                shutil.rmtree(skill_file.parent)
        copy_tree(ROOT / "curation" / "animatic", output / "animatic")
        setup_animatic = output / "in-progress" / "setup-animatic"
        if setup_animatic.is_dir():
            shutil.move(str(setup_animatic), str(output / "setup-animatic"))

        copy_skill_root(aw, output / "aw")
        copy_tree(stageshow / STAGESHOW_SKILL, output / STAGESHOW_SKILL)
        patch_stageshow_gate(output / STAGESHOW_SKILL / "scripts" / "film.mjs", stageshow_commit)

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
            relative = markdown_file.relative_to(output)
            if relative.parts[0] == STAGESHOW_SKILL or relative == Path("poteto-mode/SKILL.md"):
                continue
            original = markdown_file.read_text(encoding="utf-8")
            normalized = original.rstrip() + "\n"
            if normalized != original:
                markdown_file.write_text(normalized, encoding="utf-8")

        # After every source is copied (incl. the local tree) so the rename also
        # repoints references written by other skills, and after the upstream
        # snapshot of ask-matt keeps its original wording.
        apply_collision_renames(output)

        curate_poteto_core(ROOT)
        skill_count = write_skill_manifest(ROOT)

        licenses = ROOT / "LICENSES"
        licenses.mkdir(exist_ok=True)
        shutil.copyfile(pstack / "LICENSE", licenses / "pstack-MIT.txt")
        shutil.copyfile(matt / "LICENSE", licenses / "matt-pocock-skills-MIT.txt")
        shutil.copyfile(taste / "LICENSE", licenses / "taste-skill-MIT.txt")
        shutil.copyfile(aw / "LICENSE", licenses / "automatic-workflow-MIT.txt")
        shutil.copyfile(
            stageshow / STAGESHOW_SKILL / "LICENSE",
            licenses / "stageshow-MIT.txt",
        )

        lock = {
            "sources": [
                {
                    "name": "pstack",
                    "repository": "https://github.com/backnotprop/pstack",
                    "commit": pstack_commit,
                },
                {
                    "name": "matt-pocock-skills",
                    "repository": "https://github.com/mattpocock/skills",
                    "commit": matt_commit,
                },
                {
                    "name": "taste-skill",
                    "repository": "https://github.com/Leonxlnx/taste-skill",
                    "commit": taste_commit,
                },
                {
                    "name": "automatic-workflow",
                    "repository": "https://github.com/hholk/automatic-workflow",
                    "commit": aw_commit,
                },
                {
                    "name": STAGESHOW_SKILL,
                    "repository": "https://github.com/benjitaylor/skills",
                    "path": "stageshow",
                    "commit": stageshow_commit,
                },
            ],
            "skill_count": skill_count,
        }
        if (matt_skills / "in-progress" / "animatic" / "SKILL.md").exists():
            lock["sources"].append({
                "name": "matt-animatic-pr-1422",
                "repository": "https://github.com/mattpocock/skills",
                "commit": "71009050da79506823464512ee76d71bbc014ce1",
            })
        (ROOT / "UPSTREAMS.lock.json").write_text(
            json.dumps(lock, indent=2) + "\n", encoding="utf-8"
        )
    finally:
        if preserved_local.exists():
            output.mkdir(parents=True, exist_ok=True)
            shutil.move(str(preserved_local), str(output / "local"))
        shutil.rmtree(preserve_root)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pstack", type=Path)
    parser.add_argument("--matt", type=Path)
    parser.add_argument("--taste", type=Path)
    parser.add_argument("--aw", type=Path)
    parser.add_argument("--stageshow", type=Path)
    parser.add_argument(
        "--refresh-metadata", action="store_true",
        help="Regenerate the Poteto digest and manifest for the existing skills tree.",
    )
    args = parser.parse_args()
    upstream_options = ("pstack", "matt", "taste", "aw", "stageshow")
    if args.refresh_metadata:
        if any(getattr(args, option) for option in upstream_options):
            parser.error("--refresh-metadata does not take upstream checkouts")
        curate_poteto_core(ROOT)
        write_skill_manifest(ROOT)
        return
    if any(getattr(args, option) is None for option in upstream_options):
        parser.error("a full build requires --pstack, --matt, --taste, --aw, and --stageshow")
    build(
        args.pstack.resolve(),
        args.matt.resolve(),
        args.taste.resolve(),
        args.aw.resolve(),
        args.stageshow.resolve(),
    )


if __name__ == "__main__":
    main()
