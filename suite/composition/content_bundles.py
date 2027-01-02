"""Rebuilding the content bundles at migrate when the ones on disk are missing or of another version.

Each editor's Node bundles (`suite/<app>/content/dist/{checker,converter}.cjs`) are gitignored build output. `bench
build` makes them with the rest of the app (scripts/build-all.mjs), but an update that installs prebuilt assets
instead copies only the web assets, so a git pull can leave bundles built from older code. A Sheets converter of
another apply version then stops every saved copy and every convert to the new sync. Before each migrate this asks
every bundle its version and, when one is wrong or missing, runs `pnpm run build:content` (scripts/build-content.mjs,
the content builds of `bench build`). It never fails the migrate: what it can't fix goes to the Error Log.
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
INSTALL_TIMEOUT_S = 15 * 60
BUILD_TIMEOUT_S = 30 * 60
NOT_REBUILT = "Suite: the content bundles are out of date and could not be rebuilt"


class RebuildFailed(Exception):
    """A step of the rebuild failed, or the bundles it made are still not of this code's version."""


def heal() -> None:
    """Rebuild every content bundle when one is missing or of another version; print what it did; never raises."""
    node_path = checker.usable_node(convert.NODE_MIN)
    if node_path is None:
        return

    try:
        stale = out_of_date()
        if not stale:
            return

        print(f"Rebuilding the content bundles; out of date: {', '.join(stale)}")
        rebuild(node_path)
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

    if not node.is_current():
        stale.append("sheets converter apply version")
    return stale


def is_ready(bundle: Path, version: str) -> bool:
    """Whether `bundle` runs and answers converter `version`."""
    try:
        return convert.bundle_ready(bundle, version)
    except checker.CheckerFailed:
        return False


def rebuild(node_path: str) -> None:
    """Install the app's JS dependencies from its lockfile, then build every checker and converter bundle."""
    path = os.pathsep.join(
        [str(Path(node_path).parent), str(Path.home() / ".local" / "bin"), os.environ.get("PATH", "")]
    )
    pnpm = shutil.which("pnpm", path=path)
    if not pnpm:
        raise RebuildFailed(f"pnpm is not on PATH or in {Path.home() / '.local' / 'bin'}")

    env = {**os.environ, "PATH": path, "CI": "true"}
    run(
        [
            pnpm,
            "install",
            "--frozen-lockfile",
            "--filter",
            "!@suite/e2e",
            "--config.confirmModulesPurge=false",
        ],
        env,
        INSTALL_TIMEOUT_S,
    )
    run([pnpm, "run", "build:content"], env, BUILD_TIMEOUT_S)


def run(command: list[str], env: dict[str, str], timeout_s: int) -> None:
    """Run one step in the app's folder; raise RebuildFailed naming the step and its last error line when it fails."""
    step = " ".join(command[1:])
    try:
        subprocess.run(command, cwd=APP_ROOT, env=env, timeout=timeout_s, check=True, capture_output=True)
    except subprocess.CalledProcessError as error:
        output = b"\n".join(part for part in (error.stdout, error.stderr) if part).decode(errors="replace")
        tail = "\n".join(output.strip().splitlines()[-20:])
        raise RebuildFailed(f"{step} exited {error.returncode}:\n{tail}") from error
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RebuildFailed(f"{step}: {type(error).__name__}") from error
