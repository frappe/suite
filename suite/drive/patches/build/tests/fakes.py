"""In-memory doubles for Build's storage, files and bucket.

Where they copy a real constraint they copy it exactly: a body is read once
and cannot be rewound, and `copy_object` refuses a source above 5 GB the way
S3 does.
"""

import hashlib
from types import SimpleNamespace


from suite.drive.patches.build.copy_ledger import CopyLedger
from suite.drive.patches.build.environment import BuildEnvironment, LegacyS3Config
from suite.drive.patches.build.legacy import S3_URL_PREFIX, get_s3_url
from suite.drive.patches.build.ports import (
    BotoBucket,
    ClaimedBlob,
    LegacyRow,
)
from suite.drive.patches.build.state import BuildState

S3_COPY_OBJECT_MAX_BYTES = 5_368_709_120

KEY_PREFIX = "5e1f0c3a9b7d/"


class FakeStorage:
    """`StorageGateway` over dictionaries."""

    def __init__(
        self,
        *,
        enabled=True,
        driver="s3",
        config=None,
        backfill=None,
        missing_local=(),
        key_prefix=KEY_PREFIX,
    ):
        self._enabled = enabled
        self._missing_local = set(missing_local)
        self._key_prefix = key_prefix
        self._driver = driver
        self._config = config if config is not None else {"bucket": "drive-bucket"}
        self._backfill = backfill if backfill is not None else {"linked": 0, "blobs_created": 0}
        self.blobs = {}
        self.backfill_calls = []

    def enabled(self):
        return self._enabled

    def driver_name(self):
        return self._driver

    def driver_config(self):
        return dict(self._config)

    def key_prefix(self):
        return self._key_prefix

    def run_backfill(self, batch_size):
        self.backfill_calls.append(batch_size)
        return self._backfill

    def has_local_file(self, file_url):
        return file_url not in self._missing_local

    def add_blob(self, name, *, key, checksum, status="Ready", driver="s3", is_private=1):
        """A blob row that some other writer left behind."""
        self.blobs[name] = {
            "key": key,
            "checksum": checksum,
            "file_size": 0,
            "mime_type": "application/octet-stream",
            "driver": driver,
            "is_private": is_private,
            "status": status,
        }
        return self

    def claim_blob(self, checksum):
        for name, blob in self.blobs.items():
            if (blob["checksum"], blob["driver"], blob["is_private"], blob["status"]) == (
                checksum,
                "s3",
                1,
                "Ready",
            ):
                return ClaimedBlob(name, blob["key"])
        return None

    def insert_blob(self, *, name, key, checksum, size, mime_type):
        if name in self.blobs:
            raise ValueError(f"File Blob {name} already exists")
        self.blobs[name] = {
            "key": key,
            "checksum": checksum,
            "file_size": size,
            "mime_type": mime_type,
            "driver": "s3",
            "is_private": 1,
            "status": "Ready",
        }
        return name


class FakeFiles:
    """`LegacyFiles` over a list of rows, committed into a snapshot."""

    def __init__(self, rows=()):
        self.rows = {row["name"]: {"file_type": None, **row} for row in rows}
        self.committed = {name: dict(row) for name, row in self.rows.items()}
        self.commits = 0

    @classmethod
    def with_s3_files(cls, *specs):
        """`(name, object_key, file_name)` triples as legacy S3 File rows."""
        return cls(
            [
                {"name": name, "file_url": get_s3_url(key), "file_name": file_name, "blob": None}
                for name, key, file_name in specs
            ]
        )

    def add(
        self,
        name,
        file_url,
        file_name=None,
        blob=None,
        file_type=None,
        *,
        status=None,
        file_size=None,
        attached_to_doctype=None,
    ):
        self.rows[name] = {
            "name": name,
            "file_url": file_url,
            "file_name": file_name,
            "blob": blob,
            "file_type": file_type,
            "status": status,
            "file_size": file_size,
            "attached_to_doctype": attached_to_doctype,
        }
        self.committed[name] = dict(self.rows[name])
        return self

    def s3_rows_without_blob(self, after, limit):
        return self._page(after, limit, lambda row: row["file_url"].startswith(S3_URL_PREFIX))

    def rows_outside(self, prefixes, after, limit):
        return self._page(after, limit, lambda row: not row["file_url"].startswith(tuple(prefixes)))

    def _page(self, after, limit, matches):
        found = [
            LegacyRow(
                row["name"],
                row["file_url"],
                row["file_name"],
                row.get("file_type"),
                status=row.get("status"),
                file_size=row.get("file_size"),
                attached_to_doctype=row.get("attached_to_doctype"),
            )
            for name, row in sorted(self.rows.items())
            if name > after and not row["blob"] and matches(row)
        ]
        return found[:limit]

    def link_blob(self, file_name, blob_name):
        self.rows[file_name]["blob"] = blob_name

    def commit(self):
        self.commits += 1
        self.committed = {name: dict(row) for name, row in self.rows.items()}

    def rollback(self):
        """What a killed run leaves behind: everything since the last commit is gone."""
        self.rows = {name: dict(row) for name, row in self.committed.items()}

    def blob_of(self, name):
        return self.rows[name]["blob"]


