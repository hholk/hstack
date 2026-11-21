#!/usr/bin/env python3
"""Exercise release-link migration in isolated host and catalog directories."""

from __future__ import annotations

import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


CLI = Path(__file__).with_name("sync-release-links.py")


class ReleaseLinksTest(unittest.TestCase):
    def setUp(self) -> None:
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.home = Path(workspace.name)
        self.releases = self.home / ".local/share/hstack-releases"
        self.old = self.make_release(
            "97b28fb", "aw", "engineering/ask-matt", "in-progress/experiment",
            "reverse-engineer-anything", "in-progress/software-factory",
        )
        self.new = self.make_release("abc1234", "aw", "engineering/ask-matt", "in-progress/experiment")
        self.current = self.releases / "current"
        self.codex = self.home / ".codex/skills"
        self.opencode = self.home / ".config/opencode/skills"
        self.catalog = self.home / "install/catalog/catalog.json"
        for directory in (self.codex, self.opencode, self.catalog.parent):
            directory.mkdir(parents=True)

    def make_release(self, name: str, *skills: str) -> Path:
        release = self.releases / name
        for skill in skills:
            file = release / "skills" / skill / "SKILL.md"
            file.parent.mkdir(parents=True)
            file.write_text(f"---\nname: {Path(skill).name}\n---\n{name}\n")
        return release

    def write_catalog(self, *items: dict) -> None:
        self.catalog.write_text(json.dumps({"version": 1, "updatedAt": "keep", "items": items}))
        self.catalog.chmod(0o600)

    @staticmethod
    def entry(name: str, path: Path, *, enabled: bool = True) -> dict:
        return {
            "id": name, "kind": "skill", "enabled": enabled, "title": f"Title for {name}",
            "source": {"type": "path", "path": str(path)},
        }

    def run_cli(self, *args: str, status: int = 0) -> dict:
        result = subprocess.run(
            [sys.executable, str(CLI), *args], text=True, capture_output=True,
            env={**os.environ, "HOME": str(self.home)}, check=False,
        )
        self.assertEqual(result.returncode, status, result.stderr + result.stdout)
        return json.loads(result.stdout)

    def test_doctor_reports_drift_without_touching_installation(self) -> None:
        self.current.symlink_to(self.old.name)
        aw = self.codex / "aw"
        aw.symlink_to(self.old / "skills/aw")
        broken = self.opencode / "ask-matt"
        broken.symlink_to(self.releases / "missing/skills/engineering/ask-matt")
        experiment = self.opencode / "experiment"
        experiment.symlink_to(self.current / "skills/in-progress/experiment")
        self.write_catalog(self.entry("aw", self.new / "skills/aw"))
        catalog_before = self.catalog.read_bytes()

        report = self.run_cli("--target-release", self.new.name, "--exclude-in-progress", status=1)

        self.assertTrue(report["drift"])
        self.assertTrue(report["current_mismatch"])
        self.assertEqual(report["release_counts"], {self.old.name: 2, self.new.name: 1, "missing": 1})
        self.assertEqual(report["broken_links"], [str(broken)])
        self.assertEqual(report["experimental_links"], [str(experiment)])
        self.assertEqual(report["catalog_mismatches"][0]["id"], "aw")
        self.assertEqual(report["errors"], [])
        self.assertEqual(aw.readlink(), self.old / "skills/aw")
        self.assertEqual(self.current.readlink(), Path(self.old.name))
        self.assertEqual(self.catalog.read_bytes(), catalog_before)

    def test_repairs_managed_sources_and_is_idempotent(self) -> None:
        self.current.symlink_to(self.old)
        aw = self.codex / "aw"
        aw.symlink_to(os.path.relpath(self.old / "skills/aw", self.codex))
        ask_matt = self.opencode / "ask-matt"
        ask_matt.symlink_to(self.releases / "missing/skills/engineering/ask-matt")
        experiment = self.opencode / "experiment"
        experiment.symlink_to(self.old / "skills/in-progress/experiment")
        unrelated = self.codex / "unrelated"
        external = self.home / "other/hstack-releases/old/skills/unrelated"
        unrelated.symlink_to(external)
        local = self.opencode / "local"
        local.mkdir()
        (local / "SKILL.md").write_text("local content")
        unrelated_entry = self.entry("unrelated", external)
        opaque_entry = {"id": "provider", "source": {"type": "url", "path": str(self.old / "skills/aw")}}
        self.write_catalog(
            self.entry("aw", self.old / "skills/aw"),
            self.entry("experiment", self.old / "skills/in-progress/experiment"),
            unrelated_entry, opaque_entry,
        )

        report = self.run_cli("--apply", "--target-release", str(self.new), "--exclude-in-progress")

        self.assertFalse(report["drift"])
        self.assertEqual(report["changes"], {"current": True, "host_links": 3, "catalog_entries": 2})
        self.assertEqual(self.current.readlink(), self.new)
        self.assertEqual(aw.readlink(), self.current / "skills/aw")
        self.assertIn(self.new.name, (aw / "SKILL.md").read_text())
        self.assertEqual(ask_matt.readlink(), self.current / "skills/engineering/ask-matt")
        self.assertTrue((ask_matt / "SKILL.md").is_file())
        self.assertFalse(experiment.is_symlink())
        self.assertEqual(unrelated.readlink(), external)
        self.assertEqual((local / "SKILL.md").read_text(), "local content")
        catalog = json.loads(self.catalog.read_text())
        self.assertEqual(catalog["updatedAt"], "keep")
        self.assertEqual(catalog["items"], [
            self.entry("aw", self.current / "skills/aw"),
            self.entry("experiment", self.current / "skills/in-progress/experiment", enabled=False),
            unrelated_entry,
            opaque_entry,
        ])
        self.assertEqual(stat.S_IMODE(self.catalog.stat().st_mode), 0o600)
        identity = [path.lstat().st_ino for path in (self.current, aw, ask_matt, self.catalog)]

        self.assertEqual(
            self.run_cli("--apply", "--exclude-in-progress")["changes"],
            {"current": False, "host_links": 0, "catalog_entries": 0},
        )
        self.assertEqual(identity, [path.lstat().st_ino for path in (self.current, aw, ask_matt, self.catalog)])
        self.assertFalse(any(self.home.rglob(".hstack-*")))

    def test_can_retain_experimental_skills(self) -> None:
        experiment = self.codex / "experiment"
        experiment.symlink_to(self.old / "skills/in-progress/experiment")
        self.write_catalog(self.entry("experiment", self.old / "skills/in-progress/experiment"))

        check = self.run_cli("--check", "--target-release", self.new.name, status=1)
        self.assertEqual(check["experimental_links"], [])
        self.assertFalse(self.current.exists())
        self.run_cli("--apply", "--target-release", self.new.name)
        self.assertEqual(experiment.readlink(), self.current / "skills/in-progress/experiment")
        self.assertTrue((experiment / "SKILL.md").is_file())
        self.assertTrue(json.loads(self.catalog.read_text())["items"][0]["enabled"])

    def test_unbundled_legacy_skill_blocks_default_rollout(self) -> None:
        self.current.symlink_to(self.old)
        source = self.old / "skills/reverse-engineer-anything"
        optional = self.codex / source.name
        optional.symlink_to(source)
        self.write_catalog(self.entry(source.name, source))
        catalog_before = self.catalog.read_bytes()

        for mode in ("--check", "--apply"):
            with self.subTest(mode=mode):
                report = self.run_cli(mode, "--target-release", self.new.name, status=1)
                self.assertEqual(report["errors"], [
                    f"Target release lacks {source.name} required by {optional}",
                    f"Target release lacks {source.name} required by catalog item {source.name}",
                ])
                self.assertEqual(report["preserved_unbundled"], [])
                self.assertEqual(self.current.readlink(), self.old)
                self.assertEqual(optional.readlink(), source)
                self.assertEqual(self.catalog.read_bytes(), catalog_before)

    def test_preserves_unbundled_legacy_skill_and_migrates_bundled_skills(self) -> None:
        self.current.symlink_to(self.old)
        source = self.old / "skills/reverse-engineer-anything"
        optional = self.codex / source.name
        optional_target = Path(os.path.relpath(source, self.codex))
        optional.symlink_to(optional_target)
        optional_inode = optional.lstat().st_ino
        aw = self.codex / "aw"
        aw.symlink_to(self.old / "skills/aw")
        optional_entry = self.entry(source.name, Path(os.path.relpath(source, self.catalog.parent)))
        self.write_catalog(self.entry("aw", self.old / "skills/aw"), optional_entry)

        with self.catalog.open() as old_catalog:
            old_document = json.load(old_catalog)
            report = self.run_cli("--apply", "--target-release", str(self.new), "--preserve-unbundled")
            old_catalog.seek(0)
            self.assertEqual(json.load(old_catalog), old_document)

        self.assertEqual(report["changes"], {"current": True, "host_links": 1, "catalog_entries": 1})
        self.assertEqual(report["preserved_unbundled"], [
            {"kind": "host_link", "path": str(optional), "source": str(source)},
            {"kind": "catalog_entry", "id": source.name, "path": optional_entry["source"]["path"]},
        ])
        self.assertEqual(report["errors"], [])
        self.assertEqual(self.current.readlink(), self.new)
        self.assertEqual(aw.readlink(), self.current / "skills/aw")
        self.assertEqual(optional.readlink(), optional_target)
        self.assertEqual(optional.lstat().st_ino, optional_inode)
        self.assertIn(self.old.name, (optional / "SKILL.md").read_text())
        self.assertEqual(json.loads(self.catalog.read_text()), {
            **old_document,
            "items": [self.entry("aw", self.current / "skills/aw"), optional_entry],
        })
        self.assertEqual(stat.S_IMODE(self.catalog.stat().st_mode), 0o600)
        self.assertEqual(
            self.run_cli("--check", "--preserve-unbundled")["preserved_unbundled"],
            report["preserved_unbundled"],
        )

    def test_excludes_unbundled_experimental_links_while_preserving_optional_skills(self) -> None:
        self.current.symlink_to(self.old)
        experiment = self.opencode / "software-factory"
        experiment.symlink_to(self.current / "skills/in-progress/software-factory")
        legacy_experiment = self.codex / experiment.name
        legacy_experiment.symlink_to(self.old / "skills/in-progress/software-factory")
        optional = self.codex / "reverse-engineer-anything"
        optional_source = self.old / f"skills/{optional.name}"
        optional.symlink_to(optional_source)
        self.write_catalog(self.entry(experiment.name, self.old / "skills/in-progress/software-factory"))

        report = self.run_cli(
            "--apply", "--target-release", self.new.name, "--exclude-in-progress", "--preserve-unbundled",
        )

        self.assertEqual(report["changes"], {"current": True, "host_links": 2, "catalog_entries": 1})
        self.assertFalse(experiment.is_symlink())
        self.assertFalse(legacy_experiment.is_symlink())
        self.assertFalse(json.loads(self.catalog.read_text())["items"][0]["enabled"])
        self.assertEqual(optional.readlink(), optional_source)
        self.assertEqual(report["preserved_unbundled"], [
            {"kind": "host_link", "path": str(optional), "source": str(optional_source)},
        ])

    def test_preservation_requires_the_legacy_skill_file(self) -> None:
        self.current.symlink_to(self.old)
        source = self.old / "skills/reverse-engineer-anything"
        (source / "SKILL.md").unlink()
        optional = self.codex / source.name
        optional.symlink_to(source)

        host_report = self.run_cli("--apply", "--target-release", self.new.name, "--preserve-unbundled", status=1)
        self.assertEqual(host_report["broken_links"], [str(optional)])
        self.assertEqual(host_report["preserved_unbundled"], [])
        self.assertEqual(self.current.readlink(), self.old)
        self.assertEqual(optional.readlink(), source)

        optional.unlink()
        self.write_catalog(self.entry(source.name, source))
        catalog_before = self.catalog.read_bytes()
        catalog_report = self.run_cli("--apply", "--target-release", self.new.name, "--preserve-unbundled", status=1)
        self.assertTrue(catalog_report["catalog_mismatches"][0]["broken"])
        self.assertEqual(catalog_report["preserved_unbundled"], [])
        self.assertEqual(self.current.readlink(), self.old)
        self.assertEqual(self.catalog.read_bytes(), catalog_before)

    def test_preflights_existing_current_links_before_switching_release(self) -> None:
        self.current.symlink_to(self.old)
        link = self.codex / "ask-matt"
        link.symlink_to(self.current / "skills/engineering/ask-matt")
        incomplete = self.make_release("f00ba42", "aw")

        report = self.run_cli("--apply", "--target-release", incomplete.name, "--preserve-unbundled", status=1)

        self.assertIn("Target release lacks engineering/ask-matt", report["errors"][0])
        self.assertEqual(self.current.readlink(), self.old)
        self.assertTrue((link / "SKILL.md").is_file())
        self.assertFalse(self.catalog.exists())

    def test_refuses_non_symlink_current_and_invalid_catalog(self) -> None:
        self.current.mkdir()
        self.catalog.write_text('{"items": "invalid"}')
        report = self.run_cli("--apply", "--target-release", self.new.name, status=1)

        self.assertIn("occupied by a non-symlink", report["errors"][0])
        self.assertIn("expected an object with an items array", report["errors"][1])
        self.assertFalse(self.current.is_symlink())
        self.assertEqual(self.catalog.read_text(), '{"items": "invalid"}')

    def test_accepts_overrides_and_absent_catalog(self) -> None:
        host = self.home / "custom skills"
        host.mkdir()
        inactive_host_link = self.codex / "aw"
        inactive_host_link.symlink_to(self.old / "skills/aw")
        custom_link = host / "aw"
        custom_link.symlink_to(self.old / "skills/aw")

        self.run_cli(
            "--apply", "--target-release", self.new.name, "--host-dir", str(host),
            "--releases-dir", str(self.releases), "--catalog", str(self.home / "missing.json"),
        )

        self.assertEqual(custom_link.readlink(), self.current / "skills/aw")
        self.assertEqual(inactive_host_link.readlink(), self.old / "skills/aw")
        self.assertFalse(self.catalog.exists())


if __name__ == "__main__":
    unittest.main()
