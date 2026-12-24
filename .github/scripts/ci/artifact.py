"""Pass files between the jobs of a run while they run.

artifact.py get <name> <directory>  waits for an artifact that another job is still producing, and unpacks it
artifact.py put <name> <file>       leaves one for the others

It comes over several connections, as one is slow between our runners and GitHub's storage.
"""

import base64
import hashlib
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

PARTS = 8
WAIT = 180


def run_ids(token: str) -> dict[str, str]:
    """Read which run and job this is from the token's scope."""
    payload = token.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    scope = next(scope for scope in claims["scp"].split() if scope.startswith("Actions.Results:"))
    _, run, job = scope.split(":")
    return {"workflow_run_backend_id": run, "workflow_job_run_backend_id": job}


def call(method: str, body: dict) -> dict:
    """Call GitHub's artifact service, riding out its failures."""
    url = f"{os.environ['RESULTS_URL']}twirp/github.actions.results.api.v1.ArtifactService/{method}"
    headers = {"Authorization": f"Bearer {os.environ['RESULTS_TOKEN']}", "Content-Type": "application/json"}
    request = urllib.request.Request(url, json.dumps(body).encode(), headers)
    for attempt in range(6):
        try:
            with urllib.request.urlopen(request, timeout=20) as answer:
                return json.load(answer)
        except (urllib.error.URLError, TimeoutError):
            time.sleep(0.5 * 2**attempt)
    raise RuntimeError(f"{method} keeps failing")


def wait_for(name: str) -> str:
    """Return the storage URL of the artifact once it exists."""
    ids = run_ids(os.environ["RESULTS_TOKEN"])
    deadline = time.monotonic() + WAIT
    while time.monotonic() < deadline:
        if found := call("ListArtifacts", {**ids, "name_filter": name}).get("artifacts"):
            owner = {key: found[0][key] for key in ids}
            return call("GetSignedArtifactURL", {**owner, "name": name})["signed_url"]
        time.sleep(1)
    raise TimeoutError(f"No artifact {name} after {WAIT}s")


def fetch(url: str) -> bytes:
    """Read the file at `url`, a range per connection."""

    def part(first: int, last: int) -> tuple[bytes, str]:
        request = urllib.request.Request(url, headers={"Range": f"bytes={first}-{last}"})
        with urllib.request.urlopen(request, timeout=60) as answer:
            return answer.read(), answer.headers["Content-Range"]

    _, content_range = part(0, 0)
    size = int(content_range.rpartition("/")[2])
    step = size // PARTS + 1
    with ThreadPoolExecutor(PARTS) as pool:
        return b"".join(
            pool.map(lambda first: part(first, min(first + step, size) - 1)[0], range(0, size, step))
        )


def put(name: str, file: Path) -> None:
    """Upload `file` as an artifact."""
    ids = run_ids(os.environ["RESULTS_TOKEN"])
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        archive.write(file, file.name)
    data = packed.getvalue()
    url = call("CreateArtifact", {**ids, "name": name, "version": 4})["signed_upload_url"]
    request = urllib.request.Request(url, data, {"x-ms-blob-type": "BlockBlob"}, method="PUT")
    with urllib.request.urlopen(request, timeout=60):
        pass
    digest = f"sha256:{hashlib.sha256(data).hexdigest()}"
    call("FinalizeArtifact", {**ids, "name": name, "size": str(len(data)), "hash": digest})


def get(name: str, directory: str) -> None:
    """Unpack an artifact into `directory` once it exists."""
    started = time.monotonic()
    url = wait_for(name)
    print(f"{name} ready after {time.monotonic() - started:.1f}s")
    data = fetch(url)
    zipfile.ZipFile(io.BytesIO(data)).extractall(directory)
    print(f"{name} downloaded, {len(data) >> 20} MB, after {time.monotonic() - started:.1f}s")


command, name, path = sys.argv[1:]
if command == "put":
    put(name, Path(path))
else:
    get(name, path)
