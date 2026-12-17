#!/usr/bin/env python3
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

PART_BYTES = 4 * 1024 * 1024
MAX_IMPORT_BYTES = 40 * 1024 * 1024
TIMEOUT = 300
USAGE = "Usage: import-sheet.py <file.xlsx|file.csv> [folder node] [title]"


class Refused(Exception):
    def __init__(self, error):
        message = error.get("message") or "the API key or secret is wrong"
        super().__init__(f"{error.get('type')}: {message}")
        self.error = error


def stop(message, code=1):
    print(message, file=sys.stderr)
    sys.exit(code)


def header_value(variable, name):
    line = os.environ.get(variable, "")
    key, _, value = line.partition(":")
    return value.strip() if key.strip().lower() == name.lower() and value.strip() else None


def sign_in():
    site = os.environ.get("SITE", "").rstrip("/")
    key = os.environ.get("FRAPPE_API_KEY", "").strip()
    secret = os.environ.get("FRAPPE_API_SECRET", "").strip()
    token = f"token {key}:{secret}" if key and secret else header_value("AUTH", "Authorization")
    if not site:
        stop("Export SITE and AGENT as the suite-sheets agent guide sets them: export SITE AGENT")

    if not token:
        stop(
            "FRAPPE_API_KEY and FRAPPE_API_SECRET are empty. Ask the user to set them in their own terminal."
        )
    headers = {"Authorization": token, "Accept": "application/json"}
    agent = header_value("AGENT", "X-Frappe-Agent")
    if agent:
        headers["X-Frappe-Agent"] = agent
    return site, headers


def send(request):
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return json.load(response)["data"]
    except urllib.error.HTTPError as answer:
        try:
            errors = json.load(answer).get("errors") or []
        except ValueError:
            errors = []
        raise Refused(
            errors[0] if errors else {"type": f"HTTP {answer.code}", "message": answer.reason}
        ) from None
    except urllib.error.URLError as error:
        stop(f"Could not reach {request.full_url}: {error.reason}")


def call(method, route, body=None, params=None, raw=None):
    url = f"{SITE}/api/suite/drive/{route}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    headers = dict(HEADERS)
    if raw is not None:
        data = raw
        headers["Content-Type"] = "application/octet-stream"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    else:
        data = None
    return send(urllib.request.Request(url, data=data, method=method, headers=headers))


def open_upload(filename):
    body = {"parent_node": FOLDER, "filename": filename, "size": SIZE}
    try:
        return filename, call("POST", "uploads", body)
    except Refused as refused:
        free = refused.error.get("free_title")
        if refused.error.get("type") != "DriveConflict" or not free:
            raise
        return free, call("POST", "uploads", {**body, "filename": free})


def send_parts(upload_id):
    offset = 0
    with PATH.open("rb") as source:
        while offset < SIZE:
            source.seek(offset)
            answer = call(
                "PUT", f"uploads/{upload_id}/chunk", params={"offset": offset}, raw=source.read(PART_BYTES)
            )
            if answer["received"] <= offset:
                stop(f"The upload stopped at byte {offset}.")
            offset = answer["received"]


def send_direct(session):
    boundary = uuid.uuid4().hex
    parts = []
    for key, value in session["fields"].items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
        )
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{PATH.name}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n".encode()
    )
    parts.append(PATH.read_bytes())
    parts.append(f"\r\n--{boundary}--\r\n".encode())
    request = urllib.request.Request(
        session["url"],
        data=b"".join(parts),
        method="POST",
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT):
            pass
    except urllib.error.HTTPError as answer:
        stop(f"Storage refused the file: HTTP {answer.code} {answer.read()[:300]!r}")
    except urllib.error.URLError as error:
        stop(f"Could not reach storage: {error.reason}")


if not 2 <= len(sys.argv) <= 4:
    stop(USAGE, 2)
PATH = Path(sys.argv[1])
if not PATH.is_file():
    stop(f"No such file: {PATH}")
if PATH.suffix.lower() not in (".xlsx", ".csv"):
    stop("Only .xlsx and .csv files import. Save the file as .xlsx first.")
SIZE = PATH.stat().st_size
if SIZE > MAX_IMPORT_BYTES:
    stop("A spreadsheet file can be up to 40 MB.")
SITE, HEADERS = sign_in()

try:
    FOLDER = (sys.argv[2] if len(sys.argv) > 2 else "").strip() or call("GET", "roots")["personal"]["node"]
    filename, session = open_upload(PATH.name)
    if session.get("mode") == "direct":
        send_direct(session)
    else:
        send_parts(session["upload_id"])
    file_node = call(
        "POST", f"uploads/{session['upload_id']}/finish", {"parent_node": FOLDER, "title": filename}
    )["name"]
    sheet = call(
        "POST",
        "nodes",
        {
            "parent_node": FOLDER,
            "kind": "document",
            "content_doctype": "Sheet",
            "title": (sys.argv[3] if len(sys.argv) > 3 else "").strip() or PATH.stem,
            "from_node": file_node,
            "deduplicate_title": True,
        },
    )
except Refused as refused:
    stop(str(refused))

print(
    json.dumps(
        {
            "node": sheet["name"],
            "title": sheet["title"],
            "link": f"{SITE}/d/{sheet['name']}",
            "file_node": file_node,
        }
    )
)
print(
    "The spreadsheet converts in a few seconds. Until then a read answers WriteBusy: read again.",
    file=sys.stderr,
)
