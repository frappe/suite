"""Copies the filters a Suite export carries into an account, as Vandelay reads no Sieve file.

Each ``.sieve`` file in a ``Filters`` folder of the upload becomes a Sieve script of the account,
turned off, so none changes how the account sorts its mail until the person turns it on. A script
the account already holds word for word is passed by, so an import run again adds none twice. A
name the account already uses, or Suite's own automation script's, gets ``(imported)`` after it.
"""

import os
from dataclasses import dataclass, field

import frappe

from suite.mail.account_import.records import Result

FOLDER = "Filters"
EXTENSION = ".sieve"
MAX_SCRIPT_BYTES = 1024**2
MAX_HELD = 1000


@dataclass
class Copied:
    """What became of the scripts found: copied, already held, and why each other one was not."""

    copied: int = 0
    skipped: int = 0
    failed: list[str] = field(default_factory=list)

    @property
    def result(self) -> Result:
        return Result(type="Sieve scripts", copied=self.copied, skipped=self.skipped, failed=len(self.failed))


def find_scripts(tree: str) -> list[str]:
    return sorted(
        os.path.join(folder, name)
        for folder, _folders, names in os.walk(tree)
        if os.path.basename(folder) == FOLDER
        for name in names
        if name.endswith(EXTENSION)
    )


def copy_scripts(account: str, tree: str) -> Copied | None:
    """Copies the scripts under ``tree`` into ``account``; None when there are none."""

    from suite.mail.doctype.sieve_script.sieve_script import SieveScript, _query_sieve_scripts

    paths = find_scripts(tree)
    if not paths:
        return None
    ids = _query_sieve_scripts(account, limit=MAX_HELD)["ids"]
    held = SieveScript._get_sieve_scripts(account, ids, download_content=True)
    names = {script["_name"] for script in held}
    contents = {script["content"] for script in held}
    copied = Copied()
    for path in paths:
        stem = os.path.basename(path).removesuffix(EXTENSION)
        try:
            content = read_script(path)
        except ValueError as refusal:
            copied.failed.append(f"{stem}: {refusal}")
            continue
        if content in contents:
            copied.skipped += 1
            continue
        name = get_free_name(stem, names)
        try:
            SieveScript._add_sieve_script(account, name, content, active=False)
        except frappe.ValidationError as refusal:
            frappe.clear_last_message()
            copied.failed.append(f"{stem}: {refusal}")
            continue
        names.add(name)
        contents.add(content)
        copied.copied += 1
    return copied


def read_script(path: str) -> str:
    if os.path.getsize(path) > MAX_SCRIPT_BYTES:
        raise ValueError("the script is over 1 MB")
    with open(path, "rb") as file:
        try:
            return file.read().decode("utf-8")
        except UnicodeDecodeError:
            raise ValueError("the script is not UTF-8 text") from None


def get_free_name(stem: str, names: set[str]) -> str:
    """``stem``, or ``stem (imported)``, numbered, when the account uses it or it is the name of
    Suite's own automation script, which Suite rebuilds from the account's folder settings."""

    from suite.mail.doctype.sieve_script.sieve_script import AUTOMATION_SCRIPT_NAME

    if stem not in names and stem != AUTOMATION_SCRIPT_NAME:
        return stem
    name, number = f"{stem} (imported)", 1
    while name in names:
        number += 1
        name = f"{stem} (imported {number})"
    return name
