#!/usr/bin/env python3
"""Regression tests for the deterministic hstack upstream skill builder."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
builder_spec = importlib.util.spec_from_file_location(
    "build_skills", Path(__file__).resolve().with_name("build-skills.py")
)
assert builder_spec is not None and builder_spec.loader is not None
build_skills = importlib.util.module_from_spec(builder_spec)
sys.modules[builder_spec.name] = build_skills
builder_spec.loader.exec_module(build_skills)


PSTACK_COMMIT = "a" * 40
MATT_COMMIT = "b" * 40
TASTE_COMMIT = "c" * 40
AW_COMMIT = "d" * 40
STAGESHOW_COMMIT = build_skills.STAGESHOW_PATCH_BASE_COMMIT
GUIDES = [
    "01-setup.md",
    "02-poteto-mode.md",
    "06-verify-and-ship.md",
    "07-overnight.md",
    "08-principles.md",
    "09-make-it-yours.md",
    "10-recipes-and-pitfalls.md",
]


def write(path: Path, contents: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(contents, encoding="utf-8")


def file_snapshot(root: Path) -> dict[str, str]:
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_file():
            result[str(path.relative_to(root))] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def make_fixture(root: Path) -> tuple[Path, Path, Path, Path, Path]:
    pstack = root / "pstack"
    matt = root / "matt"
    taste = root / "taste"
    aw = root / "aw-source"
    stageshow = root / "benjitaylor-skills"
    write(pstack / "LICENSE", "pstack license\n")
    write(matt / "LICENSE", "matt license\n")
    write(taste / "LICENSE", "taste license\n")
    write(taste / "skills/taste-skill/SKILL.md", "---\nname: design-taste-frontend\n---\n")
    write(aw / "LICENSE", "aw license\n")
    write(aw / "SKILL.md", "---\nname: aw\n---\n# AW v5\n")
    write(aw / "agents/openai.yaml", 'interface:\n  display_name: "AW v5"\n')
    write(aw / ".git/config", "private repository metadata\n")
    write(pstack / "README.md", "# pstack\n")
    write(stageshow / "stageshow/LICENSE", "stageshow license\n")
    write(stageshow / "stageshow/NOTICE.md", "# Notices\n\nThird-party notices.\n")
    write(
        stageshow / "stageshow/SKILL.md",
        "---\nname: stageshow\n---\n# Stageshow\n",
    )
    write(stageshow / "stageshow/kit/index.ts", "export const kit = true;\n")
    write(
        stageshow / "stageshow/examples/hero/index.tsx",
        "export default function Hero() { return null; }\n",
    )
    # Recover the exact pinned upstream original from the reviewed one-line overlay.
    bundled_film = (Path(__file__).resolve().parents[1] / "skills/stageshow/scripts/film.mjs").read_bytes()
    assert bundled_film.count(build_skills.STAGESHOW_GATE_FIXED) == 1
    original_film = bundled_film.replace(build_skills.STAGESHOW_GATE_FIXED, build_skills.STAGESHOW_GATE_ORIGINAL)
    write(stageshow / "stageshow/scripts/film.mjs", original_film.decode("utf-8"))
    write(
        stageshow / "stageshow/references/teaching.md",
        "# Teaching\n\nNo trailing newline.",
    )
    write(
        stageshow / "stageshow/kit/brands/LICENSE-SVGL.txt",
        "nested third-party license\n",
    )

    links = ["[README](../../README.md)", "[Claude Code adapter](../../docs/harness/claude-code.md)"]
    links.extend(f"[guide {name}](../../docs/guide/{name})" for name in GUIDES)
    help_text = (
        "---\nname: poteto-help\ndescription: test\n---\n"
        "The links here point into the installed plugin, which the user may not "
        "be able to open, so give the user the file's public copy: "
        "`https://github.com/cursor/plugins/blob/main/pstack/` followed by its path.\n"
        + " ".join(links)
        + "\n[`/teach`](../teach/SKILL.md)\nUse `/teach` for this pstack skill.\n"
    )
    write(pstack / "skills/poteto-help/SKILL.md", help_text)
    write(
        pstack / "skills/poteto-help/references/prompting.md",
        "Ask `/teach` to explain the implementation.\n",
    )
    write(
        pstack / "skills/poteto-help/references/recipes.md",
        "Try `/teach me why`.\n",
    )
    for guide in GUIDES:
        write(pstack / "docs/guide" / guide, f"# {guide}\n")
    write(pstack / "docs/harness/claude-code.md", "# Claude Code adapter\n")

    write(
        pstack / "skills/teach/SKILL.md",
        "---\nname: teach\ndescription: Explain code.\n---\n",
    )
    write(pstack / "skills/tdd/SKILL.md", "---\nname: pstack-tdd\n---\n")
    write(
        matt / "skills/engineering/ask-matt/SKILL.md",
        "---\nname: ask-matt\n---\nIts post-mortem hands off to "
        "**`/improve-codebase-architecture`** when the real finding is that "
        "there's no good seam to lock the bug down.\n",
    )
    write(matt / "skills/engineering/tdd/SKILL.md", "---\nname: matt-tdd\n---\n")
    write(
        matt / "skills/engineering/code-review/SKILL.md",
        "---\nname: code-review\ndescription: Two-axis review.\n---\nReview the diff.\n",
    )
    write(
        matt / "skills/engineering/retro/SKILL.md",
        "---\nname: retro\ndescription: Session retrospective.\n---\nLook back.\n",
    )
    write(
        matt / "skills/engineering/implement/SKILL.md",
        "---\nname: implement\n---\nOnce done, call the Skill tool with \"code-review\" to review.\n",
    )
    write(
        matt / "skills/productivity/teach/SKILL.md",
        "---\nname: teach\ndescription: Teach over time.\n---\nCall `/teach`.\n",
    )
    write(root / "curation/setup-hstack.md", "---\nname: setup-hstack\n---\n")
    write(root / "curation/animatic/SKILL.md", "---\nname: animatic\n---\n")
    write(root / "curation/animatic/scripts/build-media.mjs", "// curated renderer\n")
    write(
        pstack / "skills/poteto-mode/SKILL.md",
        "---\nname: poteto-mode\ndisable-model-invocation: true\n---\nUse `code-review`.\n\n",
    )
    write(matt / "skills/in-progress/experiment/SKILL.md", "---\nname: experiment\n---\n")
    write(
        root / "curation/poteto-core-rules.md",
        (Path(__file__).resolve().parents[1] / "curation/poteto-core-rules.md").read_text(),
    )
    write(root / "curation/tdd.md", "---\nname: tdd\n---\n")
    (root / "curation/sources").mkdir(parents=True)
    return pstack, matt, taste, aw, stageshow


class BuildSkillsTest(unittest.TestCase):
    def test_rejects_poteto_digest_outside_size_budget(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            digest_source = root / "curation/poteto-core-rules.md"
            for digest in ("too short", "word " * 501, "oversized " * 400):
                with self.subTest(characters=len(digest)):
                    write(digest_source, digest)
                    with self.assertRaisesRegex(SystemExit, "at most 3200 characters"):
                        build_skills.curate_poteto_core(root)

    def test_curates_pstack_help_links_and_is_repeatable(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            pstack, matt, taste, aw, stageshow = make_fixture(root)
            custom = root / "skills/local/custom/SKILL.md"
            write(custom, "---\nname: custom\n---\n")

            with (
                mock.patch.object(build_skills, "ROOT", root),
                mock.patch.object(
                    build_skills,
                    "git_commit",
                    side_effect=[
                        PSTACK_COMMIT,
                        MATT_COMMIT,
                        TASTE_COMMIT,
                        AW_COMMIT,
                        STAGESHOW_COMMIT,
                    ]
                    * 2,
                ),
            ):
                build_skills.build(pstack, matt, taste, aw, stageshow)
                first = file_snapshot(root)
                build_skills.build(pstack, matt, taste, aw, stageshow)
                second = file_snapshot(root)

            self.assertEqual(first, second)
            poteto = root / "skills/poteto-mode"
            digest = (poteto / "poteto-core.md").read_text(encoding="utf-8")
            self.assertEqual(
                (poteto / "SKILL.md").read_bytes(),
                (pstack / "skills/poteto-mode/SKILL.md").read_bytes(),
            )
            self.assertEqual(digest, (root / "curation/poteto-core-rules.md").read_text())
            self.assertLessEqual(len(digest), 3200)
            self.assertGreaterEqual(len(digest.split()), 300)
            self.assertLessEqual(len(digest.split()), 500)
            self.assertTrue((root / "skills/in-progress/experiment/SKILL.md").is_file())
            manifest = json.loads((root / "skills-manifest.json").read_text())
            entries = {entry["name"]: entry for entry in manifest["skills"]}
            self.assertEqual(entries["experiment"], {
                "name": "experiment", "path": "skills/in-progress/experiment", "tier": "experimental",
            })
            self.assertEqual(entries["poteto-mode"]["tier"], "core")
            self.assertEqual(entries["animatic"]["tier"], "core")
            self.assertEqual(entries["custom"]["tier"], "core")
            self.assertEqual(len(entries), json.loads((root / "UPSTREAMS.lock.json").read_text())["skill_count"])
            self.assertFalse((root / "skills/in-progress/animatic").exists())
            self.assertTrue((root / "skills/animatic/scripts/build-media.mjs").is_file())
            help_file = root / "skills/poteto-help/SKILL.md"
            text = help_file.read_text(encoding="utf-8")
            source_base = f"https://github.com/backnotprop/pstack/blob/{PSTACK_COMMIT}/"
            self.assertIn(f"public pstack source at `{source_base}`", text)
            self.assertIn(f"]({source_base}README.md)", text)
            self.assertIn(f"]({source_base}docs/harness/claude-code.md)", text)
            for guide in GUIDES:
                self.assertIn(f"]({source_base}docs/guide/{guide})", text)
            self.assertNotIn("../../docs/guide/", text)
            self.assertNotIn("../../docs/harness/", text)
            self.assertNotIn("../../README.md", text)
            self.assertIn("[`/teach-code`](../teach-code/SKILL.md)", text)
            self.assertNotRegex(text, r"(?<![\w-])/teach(?![\w-])")

            for path in (root / "skills/poteto-help").rglob("*.md"):
                reference = path.read_text(encoding="utf-8")
                self.assertNotRegex(reference, r"(?<![\w-])/teach(?![\w-])")

            self.assertEqual(
                (root / "skills/teach-code/SKILL.md").read_text(encoding="utf-8").splitlines()[1],
                "name: teach-code",
            )
            matt_teach = root / "skills/productivity/teach/SKILL.md"
            self.assertTrue(matt_teach.is_file())
            self.assertIn("name: teach", matt_teach.read_text(encoding="utf-8"))
            self.assertIn("/teach`", matt_teach.read_text(encoding="utf-8"))
            self.assertTrue(custom.is_file())
            self.assertEqual((root / "LICENSES/pstack-MIT.txt").read_text(), "pstack license\n")
            self.assertEqual((root / "LICENSES/matt-pocock-skills-MIT.txt").read_text(), "matt license\n")
            self.assertEqual((root / "LICENSES/taste-skill-MIT.txt").read_text(), "taste license\n")
            self.assertEqual((root / "LICENSES/automatic-workflow-MIT.txt").read_text(), "aw license\n")
            self.assertEqual((root / "LICENSES/stageshow-MIT.txt").read_text(), "stageshow license\n")
            self.assertIn("name: design-taste-frontend", (root / "skills/taste-skill/SKILL.md").read_text())
            self.assertEqual((root / "skills/aw/agents/openai.yaml").read_bytes(), (aw / "agents/openai.yaml").read_bytes())
            self.assertFalse((root / "skills/aw/.git").exists())
            generated_stageshow = root / "skills/stageshow"
            # Exactly one reviewed local overlay: all other upstream files stay byte-identical.
            actual = file_snapshot(generated_stageshow)
            original = file_snapshot(stageshow / "stageshow")
            self.assertEqual(set(actual), set(original))
            self.assertEqual(
                {path: sha for path, sha in actual.items() if path != "scripts/film.mjs"},
                {path: sha for path, sha in original.items() if path != "scripts/film.mjs"},
            )
            film = (generated_stageshow / "scripts/film.mjs").read_bytes()
            self.assertEqual(film.count(build_skills.STAGESHOW_GATE_FIXED), 1)
            self.assertEqual(
                film.replace(build_skills.STAGESHOW_GATE_FIXED, build_skills.STAGESHOW_GATE_ORIGINAL),
                (stageshow / "stageshow/scripts/film.mjs").read_bytes(),
            )
            self.assertEqual(
                (generated_stageshow / "references/teaching.md").read_bytes(),
                (stageshow / "stageshow/references/teaching.md").read_bytes(),
            )
            for relative in [
                "LICENSE",
                "NOTICE.md",
                "kit/index.ts",
                "kit/brands/LICENSE-SVGL.txt",
                "examples/hero/index.tsx",
                "references/teaching.md",
                "scripts/film.mjs",
            ]:
                self.assertTrue((generated_stageshow / relative).is_file(), relative)
            lock = json.loads((root / "UPSTREAMS.lock.json").read_text())
            self.assertEqual({item["name"]: item["commit"] for item in lock["sources"]}, {
                "pstack": PSTACK_COMMIT, "matt-pocock-skills": MATT_COMMIT,
                "taste-skill": TASTE_COMMIT, "automatic-workflow": AW_COMMIT,
                "stageshow": STAGESHOW_COMMIT,
            })
            stageshow_source = next(
                item for item in lock["sources"] if item["name"] == "stageshow"
            )
            self.assertEqual(
                stageshow_source["repository"],
                "https://github.com/benjitaylor/skills",
            )
            self.assertEqual(stageshow_source["path"], "stageshow")

    def test_namespaces_names_that_shadow_a_host_builtin(self) -> None:
        """`code-review` exists in Hermes itself: the import is renamed, not duplicated."""
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            pstack, matt, taste, aw, stageshow = make_fixture(root)

            with (
                mock.patch.object(build_skills, "ROOT", root),
                mock.patch.object(
                    build_skills,
                    "git_commit",
                    side_effect=[
                        PSTACK_COMMIT,
                        MATT_COMMIT,
                        TASTE_COMMIT,
                        AW_COMMIT,
                        STAGESHOW_COMMIT,
                    ],
                ),
            ):
                build_skills.build(pstack, matt, taste, aw, stageshow)

            renamed = root / "skills/engineering/h-code-review/SKILL.md"
            self.assertTrue(renamed.is_file())
            self.assertFalse((root / "skills/engineering/code-review").exists())
            self.assertIn("name: h-code-review", renamed.read_text(encoding="utf-8"))
            retired = root / "skills/engineering/h-retro/SKILL.md"
            self.assertTrue(retired.is_file())
            self.assertIn("name: h-retro", retired.read_text(encoding="utf-8"))
            self.assertIn(
                'Skill tool with "h-code-review"',
                (root / "skills/engineering/implement/SKILL.md").read_text(encoding="utf-8"),
            )
            for stale in ("`code-review`", '"/code-review'):
                self.assertNotIn(stale, renamed.read_text(encoding="utf-8"))

    def test_collision_renames_are_repeatable(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            pstack, matt, taste, aw, stageshow = make_fixture(root)

            with (
                mock.patch.object(build_skills, "ROOT", root),
                mock.patch.object(
                    build_skills,
                    "git_commit",
                    side_effect=[
                        PSTACK_COMMIT,
                        MATT_COMMIT,
                        TASTE_COMMIT,
                        AW_COMMIT,
                        STAGESHOW_COMMIT,
                    ]
                    * 2,
                ),
            ):
                build_skills.build(pstack, matt, taste, aw, stageshow)
                first = file_snapshot(root)
                build_skills.build(pstack, matt, taste, aw, stageshow)
                second = file_snapshot(root)

            self.assertEqual(first, second)
            self.assertFalse((root / "skills/in-progress/animatic").exists())
            self.assertTrue((root / "skills/animatic/scripts/build-media.mjs").is_file())
            self.assertTrue((root / "skills/engineering/h-code-review/SKILL.md").is_file())

    def test_stage_gate_overlay_refuses_drift_or_new_upstream(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "film.mjs"
            path.write_text("unreviewed upstream content\\n", encoding="utf-8")
            with self.assertRaisesRegex(SystemExit, "differs from the reviewed upstream blob"):
                build_skills.patch_stageshow_gate(path, STAGESHOW_COMMIT)
            with self.assertRaisesRegex(SystemExit, "upstream commit changed"):
                build_skills.patch_stageshow_gate(path, "f" * 40)

    def test_pstack_help_rejects_missing_upstream_document(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            help_dir = root / "skills/poteto-help"
            write(
                help_dir / "SKILL.md",
                "The links here point into the installed plugin, which the user may not "
                "be able to open, so give the user the file's public copy: "
                "`https://github.com/cursor/plugins/blob/main/pstack/` followed by its path. "
                "[missing](../../docs/harness/missing.md)\n",
            )
            write(root / "skills/teach-code/SKILL.md", "teach\n")
            pstack = root / "pstack"
            pstack.mkdir()

            with self.assertRaisesRegex(SystemExit, "missing upstream file: docs/harness/missing.md"):
                build_skills.curate_pstack_help(help_dir, pstack, PSTACK_COMMIT)

    def test_pstack_help_preserves_fragments_on_pinned_document_links(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            help_dir = root / "skills/poteto-help"
            write(
                help_dir / "SKILL.md",
                "The links here point into the installed plugin, which the user may not "
                "be able to open, so give the user the file's public copy: "
                "`https://github.com/cursor/plugins/blob/main/pstack/` followed by its path. "
                "[Claude Code adapter](../../docs/harness/claude-code.md#installation) "
                "[`/teach`](../teach/SKILL.md)\n",
            )
            write(root / "skills/teach-code/SKILL.md", "teach\n")
            pstack = root / "pstack"
            write(pstack / "docs/harness/claude-code.md", "# Claude Code adapter\n")

            build_skills.curate_pstack_help(help_dir, pstack, PSTACK_COMMIT)
            text = (help_dir / "SKILL.md").read_text(encoding="utf-8")
            self.assertIn(
                f"](https://github.com/backnotprop/pstack/blob/{PSTACK_COMMIT}/docs/harness/claude-code.md#installation)",
                text,
            )


if __name__ == "__main__":
    unittest.main()
