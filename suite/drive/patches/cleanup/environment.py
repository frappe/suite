"""What Cleanup is allowed to reach, in one value.

`CleanupEnvironment.for_site()` wires the real ports; a test builds the
same object out of `tests.fakes`. Nothing below this line knows whether
it is talking to a database or to a dictionary.

`backup` is not a gate: it holds even when every §14.10 gate passes,
because past that point §14.11's only rollback is a database restore.
`for_site()` reads it from site config (`BACKUP_CONFIG_KEY`), and
`run_cleanup` refuses until it is set (`gate.require_backup`).

`accept_skips` is the same site config key Build reads
(`drive_build_accept_skips`), so the two patches cannot disagree about
the reachable rows an operator gave up (§14.9). Gate 1 still counts those
rows live, prints them, and lets Cleanup delete them.
"""

from __future__ import annotations

from dataclasses import dataclass

from suite.drive.patches.build.environment import ACCEPT_SKIPS_CONFIG_KEY
from suite.drive.patches.cleanup.ports import (
    BlobColumnDiscovery,
    ContentRows,
    DiskSettingsSnapshot,
    LegacyFileRows,
    NodeLookup,
    ReachabilityTree,
    SchemaGateway,
    ThumbnailStore,
    TransactionGateway,
)
from suite.drive.patches.cleanup.state import CleanupState
from suite.drive.patches.database_marker import DatabaseMarkers

CLEANUP_BATCH_SIZE = 1000

BACKUP_CONFIG_KEY = "drive_cleanup_backup"


@dataclass
class CleanupEnvironment:
    tree: ReachabilityTree
    drive: NodeLookup
    blob_columns: BlobColumnDiscovery
    files: LegacyFileRows
    schema: SchemaGateway
    content: ContentRows
    thumbnails: ThumbnailStore
    disk_settings: DiskSettingsSnapshot
    transaction: TransactionGateway
    state: CleanupState
    markers: DatabaseMarkers
    backup: str | None = None
    accept_skips: bool = False

    @classmethod
    def for_site(cls) -> CleanupEnvironment:
        import frappe

        from suite.drive.patches.cleanup.ports import (
            SiteContentRows,
            SiteDiskSettingsSnapshot,
            SiteLegacyFileRows,
            SiteNodeLookup,
            SiteReachabilityTree,
            SiteSchemaGateway,
            SiteThumbnailStore,
            SiteTransactionGateway,
            site_blob_columns,
        )
        from suite.drive.patches.database_marker import SiteDatabaseMarkers

        backup = str(frappe.conf.get(BACKUP_CONFIG_KEY) or "").strip() or None
        return cls(
            tree=SiteReachabilityTree(),
            drive=SiteNodeLookup(),
            blob_columns=site_blob_columns,
            files=SiteLegacyFileRows(),
            schema=SiteSchemaGateway(),
            content=SiteContentRows(),
            thumbnails=SiteThumbnailStore(),
            disk_settings=SiteDiskSettingsSnapshot(),
            transaction=SiteTransactionGateway(),
            state=CleanupState.for_site(),
            markers=SiteDatabaseMarkers(),
            backup=backup,
            accept_skips=bool(frappe.conf.get(ACCEPT_SKIPS_CONFIG_KEY)),
        )