class InterruptedRun(Exception):
    """Stands in for the run being killed part way through."""


class SingleUseBody:
    """What `get_object` returns: a stream you may read once, forwards only.

    A `BytesIO` would let a second read pass succeed here and fail on a
    site, which is exactly what "read the object once" has to rule out.

    `read(size)` honours its argument the way botocore's `StreamingBody`
    does, including the part that matters for a multi-GB object: a negative
    or absent size hands back the whole remainder in one allocation. It
    still short-reads below that, because a real socket does.
    """

    def __init__(self, content, chunk_size):
        self.content = content
        self.position = 0
        self.chunk_size = chunk_size
        self.closed = False
        self.requested = []

    def read(self, size=-1):
        if self.closed:
            raise ValueError("read from a closed S3 body")
        self.requested.append(size)
        if size is None or size < 0:
            take = len(self.content) - self.position
        else:
            take = min(size, self.chunk_size)
        chunk = self.content[self.position : self.position + take]
        self.position += len(chunk)
        return chunk

    def close(self):
        self.closed = True


class FakeBucket:
    """`S3Bucket` over a dict of objects, recording every call."""

    def __init__(self, bucket="drive-bucket", objects=None):
        self.bucket = bucket
        self.objects = dict(objects or {})
        self.sizes = {key: len(body) for key, body in self.objects.items()}
        self.opened = []
        self.bodies = []
        self.copies = []
        self.fail_copy_at = None
        self.read_chunk = 64

    def declare(self, key, size):
        """An object with a size but no bytes, for the copy-choice tests."""
        self.sizes[key] = size
        return self

    def put(self, key, body):
        self.objects[key] = body
        self.sizes[key] = len(body)
        return self

    def open(self, key):
        if key not in self.objects:
            raise FileNotFoundError(key)
        self.opened.append(key)
        body = SingleUseBody(self.objects[key], self.read_chunk)
        self.bodies.append(body)
        return body

    def size(self, key):
        return self.sizes.get(key)

    def sizes_under(self, prefix):
        return {key: size for key, size in self.sizes.items() if key.startswith(prefix)}

    def copy_object(self, source_key, destination_key):
        if self.sizes.get(source_key, 0) > S3_COPY_OBJECT_MAX_BYTES:
            raise ValueError(f"copy_object source {source_key} is above the 5 GB ceiling")
        self._copy("copy_object", source_key, destination_key)

    def managed_copy(self, source_key, destination_key):
        self._copy("managed_copy", source_key, destination_key)

    def _copy(self, kind, source_key, destination_key):
        self.copies.append((kind, source_key, destination_key))
        if self.fail_copy_at is not None and len(self.copies) >= self.fail_copy_at:
            raise InterruptedRun(f"killed while copying {source_key}")
        if source_key in self.objects:
            self.objects[destination_key] = self.objects[source_key]
        self.sizes[destination_key] = self.sizes[source_key]


def build_environment(tmp_path, *, bucket=None, legacy_s3=None, **kwargs):
    """A `BuildEnvironment` for step 1's gate, with its state file and copy ledger in `tmp_path`."""
    bucket = bucket if bucket is not None else FakeBucket()
    return BuildEnvironment(
        storage=kwargs.pop("storage", None) or FakeStorage(),
        files=kwargs.pop("files", None) or FakeFiles(),
        state=BuildState(tmp_path / "drive-build-state.json"),
        copy_ledger=CopyLedger(tmp_path / "drive-build-copied-objects.jsonl"),
        legacy_s3=legacy_s3 or LegacyS3Config(enabled=True, bucket=bucket.bucket),
        open_bucket=lambda: bucket,
        **kwargs,
    )


class StubClientError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.response = {"Error": {"Code": code}}


class StoreClient:
    """The S3 calls a copy makes, over a dict of objects by stored key.

    `trims_path_keys` is the one difference between the two stores Build
    runs on. AWS S3 keeps a leading slash as part of the key. Garage drops
    the leading slashes of a key in the request path, and keeps them on the
    key of a copy source, which travels in a header.
    """

    def __init__(self, objects, trims_path_keys):
        self.objects = dict(objects)
        self.trims_path_keys = trims_path_keys

    def _path_key(self, key):
        return key.lstrip("/") if self.trims_path_keys else key

    def head_object(self, Bucket, Key):
        body = self.objects.get(self._path_key(Key))
        if body is None:
            raise StubClientError("404")
        return {"ContentLength": len(body), "ETag": hashlib.md5(body).hexdigest()}

    def copy_object(self, Bucket, Key, CopySource):
        if CopySource["Key"] not in self.objects:
            raise StubClientError("NoSuchKey")
        self.objects[self._path_key(Key)] = self.objects[CopySource["Key"]]

    def copy(self, CopySource, Bucket, Key):
        self.head_object(Bucket=CopySource["Bucket"], Key=CopySource["Key"])
        self.copy_object(Bucket=Bucket, Key=Key, CopySource=CopySource)


def bucket_over(client):
    return BotoBucket(SimpleNamespace(bucket="drive-bucket", client=client, _client_error=StubClientError))
