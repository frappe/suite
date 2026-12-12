# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Suite's agent skills load in Frappe's MCP skill catalog and in Flow.

Both read `skills/<name>/SKILL.md` from the app's source root. A skill that breaks a rule
below is left out of the catalog, or stops a migrate, so an agent never sees it."""

import json
import re
import unittest
from pathlib import Path

import yaml

SKILLS = Path(__file__).parents[2] / "skills"
FRONTMATTER = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
NAME = re.compile(r"\Asuite(?:-[a-z0-9]+)+\Z")
MAX_FILE_BYTES = 256 * 1024
MAX_FILES = 512
LINK = re.compile(r"\]\(([^)#\s]*)(?:#([^)\s]*))?\)")
HEADING = re.compile(r"^#+ +(.+?) *$", re.M)


def skill_folders() -> list[Path]:
    return sorted(path for path in SKILLS.iterdir() if path.is_dir())


def local_links():
    for markdown in SKILLS.rglob("*.md"):
        links = [link for link in LINK.findall(markdown.read_text(encoding="utf-8")) if "://" not in link[0]]
        for target, anchor in links:
            yield markdown, (markdown.parent / (target or markdown.name)).resolve(), anchor


def anchors(markdown: Path) -> set[str]:
    headings = HEADING.findall(markdown.read_text(encoding="utf-8"))
    return {re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-") for heading in headings}


class SkillFolders(unittest.TestCase):
    def test_suite_ships_its_skills(self):
        self.assertEqual(
            [path.name for path in skill_folders()],
            ["suite-drive", "suite-sheets", "suite-slides", "suite-writer"],
        )

    def test_every_file_is_a_plain_visible_file_within_limits(self):
        for path in SKILLS.rglob("*"):
            with self.subTest(path=path.relative_to(SKILLS)):
                self.assertFalse(path.is_symlink(), "the loader refuses a symlink")
                self.assertFalse(
                    any(part.startswith(".") for part in path.relative_to(SKILLS).parts),
                    "the loader skips a hidden file",
                )

        for path in (path for path in SKILLS.rglob("*") if path.is_file()):
            with self.subTest(path=path.relative_to(SKILLS)):
                self.assertLessEqual(path.stat().st_size, MAX_FILE_BYTES, "Flow reads 256 KB a file")
                path.read_text(encoding="utf-8")

        for folder in skill_folders():
            self.assertLessEqual(sum(1 for path in folder.rglob("*") if path.is_file()), MAX_FILES)

    def test_every_skill_has_frontmatter_the_loader_accepts(self):
        for folder in skill_folders():
            with self.subTest(skill=folder.name):
                match = FRONTMATTER.match((folder / "SKILL.md").read_text(encoding="utf-8"))
                self.assertIsNotNone(match, "SKILL.md opens with YAML frontmatter")
                metadata = yaml.safe_load(match.group(1))
                self.assertEqual(metadata["name"], folder.name, "the name matches its folder")
                self.assertLessEqual(len(metadata["name"]), 64)
                self.assertRegex(
                    metadata["name"], NAME, "a suite- name never clashes with another app's skill"
                )
                self.assertIsInstance(metadata["description"], str)
                self.assertTrue(metadata["description"].strip())
                self.assertLessEqual(len(metadata["description"]), 1024)
                self.assertEqual(json.loads(json.dumps(metadata, allow_nan=False)), metadata)

    def test_frappes_own_loader_accepts_every_skill(self):
        try:
            from frappe.mcp.skill_files import SkillFiles
        except ImportError:
            self.skipTest("this Frappe serves no skills")

        files = SkillFiles(SKILLS)
        listed = sorted(path for path in files.paths() if path.name == "SKILL.md")
        self.assertEqual(listed, [Path(folder.name, "SKILL.md") for folder in skill_folders()])
        for path in listed:
            with self.subTest(skill=path.parent.name):
                files.frontmatter(path)

    def test_every_link_in_a_skill_reaches_a_file_in_it(self):
        links = list(local_links())
        self.assertTrue(links, "the link pattern finds no links")
        for markdown, resolved, _anchor in links:
            with self.subTest(file=markdown.relative_to(SKILLS), link=resolved.name):
                skill = SKILLS / markdown.relative_to(SKILLS).parts[0]
                self.assertTrue(resolved.is_file())
                self.assertTrue(
                    resolved.is_relative_to(skill.resolve()), "an installed skill holds only its folder"
                )

    def test_every_link_to_a_heading_finds_it(self):
        links = [link for link in local_links() if link[2]]
        self.assertTrue(links, "the link pattern finds no heading links")
        for markdown, resolved, anchor in links:
            with self.subTest(file=markdown.relative_to(SKILLS), link=f"{resolved.name}#{anchor}"):
                self.assertIn(anchor, anchors(resolved))
