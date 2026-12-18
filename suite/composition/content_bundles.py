"""Rebuilding the content bundles at migrate when the ones on disk are missing or of another version.

Each editor's Node bundles (`suite/<app>/content/dist/{checker,converter}.cjs`) are gitignored build output. `bench
build` makes them with the rest of the app (scripts/build-all.mjs), but an update that installs prebuilt assets
instead copies only the web assets, so a git pull can leave bundles built from older code. A Sheets converter of
another apply version then stops every saved copy and every convert to the new sync. Before each migrate this asks
every bundle its version and, when one is wrong or missing, runs the same builds as scripts/build-all.mjs. It never
fails the migrate: what it can't fix goes to the Error Log.
"""

import os
import shutil
import subprocess
from pathlib import Path

import frappe

import suite
from suite.content import checker, convert
from suite.content.editors import editors

APP_ROOT = Path(suite.__file__).resolve().parents[1]
CONFIGS = (
    "vite.checker.config.ts",
    "vite.sheets-checker.config.ts",
    "vite.slides-checker.config.ts",
    "vite.draw-checker.config.ts",
)
INSTALL_TIMEOUT_S = 15 * 60
BUILD_TIMEOUT_S = 10 * 60
NOT_REBUILT = "Suite: the content bundles are out of date and could not be rebuilt"


class RebuildFailed(Exception):
    """A step of the rebuild failed, or the bundles it made are still not of this code's version."""


def heal() -> None:
    """Rebuild every content bundle when one is missing or of another version; print what it did; never raises."""
    if checker.usable_node(convert.NODE_MIN) is None:
        return

    try:
        stale = out_of_date()
        if not stale:
            return

        print(f"Rebuilding the content bundles; out of date: {', '.join(stale)}")
        rebuild()
        still = out_of_date()
        if still:
            raise RebuildFailed(f"still out of date after the rebuild: {', '.join(still)}")

        print("Rebuilt the content bundles.")
    except Exception as error:
        print(f"{NOT_REBUILT}: {error}")
        try:
            frappe.log_error(title=NOT_REBUILT)
        except Exception:
            print("Couldn't write that to the Error Log.")


def out_of_date() -> list[str]:
    """Name each bundle that is missing or answers a version other than this code's."""
    from suite.sheets.sync import node

    stale = []
    for app, spec in editors().items():
        if not spec.checker_build.is_file():
            stale.append(f"{app} checker")
        if spec.conversion and not is_ready(spec.conversion.build, spec.conversion.version):
            stale.append(f"{app} converter")

    if "sheets converter" not in stale and not node.is_current():
        stale.append("sheets converter")
    return stale


def is_ready(bundle: Path, version: str) -> bool:
    """Whether `bundle` runs and answers converter `version`."""
    try:
        return convert.bundle_ready(bundle, version)
    except checker.CheckerFailed:
        return False


def rebuild() -> None:
    """Install the app's JS dependencies from its lockfile, then build every checker and converter bundle."""
    pnpm = pnpm_path()
    run([pnpm, "install", "--frozen-lockfile", "--config.confirmModulesPurge=false"], INSTALL_TIMEOUT_S)
    for config in CONFIGS:
        for mode in ((), ("--mode", "converter")):
            run([pnpm, "exec", "vite", "build", "--config", config, *mode], BUILD_TIMEOUT_S)


def pnpm_path() -> str:
    """Answer pnpm on PATH, or where Pilot and bench put it, ~/.local/bin."""
    local = Path.home() / ".local" / "bin" / "pnpm"
    found = shutil.which("pnpm") or (str(local) if local.is_file() else None)
    if not found:
        raise RebuildFailed(f"pnpm is not on PATH or in {local.parent}")
    return found


def run(command: list[str], timeout_s: int) -> None:
    """Run one step in the app's folder with the usable Node first on PATH; raise RebuildFailed when it fails."""
    node_path = checker.usable_node(convert.NODE_MIN)
    path = os.pathsep.join(
        [str(Path(node_path).parent), str(Path.home() / ".local" / "bin"), os.environ.get("PATH", "")]
    )
    try:
        subprocess.run(
            command,
            cwd=APP_ROOT,
            env={**os.environ, "PATH": path, "CI": "true"},
            timeout=timeout_s,
            check=True,
            capture_output=True,
        )
    except subprocess.CalledProcessError as error:
        last_line = error.stderr.decode(errors="replace").strip().rsplit("\n", 1)[-1]
        raise RebuildFailed(
            f"{' '.join(command[1:4])} exited {error.returncode}: {last_line[-300:]}"
        ) from error
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RebuildFailed(f"{' '.join(command[1:4])}: {type(error).__name__}") from error
