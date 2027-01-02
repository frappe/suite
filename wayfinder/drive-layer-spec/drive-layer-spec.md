# Drive layer spec

| | |
|---|---|
| Status | Decisions accepted; implementation and measurement pending |
| Date | 2026-09-05 |
| Source map | [`MAP.md`](MAP.md) |
| Companion plan | `drive-layer-plan.md` (in git history at `b1c0407c2`) (file ownership and build order) |
| Architecture | [`../../ARCHITECTURE.md`](../../ARCHITECTURE.md) (module placement and dependency rules) |

Implementation-ready spec for the Drive layer of the `suite` app. Every
schema, query, and number here is frozen. Bracketed ids cite the ticket
that decided the rule. The tickets were removed before merge and are in
git history at `fd03f7c75`, under `wayfinder/drive-layer-spec/tickets/`. Terms are the
[`Drive glossary`](../../suite/drive/CONTEXT.md)'s.

This spec includes all twelve decisions accepted by Faris on 2026-09-05.
It supersedes conflicting proposals in the original decision tickets and
reference explainers. Required measurements remain implementation work.

Citation `[design]` refers to the repository-local
`references/drive-file-layer-designs.md` (in git history at `b1c0407c2`).
The framework storage assumptions are preserved in
[`references/frappe-file-storage-v2-spec.md`](references/frappe-file-storage-v2-spec.md).

## Accepted decisions

All twelve planning choices are resolved. The table records the accepted
outcomes from the visual guide review.
The numbered sections below define their implementation contracts.
Design acceptance does not complete implementation or verification.

| Choice | Accepted decision | Required verification |
|---|---|---|
| Upload authority | Use a trusted internal storage path. Keep public upload checks enabled. Preserve validation and cover chunk authorization. | Cover create, chunk, and finish. Public clients cannot disable checks. Verify the internal interfaces in §13.7. |
| Conflicting roles | The highest role wins, from any depth and principal. A DENY cuts off what it outranks (§5.1, ADR 0003). | Test role combinations, denies at each depth and tier, and row orders. |
| Restore destination | When the original parent chain is not Active, the user chooses the destination. Do not relocate automatically. | Require an explicit eligible destination before mutation. Test cancellation, destination permissions, path updates, and title conflicts. Track the frontend picker dependency. |
| Initial WebDAV exports | Hide Writer, Slides, and Sheets content document nodes for now. | Test DAV listing and direct-path exclusion, including child media. Ordinary uploaded files remain eligible. |
| Link-token limit | Send only codes relevant to the operation. Use an initial limit of 20 per request and reject excess explicitly. Load large composites in smaller groups. | Test scoped selection, 20 versus 21 items, HTTP errors, and per-reference authorization. Specify frontend and grouped-load integration dependencies. |
| Expired grant retention | Keep all expired grants, including share-link grants. No cleanup based on expiry. | Verify expired grants and denies are inert while their rows remain. Remove the expiry cleanup job. Explicit removal and target purge still apply. |
| Removing inherited access | Separate grant removal from explicit denial. Removing a local grant may leave inherited access; writing DENY requires an explicit user action. | Verify DELETE never writes DENY, explicit denial uses PUT role 0, and the UI distinguishes local grants from inherited access. Apply the same distinction to public grants. |
| Path storage | Use `Data(500)` and the full `(root, path)` index. | Validate schema creation and maximum paths, including migrated ids, on the target database. |
| Root-page index | Decide on any extra index after measurement. Root nodes make the parent index the new root-page baseline. | Benchmark the current shape; record read benefit, storage/write cost, and the agent's include/omit rationale. |
| Root and target identity | Keep Drive Root metadata with a matching kind=root Drive Node. Grants, activity, and ancestry target nodes only. | Unique metadata.node Link; shared key; atomic creation/purge; root guards; migration integrity and Link validation tests. |
| Invalid grant arguments | Use `frappe.ValidationError`, mapped to HTTP 400, for malformed roles/principals, nonexistent named users/groups, and past expiry. | Verify HTTP mapping and that failed writes leave no mutations. |
| Permission explanation route | Use `GET /nodes/<id>/grants?principal=<principal>`. | Test MANAGE authorization and the response shape (§5.8, §11.2). |

## 1. Goal and non-goals

### Goal

One tree, one permission table, one storage path, for every Suite app.

- `Drive Node` is the tree entry. The framework `File` doctype is not
  extended and holds no Drive data.
- `Drive Grant` is the only permission table: source of truth and read
  path. Ancestors come from the node's `path` column, parsed in Python.
- Bytes go only through `frappe.storage` blobs. Drive deletes no bytes.
- Writer, Slides, Sheets, and later apps join through one declaration.
  They write no permission, share, trash, version, or comment code.
- One HTTP surface, one WebDAV mount, and one Drive implementation behind
  both. Other products use the narrower `suite.drive` interface.

### Non-goals

- Frontend work. The share dialog, the upload client, and the list views
  are a later effort.
- Many shared spaces. A `Space` root kind with its own quota and member
  list rebuilds the team model that `remove_teams.py` dissolved [001].
- Blind drop-box. UPLOAD contains READ, so upload without read is
  unrepresentable [008].
- Standalone `frappe/drive` migration. This spec covers suite sites.
- Site-wide API hardening. Only the Drive-shaped part is here [014].
- A derived search index. Add one only if the ancestor-union round trip
  proves slow on real data.

---

## 2. Architecture

### 2.1 Layers

Dependency arrows point down. Product callers use only the public Drive
interface. Drive-owned adapters call the private implementation directly.

```
content apps (§10)   Meet
          \           /
           suite.drive                       public cross-product interface
                 |
HTTP (§11)  WebDAV (§12)  Frappe adapters
       \        |        /
          suite/drive/_core                  private Drive implementation
                 |
Drive Node  Drive Grant  Drive Root  side tables (§3)     data
                 |
frappe.storage  (blob, upload, url, serve, gc)            bytes
```

- Code outside Drive imports `from suite import drive`. It requests a complete
  Drive workflow and never imports `suite.drive._core`, a Drive DocType
  controller, or a transport adapter.
- HTTP and WebDAV never decide Drive policy. They call `_core` workflows and
  map protocol inputs, outputs, and exceptions [014 §4].
- `_core` never reads `frappe.local.request`. Principals arrive as an
  argument. `suite.drive.framework` builds them once per request (§4.6).
- The data layer holds no permission logic. `has_permission` and
  `permission_query_conditions` hooks on content doctypes point at
  `suite.drive.framework` targets (§10).

### 2.2 Module layout

| Module | Visibility and responsibility |
|---|---|
| `suite/drive/__init__.py` | **Public.** The only supported cross-product Python interface. Explicit `__all__`; facade functions for complete workflows plus content contracts, documented roles, and errors. |
| `suite/drive/_core/roles.py` | **Private.** Role constants and ptype map. Selected role values may be re-exported at the package root. |
| `suite/drive/_core/principals.py` | **Private.** Principal value object, `X-Drive-Links` parsing, and unlock tickets. |
| `suite/drive/_core/access.py` | **Private.** Resolution, checks, grant workflows, and list predicates. |
| `suite/drive/_core/nodes.py` | **Private.** Node creation, reads, updates, purge, copy, children, and views. |
| `suite/drive/_core/upload.py` | **Private.** Upload creation and finish. |
| `suite/drive/_core/quota.py` | **Private.** Admission, release, quota calculation, recompute, and reservations. |
| `suite/drive/_core/versions.py` | **Private.** Version workflows. |
| `suite/drive/_core/previews.py` | **Private.** Preview workflows. |
| `suite/drive/_core/comments.py` | **Private.** Threads and comments. |
| `suite/drive/_core/activity.py` | **Private.** Activity, recents, favourites, and notifications. |
| `suite/drive/_core/content.py` | **Private.** Content registry and content workflows. `ContentTypeSpec`, `Satellite`, and `DriveContent` are re-exported at the package root for product adapters. |
| `suite/drive/_core/errors.py` | **Private definitions.** Documented Drive errors are re-exported at the package root. |
| `suite/drive/framework.py` | **Frappe adapter.** Request principals and permission/query hook targets. Hook strings never target `_core`. |
| `suite/drive/jobs.py` | **Scheduler adapter.** Stable Frappe hook targets that delegate to `_core`. |
| `suite/drive/http/` | **Private adapter.** `before_request` translator and route handlers. |
| `suite/drive/webdav/` | **Private adapter.** Kept protocol modules, relinked to `_core`. |
| `suite/drive/patches/build.py`, `suite/drive/patches/cleanup.py` | The two migration patches. |

Workflow functions at the package root are facades, not blind re-exports.
They ask `suite.drive.framework` for the current Frappe principal context and
pass that value into `_core`. HTTP and WebDAV already own explicit request
adapters, so they call `_core` with an explicit `Principals` value instead of
round-tripping through the product facade.

The exact package-root export list is frozen from real production callers
before Stage 1. Internal helpers such as raw `require`, `admit`, `release`,
`record`, query predicates, renderers, and sweeps are not public merely
because this spec names them.

The initial public set is:

```python
# suite/drive/__init__.py
__all__ = (
    # contracts and roles
    "ContentTypeSpec",
    "Satellite",
    "DriveContent",
    "READ",
    "COMMENT",
    "UPLOAD",
    "EDIT",
    "MANAGE",
    # product workflows
    "check",
    "create_file",
    "create_document",
    "copy",
    "touch",
    "take_version",
    "push_preview",
    "personal_root_for",
    "create_storage_reservation",
    "grow_storage_reservation",
    "reduce_storage_reservation",
    "release_storage_reservation",
    "get_storage_usage",
    # documented errors
    "DriveError",
    "DriveNotFound",
    "DriveForbidden",
    "DriveLocked",
    "DriveLinkExpired",
    "DriveOverQuota",
    "DriveConflict",
)
```

The architecture gate verifies these names against current Writer, Slides,
Sheets, and Meet call sites. It may remove a name with no production caller.
Adding a lower-level helper requires a charter-level interface review, not
only a test that wants access.

### 2.3 The three hot paths and their budgets

| Path | Shape | Budget |
|---|---|---|
| Folder page with roles | 3 queries: child window, grants on the parent chain, grants on the page's child ids | 0.57 ms for the window at 10k children [004]; 0.4 ms for both grant queries [design]; under 2 ms of SQL |
| Serve bytes | one point check, then a signed `/f/` URL; no Python in the byte path | 0.112 ms [design] |
| Editor autosave check | one point check for EDIT, every 2 s to 5 s per open editor | 0.112 ms [design] |

No cache stands between a grant row and an answer. There is no
`Drive Access` table and no closure table. A grant write is one row and
is visible to the next read [design].

### 2.4 What Drive never does

- **Delete bytes.** Drive deletes a Reference (a node, a version row, a preview row). The framework GC deletes the blob 24 h after the last reference goes [003].
- **Render a document.** Drive renders a preview from a file's bytes by mime. An app pushes the image for its own documents [006 §3].
- **Convert an upload.** A PNG put in a drive comes back a PNG. An app that wants a format converts before it calls Drive [012 §9].

---

## 3. Data model

Module `Drive`, app `suite`. Every doctype below is frozen. The index
mechanism is one of two: `search_index: 1` on the DocField for a
single-column index, or `frappe.db.add_index` / `frappe.db.add_unique`
inside the controller's `on_doctype_update()` for a composite.

### 3.1 `Drive Node`

Naming: `autoname: hash`, which is a 10-char id
(`frappe/model/naming.py:307`). Migrated nodes and roots keep the
`File` name they came from, which has the same shape [011 §4].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `title` | Data | | reqd 1 | Display name. Unique among Active siblings. |
| `parent_node` | Link | Drive Node | | Parent node. Top-level entries point to the root node; NULL only for a root node. Named `parent_node` because `parent` is a framework column on every table and a restricted fieldname. |
| `root` | Link | Drive Node | | Root node id, required for every non-root node. NULL on a root node itself. |
| `path` | Data | | length 500 | Ids of the ancestors below the root, `/<id>/<id>/`. Empty string at top level. Depth cap 40. |
| `kind` | Select | `root`<br>`folder`<br>`file`<br>`link`<br>`document` | reqd 1 | What the node is. |
| `blob` | Link | File Blob | search_index 1 | The head bytes of a file node. NULL for every other kind. |
| `size` | Int, length 20 | | default 0 | Logical bytes charged to the root (§7). 0 for folders, links, and documents. |
| `mime` | Data | | | The blob's sniffed mime, copied at create. Decides preview rendering. |
| `url` | Data | | length 500 | Target of a `link` node. |
| `content_doctype` | Link | DocType | | Content doctype of a `document` node. |
| `content_docname` | Dynamic Link | `content_doctype` | | The content document. Set once, never changed [005 §5]. |
| `state` | Select | `Active`<br>`Trashed` | reqd 1, default `Active` | Lifecycle. Purge deletes the row, so there is no stored Purged state. |
| `trashed_at` | Datetime | | | When the trash root was trashed. Copied to every descendant [011 §7]. |
| `trash_root` | Link | Drive Node | search_index 1 | The node whose trashing trashed this one. Equals `name` on the trash root itself. NULL when Active. |
| `content_modified` | Datetime | | | When the content last changed. Today's `File.file_modified` [009 §9]. |
| `is_template` | Check | | default 0, search_index 1 | A starting point for a new document [012 §6]. |
| `owner` | Data | | standard | Who put the node there. Grants no access [001]. |
| `creation`, `modified`, `modified_by` | standard | | | Row times. `modified` moves on a grant-free write too, so listings sort on `content_modified` [009 §9]. |

Rules on the columns:

- `path` is root-relative, so the same string repeats across roots. Every subtree query carries `root` as well.
- `root` changes only in a cross-root move of a non-root subtree, which rewrites
  `root` and `path` together (§8, §7.6). A root node itself cannot be moved.
- The tree is a logical namespace only. `frappe.storage` keys a blob by its sha256, so no root and no path maps to a storage location. Every cost in §5 and §7 is database work [001].
- A `document` node may hold child nodes (media, embeds) and is always a leaf in every listing [012 §1].
- `kind`, `state`, and `is_template` are three separate fields [012 §6].
- Root nodes have `kind = root`, `parent_node = NULL`, `root = NULL`, `path = ""`,
  `state = Active`, `size = 0`, and `is_template = 0`. They hold no blob,
  content document, URL, version, or preview. Archive state lives only on
  their matching `Drive Root` record.
- Every non-root node has a parent and a `root` Link to a node with
  `kind = root`. Direct children have `parent_node = root` and `path = ""`.
  Deeper nodes store ancestor ids below the root, as before. Root nodes
  are excluded from ordinary sibling-title uniqueness; separate roots may
  have the same display title.
- The effective root id is `node.name` for a root node, otherwise `node.root`.
  Validate parent/root agreement and root-node kind before every tree write.
  Only the root lifecycle workflow creates a root node and its metadata pair.

Accepted in [accepted decisions](#accepted-decisions): `path` remains `Data`
with `length: 500`, and `(root, path)` uses a full index. Validate maximum
migrated id lengths and depth on the target database. The root id stays
outside `path`, so adding root nodes does not consume path capacity.
The original estimate was 441 characters at depth 40 with 10-character ids;
actual migrated ids and index creation must be checked before shipping.

#### Index set

| Index | Mechanism | The query it serves |
|---|---|---|
| PRIMARY (`name`) | framework | Node fetch by id; every side table joins on it. |
| `node_parent_page (parent_node, state, title)` | `add_index` in `on_doctype_update()` | Folder page: `parent_node = ? AND state = 'Active' ORDER BY title`. Frozen by [004]: 11.7 ms to 0.57 ms at 10k children, index-only. Also the WebDAV path lookup by title and the children of a content document. |
| `node_root_page (root, parent_node, state, title)` | Candidate only; no default creation | Reassess after the root-node change. Root listings now use `parent_node = root_node_id`, so the existing `node_parent_page` index is the primary baseline. Retain an extra index only if measurement justifies it. |
| `node_subtree (root, path)` | `add_index` | Path-prefix `LIKE` for move, trash, restore, purge cascade, `revoke_below`, and the cross-root byte sum: `root = ? AND path LIKE '<prefix>%'`. |
| `node_content (content_doctype, content_docname)` | `add_index` | Content reference lookup: the node of one content document, run on every autosave check and every satellite check (§10). |
| `trash_root` | `search_index: 1` | Restore and purge of one trashed subtree: `trash_root = ?`. A path prefix cannot be used, because a subtree can hold nodes trashed earlier under their own trash root. |
| `blob` | `search_index: 1` | The framework GC's liveness probe: `NOT EXISTS (SELECT 1 FROM tabDrive Node WHERE blob = b.name)` [003]. |
| `is_template` | `search_index: 1` | Template picker: `is_template = 1 AND state = 'Active' AND content_doctype = ?`. The flag is rare, so the extra filter runs on the fetched rows. |
| `modified` | framework | Standard row index. |

Not created:

- `(parent_node, state)`. A redundant prefix of the frozen index [004].
- `(parent_node, state, modified)` and `(parent_node, state, size)`. Sorting a big folder by date or size stays a filesort: 11.5 ms at 10k children, 1.2 ms at 1k, 0.24 ms at 48. Add `(parent_node, state, modified)` alone only if telemetry shows the sort in use; it costs +11.5 MB per 250k nodes and about +5% on insert [004].
- Any index for shared-with-me. That view starts from the `grant_principal` index on `Drive Grant` and fetches nodes by PRIMARY key (§5.4).

Accepted in [accepted decisions](#accepted-decisions): decide whether an extra
root-page index is needed after measurement. Root nodes make the top-level
page an ordinary children query using `node_parent_page`. The existing
`node_subtree (root, path)` remains available for whole-root queries.

Benchmark the real query and selected columns with existing indexes first.
Compare the candidate only if needed. Include representative root counts,
top-level entries, deep descendants, and Active/Trashed distributions.
Record plans, rows examined, latency, index size, and write overhead.
The implementation agent records an include/omit rationale. An inconclusive
result does not justify adding an index. Recheck root-scoped quota and trash
queries before finalizing the choice.

### 3.2 `Drive Root`

Root administration is a one-to-one extension of a root node. It owns the
root registry, user association, Personal/Shared classification, archive
state, quota, and usage. Grants, activity, titles, and ancestry belong to nodes.

Rejected: mixed root/node target ids for grants and activity, and moving
all root metadata onto Drive Node. The paired model keeps both responsibilities explicit.

Naming: `autoname: field:node`. `Drive Root.name = Drive Root.node` is the
matching root node's id. Generate a fresh node id for a new root, never the
email, so reusing an email does not revive an archived root [001].
The shared key preserves existing root-id API and accounting semantics.

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `node` | Link | Drive Node | reqd 1, unique 1 | The matching node; must have `kind = root`. |
| `user` | Link | User | | The owner of a Personal root. Empty on a Shared root. |
| `kind` | Select | `Personal`<br>`Shared` | reqd 1 | Which namespace this is. |
| `state` | Select | `Active`<br>`Archived` | reqd 1, default `Active` | Archived is offboarding: one field, no node writes [001]. |
| `quota_bytes` | Int, length 20 | | default 0 | 0 means inherit the site default for the kind [010 §6]. |
| `used_bytes` | Int, length 20 | | default 0 | The counter (§7.2). Maintained in the same transaction as every charged write. |

Rules:

- A business site holds one Shared root and one Personal root per user. A personal site holds Personal roots only [001].
- The Shared root pair has `owner = Administrator`; its root node carries the `$GENERAL` grant. A fresh Shared root carries `$GENERAL UPLOAD`; a migrated one keeps whatever its row maps to [002].
- A Personal root node carries one grant: MANAGE for its metadata record's user [002].
- "One active Shared root per site" is checkable as `kind = 'Shared' AND state = 'Active'` [001].
- A user may hold at most one Active Personal root. `user` is not unique: an Archived root keeps the email of a user whose address can be recreated [001].

| Index | Mechanism | The query it serves |
|---|---|---|
| PRIMARY (`name`) | framework | Metadata lookup by the root node id; quota updates retain their existing key. |
| UNIQUE (`node`) | `unique: 1` | Enforces at most one metadata record per root node. |
| `root_owner (user, kind, state)` | `add_index` | The caller's Personal root: `user = ? AND kind = 'Personal' AND state = 'Active'`. Runs on every session bootstrap and every quota preflight. |
| `root_kind (kind, state)` | `add_index` | The site's Shared root: `kind = 'Shared' AND state = 'Active'`. Also the daily recompute's list of Active roots, and the admin list of Archived roots. |


Creation and deletion invariants:

- Create the root node first (`root = NULL`), then its metadata and anchor
  grants in one transaction. Publish no partial pair. A failure rolls back
  the whole operation. Ordinary node and metadata creation cannot bypass
  this workflow. Validate both directions of the one-to-one relationship.
- Metadata links only to `kind=root` nodes. Non-root nodes cannot acquire
  root metadata. Node kind and metadata link are immutable after creation.
- Roots cannot be moved, copied, trashed, or restored by ordinary node
  operations. Root titles are node data; rename obeys the root-node checks.
- Offboarding changes metadata `state` only. The root node stays Active;
  archived-root discovery continues to read metadata, and existing grants
  inside an Archived root keep their specified access.
- Only the explicit archived-root purge removes a pair. Delete descendant
  references and nodes first, then root-node grants/activity and remaining
  root-linked reservations/settings, then metadata, then the root node.
  Run atomically with a consistent lock order. No committed orphan is allowed.
- Creation, migration, and purge tests cover rollback, duplicate metadata,
  wrong-kind links, concurrent root creation, and incomplete migration pairs.

### 3.3 `Drive Grant`

The only permission table. Naming: `autoname: hash`.

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `node` | Link | Drive Node | reqd 1 | Target node, including a root node. |
| `principal` | Data | | reqd 1, length 200 | Who the grant names (§4.4). |
| `role` | Int | | reqd 1 | One of 0, 10, 20, 30, 40, 50. 0 is a stored deny. |
| `expires_on` | Datetime | | | The grant stops at this moment. Valid on every principal [008 §8]. |
| `password_hash` | Data | | length 255 | Passlib hash. Valid on `$LINK:*` only [008 §8]. |
| `sent_to` | Data | Email | | The address a new link was emailed to (§5.9 `send_to`). Set on `$LINK:*` only, at mint time [issue 44, D21]. |

Accepted in [accepted decisions](#accepted-decisions): all grants target a
`Drive Node`, including grants on a root. Use a normal Link. The permission
query and unique `(node, principal)` key remain uniform. Root metadata is
never a grant target. Drive still owns explicit removal and purge ordering.

| Index | Mechanism | The query it serves |
|---|---|---|
| `UNIQUE grant_node_principal (node, principal)` | `add_unique` in `on_doctype_update()` | The engine's two hot queries: grants on the parent chain and grants on the page's child ids, both `node IN (...) AND principal IN (...)`. Also the share dialog's list for one node, and the one-row-per-pair rule. |
| `grant_principal (principal, node)` | `add_index` | Shared-with-me and archived-roots, both `principal IN (...)` (§5.4, §5.5). Also link lookup by token, `principal = '$LINK:<token>'`, on `/l/<token>` and on unlock. |

### 3.4 `Drive Node Version`

Immutable version bytes beside a node. One table for file nodes and
content documents alike [006 §6].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `node` | Link | Drive Node | reqd 1 | The node this version belongs to. |
| `seq` | Int | | reqd 1 | Version number inside the node, from 1. |
| `kind` | Select | `auto`<br>`named`<br>`milestone` | reqd 1, default `auto` | Only `auto` is thinned by the ladder [006 §7]. |
| `label` | Data | | | What the user called it. |
| `pinned` | Check | | default 0 | Pinned versions are never thinned. |
| `actor` | Link | User | | Who caused the version. |
| `size` | Int, length 20 | | default 0 | Bytes charged to the root (§7.1). |
| `blob` | Link | File Blob | search_index 1 | The version bytes. |

`creation` is the version time and drives the retention ladder.
Migrated rows keep their ids [011 §11].

| Index | Mechanism | The query it serves |
|---|---|---|
| `UNIQUE version_node_seq (node, seq)` | `add_unique` | The version list of one node, `node = ? ORDER BY seq DESC`, and the next `seq`. Also the purge cascade's delete by node. |
| `version_thin (kind, pinned, creation)` | `add_index` | The daily thinner's candidate list: `kind = 'auto' AND pinned = 0 AND creation < ?` (§9). |
| `blob` | `search_index: 1` | The framework GC's liveness probe [003]. |

### 3.5 `Drive Node Preview`

The one 512 px WebP beside a node. One row per node [006 §1].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `node` | Link | Drive Node | reqd 1, unique 1 | The node the image shows. |
| `source_blob` | Link | File Blob | search_index 1 | The node's head blob when the image was made. NULL when an app pushed the image. |
| `blob` | Link | File Blob | reqd 1, search_index 1 | The preview bytes. |

| Index | Mechanism | The query it serves |
|---|---|---|
| `UNIQUE node` | `unique: 1` on the DocField | The preview of one node, and the folder page's preview expansion (`node IN (...)`, §11). |
| `source_blob` | `search_index: 1` | Reuse before rendering: `SELECT blob FROM \`tabDrive Node Preview\` WHERE source_blob = %s LIMIT 1` [006 §1]. Also a GC liveness probe. |
| `blob` | `search_index: 1` | The framework GC's liveness probe [003]. |

### 3.6 `Drive Comment Thread`

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `node` | Link | Drive Node | reqd 1 | The content document node. |
| `anchor` | Data | | reqd 1, length 255 | Opaque, app-defined. Writer: the comment id in the body. Sheets: sheet plus cell id [011 §11]. Drive stores and returns it; the app resolves it [005 §3]. |
| `client_id` | Data | | length 64, read_only | The writing client's own id for the thread, if it sent one (§9.3). |
| `resolved` | Check | | default 0 | |
| `resolved_by` | Link | User | | |
| `resolved_at` | Datetime | | | |

| Index | Mechanism | The query it serves |
|---|---|---|
| `thread_node (node, resolved)` | `add_index` | Open threads of one document: `node = ? AND resolved = 0`. Also the purge cascade's delete by node. |
| `thread_node_client (node, client_id)` | `add_unique` | A resent create finds the thread its first send made. Rows without a client id don't collide. |

### 3.7 `Drive Comment`

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `thread` | Link | Drive Comment Thread | reqd 1 | |
| `node` | Link | Drive Node | reqd 1, search_index 1 | Denormalised so a purge deletes by node in one statement [011 §10]. |
| `content` | Text | | reqd 1 | |
| `author` | Link | User | reqd 1 | The server sets it. `Guest` for a link visitor [008 §6]. |
| `author_name` | Data | | | The display name a guest typed. The client never sets `author` [008 §6]. |
| `mentions` | JSON | | | User ids mentioned in `content`. |
| `client_id` | Data | | length 64, read_only | The writing client's own id for a reply, if it sent one (§9.3). A thread's first comment has none. |

| Index | Mechanism | The query it serves |
|---|---|---|
| `comment_thread (thread, creation)` | `add_index` | One thread in order. |
| `comment_node_client (node, client_id)` | `add_unique` | A resent reply finds the comment its first send made. |
| `node` | `search_index: 1` | Comment count per node, and the purge cascade. |

### 3.8 `Drive Activity`

One thing that happened to a node. Written once, never edited [011 §10].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `node` | Link | Drive Node | reqd 1 | Target node, including a root node for root-level grant activity. |
| `action` | Select | `create`<br>`rename`<br>`move`<br>`edit`<br>`comment`<br>`trash`<br>`restore`<br>`delete`<br>`share_add`<br>`share_edit`<br>`share_remove` | reqd 1 | The verb. `delete` is a purge. |
| `actor` | Link | User | reqd 1 | The session user. `Guest` for a link visitor. There is no system actor, because no path skips the check [007 §7]. |
| `at` | Datetime | | reqd 1 | |
| `via_link` | Data | | length 200 | The `$LINK:<token>` principal when a link decided the right [008 §6]. |
| `client` | Data | | length 255 | The User-Agent. WebDAV only [009 §10]. |
| `detail` | JSON | | | Verb-specific payload (§9). Grant writes carry `principal`, `old_role`, `new_role`, `expires_on`, `has_password` (§5.12). |

Accepted: `trash`, `restore`, and `delete` are distinct activity verbs;
`delete` means purge. The migration maps the old single delete verb (§14.6).
`Drive Activity.node` is a Link to Drive Node, including for root activity.
This follows the accepted root-node model in [accepted decisions](#accepted-decisions).

| Index | Mechanism | The query it serves |
|---|---|---|
| `activity_node_at (node, at)` | `add_index` | A node's history, newest first, and the purge cascade. |

Activity rows survive grant deletion and node trash. They go on purge
[007 §7].

### 3.9 `Drive Recent`

One person's last open of a node. Today's `Drive Entity Log` under its
real name; renamed pre-model-sync in Build [011 §10].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `user` | Link | User | reqd 1 | |
| `node` | Link | Drive Node | reqd 1 | |
| `opened_at` | Datetime | | reqd 1 | |

| Index | Mechanism | The query it serves |
|---|---|---|
| `UNIQUE recent_user_node (user, node)` | `add_unique` | The upsert on open, and the purge cascade by node. |
| `recent_user_opened (user, opened_at)` | `add_index` | The recents view: `user = ? ORDER BY opened_at DESC`. |

Opening a node writes a Recent, never an Activity.

### 3.10 `Drive Favourite`

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `user` | Link | User | reqd 1 | |
| `node` | Link | Drive Node | reqd 1 | |

| Index | Mechanism | The query it serves |
|---|---|---|
| `UNIQUE fav_user_node (user, node)` | `add_unique` | The star toggle, the "is it starred" check on a page (`user = ? AND node IN (...)`), the favourites view (`user = ?`), and the purge cascade. |

Clearing recents never touches favourites [011 §10].

### 3.11 `Drive Notification`

A pointer at an activity row. It carries no message of its own, so the
message cannot drift [011 §10].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `activity` | Link | Drive Activity | reqd 1 | |
| `to_user` | Link | User | reqd 1 | |
| `read` | Check | | default 0 | |

| Index | Mechanism | The query it serves |
|---|---|---|
| `UNIQUE notif_activity_user (activity, to_user)` | `add_unique` | One notification per person per activity; the purge cascade through the activity row. |
| `notif_inbox (to_user, read, creation)` | `add_index` | The inbox: `to_user = ? AND read = 0 ORDER BY creation DESC`, and the unread count. |

### 3.12 `Drive Storage Reservation`

Bytes promised to a root and not yet stored. Python-only, for Meet. It
gets no HTTP endpoint [014].

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `root` | Link | Drive Root | reqd 1, search_index 1 | Was `storage_owner`, a Link to User [010 §3]. |
| `reserved_bytes` | Int, length 20 | | reqd 1, default 0 | Counts as used from the moment it is made. |

Naming stays `prompt` (the caller sets the name). The four operations
stay: create, grow, reduce, release. A reservation never moves with a
node [010 §3].

| Index | Mechanism | The query it serves |
|---|---|---|
| `root` | `search_index: 1` | The daily recompute's `SUM(reserved_bytes)` per root (§7.7). |

### 3.13 `Drive Disk Settings` (Single)

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `preview_size` | Int | | reqd 1, default 512 | Longest side of the preview, in px [006 §2]. Saving refuses a value outside 128 to 2048. A render reads a value outside that range as 512, and `migrate_preview_size_unit` resets one to 512: an older site stored a different unit in this field. |
| `default_personal_quota` | Int, length 20 | | default 0 | Site default for a Personal root, in bytes. 0 is unlimited [010 §6]. |
| `shared_quota` | Int, length 20 | | default 0 | Site default for the Shared root, in bytes. 0 is unlimited [010 §6]. |
| `webdav_enabled` | Check | | default 0 | Site switch for the DAV mount. |
| `webdav_allowed_methods` | Small Text | | | The method allow-list [009 §12]. |

Dropped in Cleanup: `quota` (MB), `root_folder`, `thumbnail_prefix`,
`flat`, and the six S3 fields (`enabled`, `bucket`, `aws_key`,
`aws_secret`, `endpoint_url`, `signature_version`). Storage
configuration moves to `site_config` [011 §14].

### 3.14 `Drive Settings` (per user)

| Field | Fieldtype | Options | Flags | Meaning |
|---|---|---|---|---|
| `user` | Link | User | unique 1 | Naming: `field:user`. |
| `auto_detect_links` | Check | | default 0 | |
| `webdav_enabled` | Check | | default 0 | Per-user DAV opt-in [009 §11]. |
| `writer_settings` | JSON | | | |

Dropped in Cleanup: `quota` (its value moves to the user's Personal root
`quota_bytes`) and `user_folder` (the Personal root replaces it)
[010 §6, 011 §12].

### 3.15 Kept and retargeted

| Doctype | Change |
|---|---|
| `Drive DAV Lock` | `entity` retargets from `File` to `Drive Node`. Fieldname and values unchanged. Rest of the shape unchanged: `token` (unique, autoname), `owner_user`, `lock_root`, `owner_xml`, `scope`, `depth`, `timeout_seconds`, `expires_at`. Indexes: `entity`, `owner_user`, `expires_at`, all `search_index: 1` as today. |
| `Drive DAV Property` | `entity` retargets to `Drive Node`. `ns`, `prop_name`, `value_xml` unchanged. Index: `entity`, `search_index: 1`. |
| `Drive Legacy Route` | `entity` retargets to `Drive Node`. `old_id` stays Data, unique, the autoname field. |

### 3.16 Dropped in Cleanup

`Drive Permission`, `Drive Entity Activity Log`, `Drive Token`,
`Writer Template`, `Writer Version`, `Writer Doc Version`,
`Sheet Snapshot` [011 §14, 012 §6]. `Writer Doc Version` is the child
table behind `Writer Document.versions`; it goes with that field. `Drive Entity Log` is renamed to `Drive Recent` in Build,
pre-model-sync [011 §13].

`Drive User Invitation` and `Account Request` are kept. Their only callers
are the `suite.drive.api.product` methods, which Cleanup deletes (§11.7),
and the Suite invitation resource over the framework's `User Invitation`
replaces them. Cleanup keeps both tables and their rows, removes their
permission hooks, and leaves each doctype with its standard role
permissions. Their controllers must not import a deleted module. Faris
chose to keep the data on 2026-09-29 [unified frontend ticket 017].

### 3.17 Blob references, for the framework GC

Ticket [003] fixes the rule: a blob is live while some Link field with
`options: File Blob` names it. Drive's columns are four:

| Column | Doctype |
|---|---|
| `blob` | `Drive Node` |
| `blob` | `Drive Node Version` |
| `blob` | `Drive Node Preview` |
| `source_blob` | `Drive Node Preview` |

All four carry `search_index: 1`, so each is one indexed probe per
candidate blob. Ticket [003] names two columns, `Drive Node.blob` and
`Drive Node Blob.blob`. Ticket [006 §2] retired the working name
`Drive Node Blob` and split it into `Drive Node Version` and
`Drive Node Preview`. [006 §6] confirms that the meta-driven GC counts
both. Drive's tests assert that all four columns appear in
`frappe.storage.gc.blob_reference_columns()` (§13.1).

---

## 4. Roles and principals

### 4.1 The ladder

Strict. A higher role contains every lower one, so there are no
skip-level holes and `upload` without `read` is unrepresentable
[002].

```python
# suite/drive/_core/roles.py
NONE = 0  # a stored deny
READ = 10
COMMENT = 20
UPLOAD = 30
EDIT = 40
MANAGE = 50

ROLES = (NONE, READ, COMMENT, UPLOAD, EDIT, MANAGE)
```

Gaps of 10 leave room for later named levels [002].

### 4.2 Verbs per level and kind

Each level includes everything below it [002].

| Level | Folder | File | Content document |
|---|---|---|---|
| READ | list children, search, ZIP download | download, preview | open read-only, export |
| COMMENT | nothing direct; inheritable only | comment | comment |
| UPLOAD | create children | nothing direct | nothing direct |
| EDIT | rename, move, trash, restore own trashing | + replace bytes, take a version | + edit in its app |
| MANAGE | grant, deny, revoke, revoke-below, restore anyone's trash, purge | same | same |

- A move also needs UPLOAD at the destination folder.
- EDIT holds move and trash. EDIT already overwrites content, so a higher fence buys nothing.
- MANAGE alone purges. Retention empties trash whatever the role.
- A trashed document opens read-only. Edits and comments are refused [005].

Root nodes support READ listing, UPLOAD child creation, EDIT rename, and
MANAGE grant administration. The ordinary folder move/trash/restore/copy/
purge verbs do not apply to root nodes. Root metadata administration uses
its existing Suite Admin rules (§11.2).

### 4.3 Framework ptype mapping

```python
PTYPE_ROLE = {
    "read": READ,
    "select": READ,
    "create": UPLOAD,  # answered against the destination folder
    "write": EDIT,  # trash and restore are state writes
    "delete": MANAGE,  # permanent
    "share": MANAGE,
}
DEFAULT_PTYPE_ROLE = EDIT  # unknown ptype, parity with today's fallback
```

`create` has no meaning on the row being inserted, so it is answered
against the parent [002].

### 4.4 Principal spellings

| Spelling | Meaning | Own or open |
|---|---|---|
| `<email>` | one User | own |
| `$GROUP:<name>` | one User Group | own |
| `$GENERAL` | any signed-in user | own |
| `$PUBLIC` | anyone at all, Guest included [007 §1] | open |
| `$LINK:<token>` | whoever holds one secret; token 22 chars base62 [008 §1] | open |

"Own" principals are the ones a person carries by identity. "Open"
principals are the ones anyone can present. The split is the two passes
of §5.1, and it is structural: `Principals.own` and `Principals.open`
are separate tuples, never re-derived from the string at compose time.

A `$LINK:<token>` spelling is a credential. It travels in the
`X-Drive-Links` header and in the body of `POST /links/unlock`, never in a
URL: a link grant that exists is changed or removed through
`/grants/<id>`, by its row id (§11.2).

### 4.5 Creator grant

When a user whose effective role at the parent is below EDIT creates a
node, the engine writes one grant on the new node: that user, EDIT. No
row is written when the creator already holds EDIT, so personal roots
and EDIT-level members cost nothing [002].

An upload through an UPLOAD link writes no creator grant. The grant would name the token, and every holder would edit and trash every upload [008 §5].

Rejected: UPLOAD that includes content edit (the name lies); strict drop-in with no creator grant (hostile UX) [002].

Consequence that drives the API: revoke must offer "delete this principal's grants below this path", or eviction half-works: a grant below keeps its access (§5.10).

### 4.6 Session principals

```python
# suite/drive/_core/principals.py


@dataclass(frozen=True)
class Principals:
    user: str
    own: tuple[str, ...]  # email, $GROUP:*, $GENERAL
    open: tuple[str, ...]  # $PUBLIC, $LINK:<token>...
    is_admin: bool

    def all(self) -> tuple[str, ...]:
        return self.own + self.open
```

The Frappe request adapter constructs it:

```python
# suite/drive/framework.py


def principals_for_request() -> Principals:
    user = frappe.session.user
    links = tuple(valid_link_principals(frappe.request.headers.get("X-Drive-Links")))
    if user == "Guest":
        return Principals(user, (), ("$PUBLIC", *links), False)
    own = (user, *(f"$GROUP:{g}" for g in _user_groups(user)), "$GENERAL")
    return Principals(user, own, ("$PUBLIC", *links), is_drive_admin(user))
```

- Group membership is read on every call and never cached, so adding or removing a member, or deleting a group, decides the next request. The query costs under a millisecond at a thousand memberships.

- A signed-in user sends the header too, so a link a colleague pasted works without signing out [008 §2].
- `is_drive_admin(user)` keeps today's rule: `Administrator`, or the `Suite Admin` role (`suite/drive/api/permissions.py:31`).
- A WebDAV session never adds a link principal. `open` is `("$PUBLIC",)` there [008 §9, 009 §11].

### 4.7 `X-Drive-Links` grammar

```
X-Drive-Links = link *( "," link )
link          = token [ "." exp "." mac ]
token         = 22( ALPHA / DIGIT )         ; base62
exp           = 1*10 DIGIT                  ; epoch seconds
mac           = 64 HEXDIG                   ; HMAC-SHA256, lowercase hex
```

`valid_link_principals` splits on `,` and checks the item count before
validation or deduplication. An absent or empty header contributes no links.
More than 20 supplied items raises `frappe.ValidationError`, mapped to HTTP
400, with a clear limit error. Do not truncate the header or process a
partial set. Duplicate and malformed items count toward the supplied-item
limit, so filtering cannot bypass it.

Within the limit, trim each item, split on `.` into at most three parts,
and drop malformed items. Return `$LINK:<token>` for each surviving item.
The unlock-ticket check runs later in the engine because it needs the grant row.

Accepted on 2026-09-05 in [accepted decisions](#accepted-decisions): send only
codes relevant to the current operation, with an initial limit of 20 and an
explicit error when exceeded. This replaces silent truncation. The limit
is an initial design choice, not a benchmark result. Client selection is
defined in §6.2.

### 4.8 Unlock ticket

A password link needs one proof. The proof is stateless [008 §3].

```python
TICKET_CONTEXT = b"suite-drive-link-ticket"
TICKET_TTL = 30 * 24 * 3600  # 30 days


def ticket_key() -> bytes:
    from frappe.utils.password import get_encryption_key

    return hashlib.sha256(TICKET_CONTEXT + b":" + get_encryption_key().encode()).digest()


def make_ticket(token: str, password_hash: str, exp: int) -> str:
    payload = f"{token}|{password_hash}|{exp}"
    mac = hmac.new(ticket_key(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{exp}.{mac}"


def ticket_ok(token: str, password_hash: str, exp: str, mac: str) -> bool:
    if not exp.isdigit() or int(exp) < int(time.time()):
        return False
    return hmac.compare_digest(make_ticket(token, password_hash, int(exp)), f"{exp}.{mac}")
```

- The hash is an input, so a password change or a rotation kills every ticket at once [008 §3].
- Each request costs one HMAC, never a passlib verify.
- A bare token on a password grant matches nothing. The node answers `DriveLocked` (401), not 403 [014 §5].
- No row is written anywhere.

### 4.9 Suite Admin bypass and privacy

Superseded in part by [Drive ADR 0001](../../suite/drive/docs/adr/0001-suite-admin-administers-but-does-not-edit.md).
A Suite Admin passes every check that needs MANAGE at every node: sharing,
restoring what someone else trashed, and deleting for good. It resolves before
grants, so no deny touches it. Below MANAGE the admin's effective role is the
one their grants give: reading, commenting, uploading, and editing need a real
grant. `access.holds_without_grant` is the one place this rule lives. The
`Administrator` account and Drive's own workflows (`Principals.is_system`) keep
MANAGE everywhere, and `explain()` reports their source as `system`.

Two guardrails bind the admin as well: no `$PUBLIC` grant and no
`$LINK` grant on a root node (`kind=root`) [007 §5, 008 §9].

**Privacy statement.** A Suite Admin does not read a Personal root's content, an Archived root's content, or anything else without a grant. To read it, they grant themselves a role, and that grant change is recorded. Offboarding does not need a read: the retained-content transfer moves a disabled user's content with Drive's own authority and records the admin as actor (ADR 0001).

Rejected: `$ROLE:Suite Admin` grant rows. A row per root that must always exist and never be denied rebuilds the bypass out of data, with an outage for every missed row [002].

---

## 5. Permission engine

`suite/drive/_core/access.py`. Every query below is exact. Every one runs
against the indexes in §3.

### 5.1 Two-pass resolution

The rule [008 §4]:

1. Own principals (email, `$GROUP:*`, `$GENERAL`). The highest role wins,
   from any depth and any principal. A deny cuts off every grant it
   outranks: all grants on the folders above it and, on its own node, the
   grants of the same or a wider principal (email, then group, then
   `$GENERAL`). A grant nearer the node, or for a narrower principal beside
   the deny, still counts. When a deny cuts off all of them, the answer is 0
   and pass 2 does not count. The one exception is a `$GENERAL` deny with a
   pass 2 grant nearer the node and no deny naming the person or a group
   behind it: pass 2 then counts.
2. `$PUBLIC` and every valid `$LINK:*` resolve together. The highest role
   wins. A `$PUBLIC` deny cuts off the grants on the folders above it.
3. The answer is the higher of pass 1 and pass 2.

A lower grant never lowers anyone, and neither does a link. A deny naming a person or a group beats a link anywhere below it. A `$GENERAL` deny only beats a link it is nearer than or beside. A `$PUBLIC` deny nearer the node cuts link holders of a folder above.

This replaced nearest-wins, under which the grant nearest the node decided and
a lower share beside or below a higher one took access away [ADR 0003].

Rejected: one pass over all principals. Presenting a link then lowers the
visitor, and one file has two answers depending on the header. Rejected:
"links only fill gaps". Links then do nothing for members, and nothing on
published content [008 §4].

The chain and the accumulator:

```python
# suite/drive/_core/access.py


def chain_ids(node: dict) -> list[str]:
    """Root first, node last. Zero queries. At most 42 ids."""
    if node["kind"] == "root":
        return [node["name"]]
    ids = [node["root"]]
    if node["path"]:
        ids.extend(node["path"].strip("/").split("/"))
    ids.append(node["name"])
    return ids


def own_tier(principal: str, user: str) -> int:
    if principal == user:
        return 0
    if principal.startswith("$GROUP:"):
        return 1
    return 2  # $GENERAL


@dataclasses.dataclass(frozen=True)
class Offer:
    principal: str
    role: int
    depth: int
    rank: tuple[int, int]  # orders a grant against a deny, nothing else


def _deciding(offers: list[Offer]) -> list[Offer]:
    """The highest offers no deny cuts off, or the deny when it cuts off all."""
    deny = max((o.rank for o in offers if o.role == NONE), default=None)
    standing = [o for o in offers if deny is None or o.rank > deny]
    if not standing:
        return [o for o in offers if o.role == NONE and o.rank == deny]
    highest = max(o.role for o in standing)
    return [o for o in standing if o.role == highest]


@dataclasses.dataclass
class Acc:
    """The grants one person holds on one node's chain."""

    own_offers: list[Offer]
    open_offers: list[Offer]

    def offer(self, principal: str, role: int, depth: int, p: Principals) -> None:
        if principal in p.own:
            rank = (depth, -own_tier(principal, p.user))
            self.own_offers.append(Offer(principal, role, depth, rank))
        else:
            self.open_offers.append(Offer(principal, role, depth, (depth, int(role > 0))))

    def answer(self) -> int:
        # `own()` and `open()` are `_deciding` over each list. `open()` applies
        # the `$GENERAL` deny exception, and is empty under a named deny.
        return max(role_of(self.own()), role_of(self.open()))
```

The result must not depend on row order.

### 5.2 Point check for one node

Used by the autosave check, by byte serving, and by `require()`.

```sql
SELECT node, principal, role
FROM `tabDrive Grant`
WHERE node IN %(chain)s
  AND principal IN %(principals)s
  AND (expires_on IS NULL OR expires_on > %(now)s)
```

Index: `grant_node_principal`. At most 42 chain ids, and the principal
list is the caller's own principals plus `$PUBLIC` plus at most 20
links. When the node asked for is Trashed, the links are dropped from that
list before the query runs (§6.10), so no link row is a candidate.

```python
def effective_role(node: dict, p: Principals) -> int:
    if p.is_admin:
        return MANAGE  # resolved before grants
    if node["state"] == "Trashed":
        p = p.without_links()  # §6.10
    chain = chain_ids(node)
    depth = {node_id: i for i, node_id in enumerate(chain)}
    rows = frappe.db.sql(
        POINT_SQL,
        {
            "chain": chain,
            "principals": p.all(),
            "now": frappe.utils.now(),
        },
        as_dict=True,
    )
    acc = Acc()
    for row in rows:
        acc.offer(row.principal, row.role, depth[row.node], p)
    return acc.answer()


def check(node: dict, need: int, p: Principals) -> bool:
    return effective_role(node, p) >= need


def require(node: dict, need: int, p: Principals) -> None:
    role = effective_role(node, p)
    if role >= need:
        return
    if role < READ:
        raise DriveNotFound(node["name"])  # unreadable is never 403
    if locked_link_in_play(node, p):
        raise DriveLocked(node["name"])
    raise DriveForbidden(node["name"], need)
```

`require` hides an unreadable node behind 404, on every surface. WebDAV
does the same [009 §2].

### 5.3 Folder page: three queries

The children window, the grants on the parent chain, and the grants on the
page's child ids [design].

```sql
-- 1. the child window. Index: node_parent_page (parent_node, state, title)
SELECT name, parent_node, root, path, title, kind, state, blob, size, mime, url,
       content_doctype, content_docname, content_modified,
       is_template, owner, creation, modified
FROM `tabDrive Node`
WHERE parent_node = %(parent_node)s AND state = 'Active' AND is_template = 0
ORDER BY title
LIMIT %(limit)s OFFSET %(offset)s

-- A root page uses this exact query with parent_node = root_node_id.
-- The parent index is the baseline; any extra index requires measurement (§3.1).

-- 2. grants on the parent chain (root ... parent). Index: grant_node_principal
SELECT node, principal, role
FROM `tabDrive Grant`
WHERE node IN %(chain)s
  AND principal IN %(principals)s
  AND (expires_on IS NULL OR expires_on > %(now)s)

-- 3. the same query again, with %(child_ids)s in place of %(chain)s
```

Composing the rows into one role per row:

```python
def effective_roles(chain: list[str], child_rows: dict[str, list], chain_rows, p) -> dict[str, int]:
    """The batch check. One role per child id, from the two grant queries."""
    depth = {node_id: i for i, node_id in enumerate(chain)}
    return {
        child_id: _resolve_rows([*chain_rows, *rows], {**depth, child_id: len(chain)}, p)
        for child_id, rows in child_rows.items()
    }
```

The caller drops every row whose role is below READ and returns the rest.
`expand=access` adds the role and the derived flags to each row (§11).

The child window always sorts folders before non-folders, in every
`order_by`. `order_by` is the stable secondary order, and every form ends
with the node id as its final tie-breaker. There is no server-side grouping:
the Files area dropped it, and a client that wants groups builds them over
the rows it holds. The former `group_by` parameter was removed before the
API froze [Faris, 2026-10-02; A4, 2026-10-03].

`type=` is a comma-separated list of types, such as `type=pdf,image`, and
keeps the nodes of any of them. The types are `folder`, `document`,
`spreadsheet`, `presentation`, `pdf`, `image`, `video` and `audio`. Folders
match on kind.
PDFs, images, video and audio match on the stored mime, the same way the
listing picks an icon. The three document types match the content doctypes
whose `ContentTypeSpec.listing_type` names them, so Drive core never names an
app's doctype. They also match an uploaded file of that type by its mime, as
the legacy `MIME_LIST_MAP` did: Word, OpenDocument text, Pages and AbiWord
files are `document`; Excel, OpenDocument spreadsheet, Numbers and CSV files
are `spreadsheet`; PowerPoint, OpenDocument presentation and Keynote files are
`presentation`. `nodes.DOCUMENT_FILE_MIMES` lists the mimes. Every value is checked, and one unknown value refuses the
whole request (400). The filter is part of the
child-window SQL, before `LIMIT` and `OFFSET`, so picker and filtered pages do
not become short because other rows occupied the window. Permission filtering
still runs after the SQL window.

**Preview URLs are opt-in.** A page mints them only when the caller asks
for `expand=preview` (§9.2, §11.3). Ticket [006 §4] has the folder listing
mint a URL for every row; ticket [014 §7] makes `preview` an `?expand=`.
No amendment resolves the two, so the later ticket wins.

**Cursor window.** The cursor is opaque and holds the offset today [014 §6]. Page size is 60 rows by default and 200 at most. The permission filter runs after the SQL window, so a window of 60 can return fewer than 60 rows. The handler returns what it has and sets `next_cursor` to `offset + <rows in the window>`, not `offset + <rows returned>`. `next_cursor` is null when the window came back short. The client pages until then (§11).

Rejected: pushing the grant join into the child query. It re-opens the index frozen by [004] [014 §6].

One PROPFIND Depth 1 costs the same three queries, plus one dead-property
fetch and one lock fetch [009 §12]. `suite/drive/webdav/perms.py` is deleted:
this batch is the engine now.

### 5.4 Shared with me: grant roots

A grant root is the topmost node at which a grant names one of the
caller's own principals. What lies below it is reached through it and is
never listed on its own.

```sql
SELECT g.node AS name, n.root, n.path, n.title, n.kind, n.content_doctype,
       n.content_docname, n.size, n.mime, n.content_modified, n.owner
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
JOIN `tabDrive Root` r ON r.name = n.root
WHERE g.principal IN %(own)s
  AND g.role > 0
  AND (g.expires_on IS NULL OR g.expires_on > %(now)s)
  AND n.state = 'Active'
  AND n.kind <> 'root'
  AND n.is_template = 0
  AND r.state = 'Active'
  AND n.root <> %(my_personal_root)s
ORDER BY n.title
LIMIT %(limit)s OFFSET %(offset)s
```

Index: `grant_principal` drives it; the node and root rows come by
PRIMARY key. Benchmarked at 8.5 ms [design].

Four things the query shape does on its own:

- `n.kind <> 'root'` explicitly excludes root nodes. The Personal and
  Shared roots keep their own entry points; the node join no longer excludes them.
- `own` only. Links and `$PUBLIC` put nothing in your shared list.
- `n.root <> my_personal_root` drops the creator grants the engine wrote on the caller's own nodes (§4.5).
- `r.state = 'Active'` keeps archived roots out. They have their own view (§5.5).

Two Python passes finish it:

```python
def shared_with_me(rows, p) -> list[dict]:
    ids = {row.name for row in rows}
    # 1. keep only the top grant: drop a node that has an ancestor in the set
    roots = [row for row in rows if not (set(chain_ids(row)) - {row.name}) & ids]
    # 2. a deny nearer the node can still cut it; resolve the survivors
    return [row for row in roots if effective_role(row, p) >= READ]
```

Pass 2 costs one point query per surviving root. The count is the number
of things shared with one person, not the number of nodes.

### 5.5 Archived roots view

Offboarding archives a root in place, so its content stays reachable by
whoever held a grant inside it [001].

```sql
SELECT DISTINCT r.node AS root, r.user, r.used_bytes, r.quota_bytes
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
JOIN `tabDrive Root` r ON r.node = COALESCE(n.root, n.name)
WHERE g.principal IN %(own)s
  AND g.role > 0
  AND (g.expires_on IS NULL OR g.expires_on > %(now)s)
  AND r.state = 'Archived'
```

Index: `grant_principal`, then PRIMARY key lookups. A Suite Admin
instead reads every archived root:

```sql
SELECT name AS root, user, used_bytes, quota_bytes
FROM `tabDrive Root`
WHERE kind = 'Personal' AND state = 'Archived'
```

Index: `root_kind (kind, state)`.

When the caller can READ the archived root node, opening it uses the
ordinary children query. Otherwise use §5.4 with `r.state = 'Archived'` and
`n.root = %(root)s` to show the caller's grant roots inside it. The latter
retains `n.kind <> 'root'`. This preserves grants on root nodes as well as
grants on descendants. Root entry-point discovery uses metadata archive
state; root nodes are not surfaced by general node listings [001].

### 5.6 Trash view

Only the trash roots are listed. A node trashed as part of a subtree
carries the same `trash_root` and is reached by opening it.

A trashed folder opens read-only to a caller whose own grants reach it.
A share link does not reach it (§6.10), and Trash lists nothing to a caller
who holds only a link. Its children page lists the children
that share its `state` and `trash_root`, which are the nodes trashed with
it; child counts follow the same rule. A child trashed earlier on its own
has its own `trash_root`, so it is listed only here, at the top of Trash,
and not inside the folder it was in. An Active folder lists its Active
children, as before. Every row inside a trashed folder is part of its trash
root's subtree, so none of them can be restored or purged on its own; the
client names the trash root and offers its Restore (§8.8).

```sql
SELECT name, title, kind, size, mime, trashed_at, owner
FROM `tabDrive Node`
WHERE root = %(root)s
  AND state = 'Trashed'
  AND trash_root = name
ORDER BY trashed_at DESC
LIMIT %(limit)s OFFSET %(offset)s
```

Index: the root-leading `node_subtree` index can give the root range; the
optional `node_root_page` candidate is subject to §3.1's measurement.
`state` and `trash_root = name` filter rows. `ORDER BY trashed_at` is a
filesort over the root's trashed rows only. Rows then run through
`effective_roles`, with the chain taken from each row's own `path`, and
rows below READ are dropped.

The daily purge sweep runs the same range per root:

```sql
SELECT name FROM `tabDrive Node`
WHERE root = %(root)s AND state = 'Trashed' AND trash_root = name
  AND trashed_at < %(cutoff)s
```

`cutoff` is 30 days back, as today
(`suite/drive/api/scripts.py:107`).

### 5.7 Tree-wide search

Matches first, then one grant query over the ancestor-id union of the
page [design].

```sql
-- 1. matches. No index: a leading-wildcard LIKE cannot use one.
SELECT name, title, root, path, kind, mime, size, content_modified, owner
FROM `tabDrive Node`
WHERE state = 'Active'
  AND kind <> 'root'
  AND is_template = 0
  AND root IN %(visible_roots)s
  AND title LIKE %(term)s              -- '%<term>%'
ORDER BY modified DESC
LIMIT %(limit)s OFFSET %(offset)s
```

`visible_roots` is the caller's Personal root, the Active Shared root,
and every root named by §5.4 and §5.5. It is computed once per request.
Measured at 64.6 ms for 643 hits over 250k nodes [design]; the same
LIKE shape ships today (`suite/drive/api/list.py:216`).

```python
# 2. one grant query over the union of every match's chain
union, depths = set(), {}
for row in matches:
    chain = chain_ids(row)
    depths[row.name] = {node_id: i for i, node_id in enumerate(chain)}
    union.update(chain)

rows = frappe.db.sql(
    POINT_SQL,
    {
        "chain": list(union),
        "principals": p.all(),
        "now": frappe.utils.now(),
    },
    as_dict=True,
)
by_node = collections.defaultdict(list)
for row in rows:
    by_node[row.node].append(row)

visible = []
for match in matches:
    acc = Acc()
    for node_id, depth in depths[match.name].items():
        for row in by_node.get(node_id, ()):
            acc.offer(row.principal, row.role, depth, p)
    if acc.answer() >= READ:
        visible.append(match)
```

The union is at most 42 ids per match and deduplicates hard, because
matches share ancestors. One query per page, whatever the hit count.

`expand=breadcrumbs` reuses that ancestor-id union. It fetches every ancestor
title in one query for the page, then builds each visible row's ordered trail
in memory. It never issues one ancestor query per match.

### 5.8 `explain`

The grant rows are the explanation [design].

```python
def explain(node: dict, p: Principals) -> dict:
    """Every row that could decide this node, ordered, with the winner marked."""
    if p.is_admin:
        return {"role": MANAGE, "source": "site admin", "rows": []}
    chain = chain_ids(node)
    depth = {node_id: i for i, node_id in enumerate(chain)}
    rows = frappe.db.sql(EXPLAIN_SQL, {"chain": chain, "now": frappe.utils.now()}, as_dict=True)
    acc = Acc()
    for row in rows:
        if row.principal in p.all():
            acc.offer(row.principal, row.role, depth[row.node], p)
    out = [
        {
            "node": row.node,
            "depth": depth[row.node],
            "principal": row.principal,
            "role": row.role,
            "expires_on": row.expires_on,
            "pass": 1 if row.principal in p.own else 2,
            "held": row.principal in p.all(),
            "winner": (row.principal, depth[row.node]) in acc.winners(),
        }
        for row in sorted(rows, key=lambda r: (-depth[r.node], r.principal))
    ]
    answer = acc.answer()
    return {"role": answer, "source": "grant" if answer else "none", "rows": out}
```

`EXPLAIN_SQL` is the point query without the `principal IN` filter, so
the answer shows the rows the caller does not hold as well. `explain`
needs MANAGE at the node, like the share dialog it feeds (§11).

### 5.9 Grant

```python
def grant(node_id: str, principal: str, role: int, p: Principals, *,
          expires_on: datetime | None = None, password: str | None | Keep = KEEP,
          send_to: str | None = None, notify: bool = False) -> dict:
```

`password` is a patch: `KEEP` (the default, an omitted field over HTTP)
leaves the stored hash, `None` clears it, and a string sets it. `role` and
`expires_on` are replaced on every write; `expires_on=None` clears the expiry
[issue 44, D20].

Refusal list, in order. Every refusal is a raise, and none of them
writes a row.

| # | Condition | Raises | Source |
|---|---|---|---|
| 1 | The target node does not exist | `DriveNotFound` | |
| 2 | The caller's effective role at the node is below MANAGE | `DriveForbidden` | [002] |
| 3 | `role` is not one of 0, 10, 20, 30, 40, 50 | `frappe.ValidationError` | |
| 4 | The principal spelling is not one of the five in §4.4 | `frappe.ValidationError` | |
| 5 | An `<email>` principal names no User, or a `$GROUP:` principal names no User Group | `frappe.ValidationError` | |
| 6 | `principal = '$PUBLIC'` and `role > READ` | `DriveForbidden` | [007 §2] |
| 7 | `principal = '$PUBLIC'` and the target is a root node (`kind=root`) | `DriveForbidden` | [007 §5] |
| 8 | `principal` starts with `$LINK:` and the target is a root node (`kind=root`) | `DriveForbidden` | [008 §9] |
| 9 | `principal` starts with `$LINK:` and `role > EDIT` | `DriveForbidden` | [002] |
| 10 | `password` is set and the principal is not a link | `DriveForbidden` | [008 §8] |
| 11 | `role = 0` and the principal is the `user` of the Personal root that contains the node (the root itself included); or the target is that root and `role < MANAGE` or `expires_on` is set, which would lower or expire the root's anchor grant | `DriveForbidden` | [002] |
| 12 | `expires_on` is in the past | `frappe.ValidationError` | |
| 13 | `send_to` is given and the principal is not the bare `$LINK`, or `send_to` is not exactly one bare email address | `frappe.ValidationError` | [issue 44, D21] |
| 14 | `notify` is true and the principal is not an `<email>` | `frappe.ValidationError` | [issue 44, D22] |

Refusals 7, 8 and 11 bind a Suite Admin as well.

Accepted in [accepted decisions](#accepted-decisions): refusals 3, 4, 5, and
12 raise `frappe.ValidationError`, mapped to HTTP 400 by the Drive adapter.
Verify the response shape and that failed requests leave no mutations.

What it does when nothing refuses:

1. When `principal == "$LINK"` with no token, mint one: 22 chars base62.
   The stored principal is `$LINK:<token>` [014].
2. Hash a string `password` with the same passlib context as User
   passwords [008 §3].
3. Upsert on `(node, principal)`: insert, or update `role` and
   `expires_on`, and `password_hash` only when `password` is not `KEEP`.
   Changing a link's expiry alone never clears its password [issue 44, D20].
   A new link minted with `send_to` stores the address in `sent_to`.
4. Write one activity row (§5.12). `has_password` describes the row after
   the write.
5. Return the row with `sent_to`. For a link, the response carries the URL
   `/l/<token>` [014; unified frontend ask D17].
6. With `send_to`, queue one share email to that address with the link URL.
   With `notify`, queue one share email to the user with `node_url(node)`
   (§9.5). Neither is stored as a flag, and a role 0 write sends none.

In the same transaction as step 3, a deny on `$GENERAL` or a `$GROUP:`
principal on a node inside a Personal root, the root itself excepted, keeps
that root's `user` at MANAGE on the node. A deny cuts
off the anchor grant above it (§5.1). When their role there is
below MANAGE after the write, their own row on the node is raised to MANAGE
with no expiry, or a new row at MANAGE is inserted when they have none.
Administrator's root, which holds the shipped templates (§8.10), is skipped,
because Administrator holds every right without a row. This row writes no
activity row: the owner's own access is not news (§5.12).

One outsider address means one link: two sends to the same address mint two
rows [unified frontend spec §7.8].

There is no grant ceiling. A MANAGE holder may set any role up to
MANAGE. Self-removal is allowed, self-lockout included [002].

Rejected: `exceeds_grant_ceiling`
(`suite/drive/api/permissions.py:210`). With one ordered role and
MANAGE as the only granting right, it has nothing left to police [002].

Publish uses `grant` with principal `$PUBLIC` and role READ. Removing a
local public grant uses `revoke`; explicitly denying public access uses
`grant` with role NONE. All require MANAGE. The UI must distinguish removal
from denial, including when access is inherited (§5.10).
There is no publish activity verb or separate publish capability [007 §3].

### 5.10 Revoke and revoke-below

```python
def revoke(node_id: str, principal: str, p: Principals) -> None
```

Refusals: 1 and 2 of §5.9, and removing a Personal root's anchor row
(refusal 11). A node's `owner` has no row of their own that is kept: the
creator grant is an ordinary grant that whoever manages the node may lower
or remove. It deletes the row and writes one `share_remove` activity row.

**Remove a grant or explicitly deny access.** Accepted on 2026-09-05 in
[accepted decisions](#accepted-decisions): these are separate user actions.
Removing a grant must not automatically create a deny, even if access remains.

- **Remove this grant:** call `revoke`. Inherited access can remain. Removing
  an explicit deny can reveal an inherited positive grant again.
- **Deny access here:** call `grant` with role NONE. This requires an explicit
  user action and retains the grant validation rules, including the personal
  root owner's deny protection.
- Show local grants and inherited access distinctly. After removal, display
  the effective access and its source instead of promising that all access ended.
- Apply the same distinction to `$PUBLIC`. Removing its local row may leave
  the node publicly readable through an ancestor. Denying public access here
  is a separate explicit action. Do not label simple removal as guaranteed
  unpublishing when an inherited public grant remains.

The DELETE endpoint calls `revoke` only. The PUT endpoint with `{role: 0}`
performs an explicit deny (§11.2). The proposed automatic `revoke_or_deny`
workflow is not part of the accepted contract. Frontend labels and actions
must preserve this distinction; compatibility shims must not synthesize a deny.

Nothing is notified. Composites re-check on every render, and signed
`/f/` URLs already minted expire on their own clock [007 §6].

```python
def revoke_below(node_id: str, principal: str, p: Principals) -> int
```

Needs MANAGE at `node_id`. It deletes the principal's grants on the node
and on every node below it, in one statement:

```sql
DELETE g FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
WHERE g.principal = %(principal)s
  AND (n.name = %(node)s OR
       (n.root = %(root)s AND (%(is_root)s OR n.path LIKE %(prefix)s)))
```

`root` is the effective root id (§3.1), and `is_root` means the origin is
its root node. For a non-root origin, `prefix` is `child_path(node)` (§8.7)
plus `%`. A root origin matches its own row plus every node with that
`root` id, without relying on a root id inside `path`. Index:
`node_subtree (root, path)`. It writes one `share_remove` activity row
on the origin node with `detail.scope = "below"` and
`detail.rows = <deleted count>`, and returns that count.

This is the eviction operation the creator grant makes necessary: a
creator grant sits below the folder you are revoking at, and
keeps giving access there [002].

### 5.11 Rotate and unlock

```python
def rotate_link(grant: str, p: Principals) -> dict
```

It takes the `Drive Grant` name, as [014] asked, and reads `node` and
`principal` from the row. The HTTP route is `POST /grants/<id>/rotate`
(§11.2).

Needs MANAGE at the grant's node. It refuses a principal that is not
`$LINK:*`. It mints a new
22-char token and updates the row in place, keeping `role`,
`password_hash`, and `expires_on`. One activity row: `share_edit`, with
`detail.old_principal` and `detail.new_principal`. Every ticket for the
old token dies, because the token is an input to the HMAC (§4.8)
[008 §8].

```python
def unlock_link(token: str, password: str) -> dict
```

No role is needed: the password is the proof. It reads the grant by
`principal = '$LINK:<token>'` (index `grant_principal`), verifies the
passlib hash, and returns `{"ticket": make_ticket(...), "expires": exp}`,
valid 30 days; `expires` is the ticket's Unix expiry. It writes no row anywhere. Rate limit in §6.3. It raises
`DriveLinkExpired` when the grant is past `expires_on`, and
`DriveNotFound` when the token names no grant.

After a `grant`, a `revoke` that removed a row, a `revoke_below` or a
`rotate_link`, each document at or below the node calls its content type's
`access_changed(node)` (§10.1) once the request commits. The app uses it to
make open tabs check their access again. A failing callback is logged and
never undoes the write.

### 5.12 The activity row a grant write produces

Every insert, update, or delete of a `Drive Grant` writes exactly one
activity row [007 §7]. The one exception is the Personal root user's own
MANAGE row that `grant` writes or raises after an Everyone or group write
inside their root (§5.9); it writes none.

| Grant write | `action` | `detail` |
|---|---|---|
| new row | `share_add` | `{"principal", "old_role": null, "new_role", "expires_on", "has_password"}` |
| role, expiry, or password changed | `share_edit` | `{"principal", "old_role", "new_role", "expires_on", "has_password"}` |
| rotate | `share_edit` | `{"old_principal", "new_principal", "new_role", "expires_on", "has_password"}` |
| row deleted | `share_remove` | `{"principal", "old_role", "new_role": null}` |
| `revoke_below` | `share_remove` | `{"principal", "scope": "below", "rows"}` |

Other columns: `node` is the target node, including a root node, `actor` is
the session user, `at` is now, `via_link` is set when a link decided the
caller's own right, `client` is the User-Agent on WebDAV only.

Publishing and removing a local public grant produce `share_add` and
`share_remove` rows whose
principal is `$PUBLIC`. The UI labels them. There is no publish verb
and no system actor, because no path skips the check [007 §7].

Today `share()` and `unshare()` (`suite/drive/overrides/file.py:184` and
`:237`) write no activity row at all, although `Drive Entity Activity Log`
declares `share_add`, `share_edit`, and `share_remove` [007 §7].

### 5.13 List predicates

Four helpers carry the engine into the framework's permission hooks:
`doc_has_permission`, `doc_query_conditions`, `satellite_has_permission`,
and `satellite_query_conditions`. Their signatures are the framework's and
are frozen in §10.3. Each resolves through
`node_content (content_doctype, content_docname)` and the grant table. The
hook wiring and the SQL fragment are in §10. There is no "document without a
node" fallback: under [005 §5] that state cannot exist, so it is an error.

---

## 6. Share links and publishing

### 6.1 A link is a grant with a clear token

Principal `$LINK:<token>`, token 22 chars base62, about 128 bits, stored in
clear in `Drive Grant.principal` [008 §1]. The share dialog must show the URL
again, the engine matches `principal IN (...)`, and the grants table is
already the trust root. Many links per node, one row each: a READ link and an
UPLOAD link on one folder are both legitimate. A link grant on a folder
reaches everything below it, and a deny naming a link principal on a child is
an ordinary grant row [008 §10].

Rejected: a hashed token (the URL can then be shown once only); one link per
node [008 §1].

### 6.2 Transport is stateless

The URL `/l/<token>` seeds the client. The server resolves the grant,
redirects to the node's address, and seeds the token in the URL fragment
(`#link=<token>`), so the node id never appears in a shared URL and a rotation
changes the URL [008 §9]. The address comes from `node_url`, on the Drive
Python interface. It reads `suite_flip_files` from the site config: with the
key on, a folder or a root opens at `/drive/f/<id>` and every other kind at
`/d/<id>`; with it off, every kind opens at `/drive/g/<id>` [unified frontend
ask D24]. The SPA keeps tokens in `localStorage`, associated with the file or
folder resolved by each link.

Accepted on 2026-09-05 in [accepted decisions](#accepted-decisions): the browser
sends only link codes relevant to the current operation in `X-Drive-Links`.
It must not attach every remembered code to every API request.

- Ordinary browsing uses the active share link. A folder link accompanies
  requests for its descendants while browsing through that link.
- Requests combining separately shared content include the relevant codes
  for those targets. Remembered target information helps select codes; it
  does not replace server authorization of each requested node.
- Unrelated API calls do not receive remembered share-link codes.
- Each request stays within the 20-item limit (§4.7). Composite content
  requiring more codes is loaded in smaller groups (§6.6).

Client target association, scoped header selection, and composite grouping
are frontend dependencies to name during ticketing. They must accompany
adoption of this contract; older clients sending their entire token store
can receive the explicit limit error. No adapter may silently trim the set.

Rejected: a signed cookie (a cookie-held capability rides forged cross-site
requests, and Guest has no CSRF token); a server-side link-session doctype
[008 §2].

### 6.3 Password unlock

`password_hash` uses the same passlib context as User passwords.
`unlock_link(token, password)` (§5.11) returns the ticket of §4.8.

Rate limit, per token, in the site cache: **5 failures in 15 minutes**, then a
**15-minute lockout**. The counter key is `drive:link_unlock:<token>`, and a
success clears it. The failure that sets the lockout answers 429, as does every
attempt during it, with `Retry-After` set to the seconds left (§11.2). The shape follows the framework's login-attempt tracker
[008 §3].

A node reached through a password link with no ticket answers `DriveLocked`
(401), a distinct response, never a 403 [014 §5].

### 6.4 Rotate and expiry retention

Rotate is one operation: new token, same role, password, and expiry, one
activity row naming the old and the new principal (§5.11). It changes the URL
and kills every unlock ticket [008 §8].

`expires_on` is a column on every grant, any principal. The engine filters it
on every read. An expired grant is inert, including an expired deny.

Accepted on 2026-09-05 in [accepted decisions](#accepted-decisions): retain all
expired grants, including share-link grants. Expiration must not delete a row.
There is no expired-grant cleanup job and no retention deadline for expired
grants. Activity rows remain under their existing lifecycle rules.

An expired link remains distinguishable from an unknown link and returns
`DriveLinkExpired` where the link API specifies that response. Keeping its
row does not make its token or unlock ticket authorize access.

Explicit grant removal and the target's normal purge cascade still apply.
This decision removes deletion caused by expiration; it does not make grant
rows immutable. No standalone `expires_on` index is needed for the removed
sweep. Access queries continue to filter expiration on their grant candidates.

### 6.5 `$PUBLIC` rules

- Every session holds `$PUBLIC`, Guest included [007 §1].
- A published node is one grant row `(node, $PUBLIC, READ)`. No node flag, no second table.
- `$PUBLIC` caps at READ. Anonymous comment, upload, or edit rides a `$LINK:<token>` grant, which has a password, an expiry, and a rotation [007 §2].
- A `$PUBLIC` grant on a folder publishes everything below it. A `$PUBLIC` deny nearer the node wins [007 §5].
- A `$PUBLIC` grant naming a root node (`kind=root`) is invalid for everyone, Suite Admin included. Publishing a folder under the root is the supported way to publish many nodes [007 §5].
- MANAGE publishes. There is no app-declared publish capability and no Drive workflow that skips the check [007 §3].
- Removing the node's own `$PUBLIC` grant deletes only that row. Inherited
  public access can remain. Explicitly denying public access writes role 0
  through a separate user action. Both need MANAGE (§5.10; accepted decisions).

Stated consequence: in the Shared root (`$GENERAL UPLOAD`) a contributor holds
the creator's EDIT on a deck they made and cannot publish it. In a Personal
root the user holds MANAGE and can [007 §3].

Rejected: publish as a READ link (a stable public URL must then carry a
token); a `published` column on `Drive Node` (a second permission truth the
engine must OR in, and a deny cannot cut) [007 §1]; refusing unpublish under a
published folder; a publish hook in the content declaration [007 §6].

### 6.6 Composite decks

A composite deck is an ordinary deck. Rendering it for a viewer runs one READ
point check per referenced deck against that viewer's principals. Being named
by a composite grants nothing, and nothing is copied: the composite stays a
live view [007 §4, 012 §7].

- A private composite of private decks works for a team. A guest without
  relevant share-link codes sees only published references. Relevant codes
  can authorize separately shared references through the ordinary engine.
- For each readable reference, Drive inlines its slides and mints media links for that reference's own node (§6.8).
- The response marks a reference the caller cannot read instead of dropping it silently. The client decides whether to draw a placeholder [012 §7].

The client includes only codes relevant to the composite and the references
requested in that load. If the required codes exceed 20, load references in
smaller groups. Count the composite's own code when it is needed for a group.
Every group still authorizes the composite and its requested references.
Grouping must not expose an unreadable reference or silently omit one.
The grouped-load API and frontend orchestration must be specified together
during ticketing, preserving the per-reference READ checks above.

The save-time rule "every reference must be public" becomes the ordinary read
check: you may reference what you can read
(`suite/slides/doctype/presentation/presentation.py:35-40` goes, and the
forced-public row at `:47-61` with it) [007 §3].

### 6.7 Collab re-check and guest identity

The browser sends the sid and only the link tokens relevant to the document
as the connection token. Apply the same 20-item limit before accepting a
connection; reject an oversized set explicitly rather than truncating it.
`check_collab_access` resolves the node role from the full principal list
[008 §7]: EDIT or higher means read and write, READ or COMMENT means
read-only, below READ is refused. Guests get a generated display name. The
collab server re-asks Frappe for every connection **every 5 minutes**, users
and links alike, and disconnects a principal whose grant was revoked or has
expired. Writer collab is WebRTC and checks on save; it is not changed here.

Rejected: a check at connect only (today's unbounded leak,
`suite/sheets/collab.py:40`); a Redis push from grant writes (new plumbing for
an exact answer nobody asked for) [008 §7].

`owner` and activity `actor` stay `Guest`. Every activity row carries
`via_link`, set to the link principal when the grant that decided the right
named a link, for guests and signed-in users alike. A comment carries author
`Guest` plus the optional `author_name` the visitor typed; the server sets the
author, and the client no longer does. The token is never an author: it is a
secret, and a rotation would rename history [008 §6].

### 6.8 Signed URLs for previews and media

One permission check on the node, then short-TTL signed `/f/` URLs minted with
`frappe.storage.url.signed_url_for_blob` (§13.3). Python leaves the byte path,
so ranges, conditional requests, and resume come from the file server
[006 §4, 012 §2].

- TTL **15 minutes**; the page refreshes its media links at **two thirds of the TTL**, so at 10 minutes [012 §3].
- A signed URL outlives an unshare by its TTL, the same as a file download [006 §4].
- Pinning a deck keeps its pictures until the deck is unpinned. Unsharing does not reach into a pinned cache [012 §3].
- The pinned-cache key is the blob with the signature stripped, so one picture is one cache entry across every pinned deck [012 §3].

Rejected: a long TTL (a day-long window is a different security promise); a
permanent `/drive/media/<node>` address that redirects (it costs one
permission check per picture, which is the cost being removed) [012 §3].

### 6.9 WebDAV has no links

WebDAV clients present user credentials and have no place for a token, so a
DAV session's principals are the signed-in user's: email, groups, `$GENERAL`,
`$PUBLIC`. Rejected: the link token as a Basic password, which is an anonymous
bearer with a lockable, PUT-able endpoint [008 §9, 009 §11].

### 6.10 A link stops at Trash

Decided on 2026-12-06 in issue #1270. A share link never reaches a Trashed
node. That holds whether the link sits on the node itself or on an Active
folder above it. The rule follows the node asked for: when it is Trashed,
every `$LINK:*` principal is dropped from the caller's principals before any
grant is read, so neither a link's grant nor a link's deny counts there.
Trashing stamps the whole subtree (§8.8), so a link on a trashed folder stops
for everything below it too.

- The grant rows stay. Restore flips the state back, and the same URL, the
  same password, and every unlock ticket already issued work again at once.
- Every check that resolves a role or explains one applies it: the point
  check (§5.2), the folder page, the list views including Trash, the share
  dialog's explanation, and the expired-link and locked-link probes. A link
  holder gets `DriveNotFound`, never `DriveLocked` or `DriveLinkExpired`, so
  nothing tells them the node exists.
- A link with a deny on a child stays denied there. Trashing the child drops
  the folder link's grant and the child's deny together, so trashing a node
  can never open it to a link that could not read it before.
- `/l/<token>` and `POST /links/unlock` treat a token whose own node is
  Trashed as unknown and answer 404. The page shows the same dead-link
  message as a revoked link, and the unlock never checks the password. A
  visitor who already opened the item sees "Link unavailable" in place of it.
- One exception: whoever trashed a node through a link may restore it with
  that same link, which is checked as if the node were still Active. This
  keeps a visitor's Undo working. It never lets a link read, list, download,
  or purge a Trashed node. Anyone else restores from Trash with their own
  grants, as owners and members always have.
- A person's own grants, a group's, `$GENERAL`, and `$PUBLIC` are unaffected.
  A published node in Trash stays readable at its own address until it is
  restored or purged.

Rejected: deleting link grants on trash (restore would not bring the link
back); refusing only on `/l/<token>` (a holder who already opened the item
keeps reading it through `X-Drive-Links`); stopping only the link that sits
on the Trashed node (a folder link keeps reaching a child trashed on its own,
and trashing a child would drop its link deny while the folder's link grant
stays, which opens the child to that link).

---

## 7. Quota

### 7.1 Charge rule and what counts

Logical size, each reference pays. Every `Drive Node` that holds a blob pays
the blob's full size to its root. Two nodes with the same bytes in one root
pay twice. Usage is a plain sum with no `DISTINCT` on blob [010 §1]. Dedup is
a physical saving for the site, never a discount for a root: a 50 MB video in
three decks costs 150 MB against one 50 MB blob, because a deck you can delete
alone must cost you something [012 §4].

| Counts | Free |
|---|---|
| Active nodes | `Drive Node Preview` |
| Trashed nodes | Exports (never stored) |
| Every `Drive Node Version`, of every kind, pinned or not | Content document bodies (they live in the app doctype) |
| Every `Drive Storage Reservation` | Folders, links, and empty nodes (size 0) |

Each line of that table is a rule [010 §2]:

- Trash counts because the bytes are held and restorable. Purge frees them, by hand or by the 30-day sweep.
- Versions count because a kept version is the user's choice and auto versions are bounded by the ladder. Deleting a version frees space.
- A preview is Drive's own artifact with no user lever.
- A body has no reliable byte size and would rebill on every touch. Its embedded nodes and its versions still pay.

Rejected: dedup within a root (deleting one copy then frees nothing); physical
accounting only (it drops the per-root quota Meet's recording budget relies
on) [010 §1]; Active nodes only (trash becomes free storage, and a restore can
push a root over quota); versions free (fifty pinned versions of a 1 GB video
cost 1 GB); only named and pinned versions count (the charge then moves on pin
and unpin) [010 §2].

### 7.2 Counter and admission

`Drive Root.used_bytes` is maintained in the same transaction as every node
create, replace, purge, version create, version thin, reservation change, and
move [010 §4].

```sql
UPDATE `tabDrive Root`
SET used_bytes = used_bytes + %(delta)s
WHERE name = %(root)s
  AND (%(effective_quota)s = 0 OR used_bytes + %(delta)s <= %(effective_quota)s)
```

```python
def admit(root: str, delta: int) -> None:
    """Run the UPDATE. Zero rows affected raises DriveOverQuota (413)."""


def release(root: str, delta: int) -> None:
    """Plain decrement, floored at 0. Never refuses."""
```

The row UPDATE is the lock. The Redis owner lock
(`acquire_owner_storage_lock`, `suite/drive/api/storage.py:12`) goes, and so
do its six call sites outside `storage.py`: `api/files.py:104,700`,
`webdav/put.py:155,229`, `webdav/copy.py:66`, and `webdav/lock.py:202`. Rejected: a `SUM` on every preflight (a scan per write,
and still a lock to make check-then-write atomic); a counter with no repair
job [010 §4].

### 7.3 Preflight, browser and WebDAV

Browser, two stages [010 §5]:

1. `create_upload` reads the root's `used_bytes` and effective quota and refuses when the declared size exceeds the free bytes. It is a plain read before `frappe.storage.upload.create_upload`, so no byte lands on an obvious overshoot. The refusal is `DriveOverQuota`, not a permission error [014]. Before the quota, it refuses a declared size above the site's per-file limit (`max_file_size`) with `DriveFileTooLarge` (§11.6): the root may have room, and the other files of a batch can still go.
2. On finish, node create runs the admission UPDATE with the actual size. A refusal there aborts the node; the blob then has no reference and the framework GC removes it after 24 h.

A late refusal happens only when concurrent uploads race near the limit.

WebDAV PUT preflights from `Content-Length`. When the length is absent, the
spool ceiling is the free bytes and the spool stops there. The admission
UPDATE runs at commit. A replace charges the new head size; the old head
becomes a version and stays charged, unless it was size 0, which is never kept
[009 §5, 010 §5]. Link uploads with actor `Guest` are charged to the root the
node lands in.

Rejected: a reservation per upload session (one row per upload, plus a sweep
that must track storage_v2 session expiry); charging at finish only (a 4 GB
upload refused at the end) [010 §5].

### 7.4 Configuration

```python
def effective_quota(root: dict) -> int:
    if root["quota_bytes"]:
        return root["quota_bytes"]
    settings = frappe.get_cached_doc("Drive Disk Settings")
    if root["kind"] == "Shared":
        return settings.shared_quota
    return settings.default_personal_quota
```

0 means unlimited at both levels. Only a Suite Admin sets `quota_bytes` (§11).
Rejected: the root row only (a site default change then touches no existing
root); the Shared root always unlimited (no way to cap the shared space)
[010 §6].

### 7.5 Archived roots

An Archived root keeps its `used_bytes` and `quota_bytes`. Nothing is
rebilled. Uploads by grant holders are admitted against the archived root's
own quota, like any other root. There is no reclaim clock: a Suite Admin
purges an Archived root deliberately, in one operation that purges every node
in it, and the blobs follow through GC [010 §7].

Rejected: rebilling to the Shared root (a personal site has none, and a
leaver's private files would count against a space they never used); a site
retention timer (a shared folder in use vanishes on a clock); reclaim on
archive (irrevocable at the worst moment) [010 §7].

### 7.6 Cross-root move and copy

Move is UI-only; no DAV move crosses roots [010 §8, 009 amendment]. The delta
is one query, on `node_subtree (root, path)`:

```sql
SELECT COALESCE(SUM(n.size), 0) + COALESCE((
         SELECT SUM(v.size) FROM `tabDrive Node Version` v
         WHERE v.node IN (SELECT name FROM `tabDrive Node` s
                          WHERE s.root = %(root)s
                            AND (s.name = %(node)s OR s.path LIKE %(prefix)s))
       ), 0) AS delta
FROM `tabDrive Node` n
WHERE n.root = %(root)s AND (n.name = %(node)s OR n.path LIKE %(prefix)s)
```

Both states count. `admit` runs on the destination, then `release` on the
source, in the same transaction as the path rewrite. The move is refused when
the destination would overflow. Reservations never move. Copy charges the
destination root for the head bytes alone, because no version is copied
[009 §8, 010 §8].

### 7.7 Recompute job

One **daily** job recomputes every Active and Archived root, writes the
corrected value, and logs the drift [010 §4].

```sql
SELECT
  (SELECT COALESCE(SUM(size), 0) FROM `tabDrive Node`
    WHERE root = %(root)s) AS nodes,
  (SELECT COALESCE(SUM(v.size), 0) FROM `tabDrive Node Version` v
     JOIN `tabDrive Node` n ON n.name = v.node
    WHERE n.root = %(root)s) AS versions,
  (SELECT COALESCE(SUM(reserved_bytes), 0) FROM `tabDrive Storage Reservation`
    WHERE root = %(root)s) AS reserved
```

`used_bytes = nodes + versions + reserved`. Indexes: the root-leading
`node_subtree` index for the node sum, or measured candidate `node_root_page`
if retained (§3.1); `version_node_seq` through the node join; and
`Drive Storage Reservation.root`. Build runs this job as its last step,
because the patch does not set `used_bytes` itself [011 §12].

### 7.8 Reservations, and the Meet call sites

`Drive Storage Reservation` keeps its four operations: create, grow, reduce,
release. They move from `suite/drive/api/storage.py` to
`suite/drive/_core/quota.py`; the product-facing reservation workflows are
re-exported by `suite.drive`. `storage_owner` (a Link to User) becomes `root`
(a Link to Drive Root) [010 §3]. Reserved bytes count as used from the moment
the row is made. A reservation never moves with a node.

Drive's own callers go with the lock (§7.2). Meet is the only caller
outside Drive, and it must move with the reservation functions:

| File | Lines | Calls |
|---|---|---|
| `suite/meet/api/recording.py` | 17-21, 73, 413, 453, 776, 780 | `acquire_owner_storage_lock`, `create_storage_reservation`, `grow_storage_reservation`, `get_storage_usage` |
| `suite/meet/recording/ingest.py` | 19, 94, 200 | `acquire_owner_storage_lock`, `reduce_storage_reservation` |
| `suite/meet/doctype/meet_recording/meet_recording.py` | 277 | `release_storage_reservation` |
| `suite/meet/patches/backfill_recording_storage_reservations.py` | 19, 36 | writes `storage_owner` on the row |

The lock calls are deleted, not moved: the admission UPDATE of §7.2 is the
lock. Meet imports `from suite import drive` and reserves against the Room
Owner's Personal Root [010 §3]. Meet never imports `_core.quota`.

### 7.9 DAV quota properties

Both read the Personal root, the only DAV mount [009 amendment, 010 §9]:
`quota-used-bytes` is `used_bytes`; `quota-available-bytes` is
`max(0, effective_quota - used_bytes)`, omitted when the root is unlimited
(RFC 4331 §4). Rejected: reporting only the head bytes of Active nodes, which
is two truths for one root [010 §9].

---

## 8. Node operations

The private workflows live in `suite/drive/_core/nodes.py` and
`suite/drive/_core/upload.py`. Every function checks its own permission
through `_core.access.require` and raises; no adapter or product caller checks
first [014 §4]. Every write records one `Drive Activity` row through
`_core.activity.record` in the same transaction. Every write that
changes bytes charged to a root runs the admission `UPDATE` from §7.

Root-node guards run before mutation. Ordinary move, copy, trash, restore,
purge, blob replacement, versions, previews, and content operations refuse
`kind=root` with `DriveForbidden`. Roots can be read, renamed, granted,
and used as parents through the applicable checks. Root pair creation,
archiving, quota changes, and final purge use root administration workflows.

Every request-bound `_core` workflow takes an explicit `Principals` value as
its first argument. The `suite.drive` facade and the HTTP/WebDAV adapters
supply it; `_core` never reaches into the transport request.

Drive never deletes bytes, never renders a document, and never converts an
upload [design, 012 §9].

### 8.1 Signatures

```python
# suite/drive/_core/nodes.py
def create_folder(p: Principals, parent: str, title: str) -> str: ...
def create_file(
    p: Principals,
    parent: str,
    title: str,
    *,
    blob: str,
    size: int,
    mime: str,
    content_modified: datetime | None = None,
) -> str: ...
def create_document(
    p: Principals,
    parent: str,
    title: str,
    *,
    content_doctype: str,
    from_node: str | None = None,
    is_template: bool = False,
) -> str: ...
def create_link(p: Principals, parent: str, title: str, *, url: str) -> str: ...
def get(p: Principals, node: str, *, expand: tuple[str, ...] = ()) -> dict: ...
def update(
    p: Principals,
    node: str,
    *,
    title: str | None = None,
    parent_node: str | None = None,
    state: str | None = None,  # "Active" | "Trashed"
    blob: str | None = None,
    size: int | None = None,
    mime: str | None = None,
    content_modified: datetime | None = None,
) -> dict: ...
def purge(p: Principals, node: str) -> int: ...  # returns the node count purged
def copy(p: Principals, node: str, parent: str, *, title: str | None = None) -> str: ...
def children(
    p: Principals,
    parent: str,
    *,
    cursor: str | None = None,
    limit: int = 60,
    order_by: str = "title",
    ascending: bool = True,
    listing_types: Sequence[str] = (),
) -> dict: ...  # () keeps every node
def views(p: Principals, name: str, *, cursor: str | None = None, limit: int = 60, **filters) -> dict: ...


# suite/drive/_core/upload.py
def create_upload(
    p: Principals,
    parent: str,
    filename: str,
    size: int,
    *,
    mime: str | None = None,
    replaces: str | None = None,
) -> dict: ...
def finish_upload(
    p: Principals,
    upload_id: str,
    *,
    parent_node: str | None = None,
    title: str | None = None,
    checksum: str | None = None,
    content_modified: datetime | None = None,
    replaces: str | None = None,
) -> str: ...
```

`finish_upload` takes either `parent_node` and `title` (a create) or `replaces`
(a replace), never both and never neither. Any other combination raises
`frappe.ValidationError`.

`create_upload(replaces=<node>)` opens a replace session. It needs EDIT on
that node, which must be an Active file below `parent`. The node's own title
does not block `filename`; another sibling's title still does. The session
finishes only with the same `replaces`: a finish with `parent_node` and `title`, or
with a different `replaces`, raises `DriveForbidden` before any byte is
claimed. This is how a client replaces after a collision (unified frontend
ask D11). Its quota preflight asks only for the growth over the replaced
head (§8.4 step 3).

A create finish checks `title` under the parent-chain lock before storage
claims the session (§8.4 step 6). A finish that loses its title to a
concurrent one gets `DriveConflict` with `free_title` and keeps its session,
so the client retries that session under the free title. `PUT /nodes/<id>/content` is the replace form and
`POST /uploads/<upload_id>/finish` is either (§11.2).

### 8.2 Role, activity, quota, refusals

| Function | Role and where | Activity verb and `detail` keys | Quota | Refuses |
|---|---|---|---|---|
| `create_folder` | UPLOAD on `parent` | `create`: `kind`, `title` | none (size 0) | `DriveForbidden`, `DriveNotFound` (parent), `DriveConflict` (depth > 40) |
| `create_file` | UPLOAD on `parent` | `create`: `kind`, `title`, `size`, `blob` | `+size` on the parent's root | `DriveForbidden`, `DriveOverQuota`, `DriveConflict` |
| `create_document` | UPLOAD on `parent`; READ on `from_node` when given | `create`: `kind`, `title`, `content_doctype` | none (bodies are free) [010 §2] | `DriveForbidden`, `DriveNotFound`, `DriveConflict` |
| `create_link` | UPLOAD on `parent` | `create`: `kind`, `title`, `url` | none | `DriveForbidden`, `DriveConflict` |
| `get` | READ on `node` | none | none | `DriveNotFound`, `DriveLocked`, `DriveLinkExpired` |
| `update(title=)` | EDIT on `node` | `rename`: `old_title`, `new_title` | none | `DriveForbidden`, `DriveConflict`, `ValidationError` (a file's extension, §8.6) |
| `update(parent=)` | EDIT on `node`, UPLOAD on the new parent [002] | `move`: `from`, `to`, `from_root`, `to_root` | moves `SUM(size)` of the subtree plus its versions between roots [010 §8] | `DriveForbidden`, `DriveOverQuota`, `DriveConflict` (cycle, depth > 40), `DriveMoved` (`expect_parent_node` given and the node is no longer there; §8.7) |
| `update(state="Trashed")` | EDIT on `node` | `trash`: `trash_root`, `nodes` | none; trash stays charged [010 §2] | `DriveForbidden` |
| `update(state="Active")` | EDIT when the actor trashed it, else MANAGE [002] | `restore`: `trash_root`, `nodes`, `reparented_to` | none | `DriveForbidden`, `DriveConflict` |
| `update(blob=)` | EDIT on `node` | `edit`: `blob`, `size`, `version` | `+new_size` (the old head stays charged as a version) | `DriveForbidden`, `DriveOverQuota` |
| `purge` | MANAGE on `node` | `delete`: `nodes`, `bytes` | `-SUM(size)` of the subtree plus its versions | `DriveForbidden`, `DriveConflict` |
| `copy` | READ on `node`, UPLOAD on `parent` [009 §8] | `create`: `kind`, `title`, `copied_from` | `+size` of the new nodes on the destination root; no version is copied | `DriveForbidden`, `DriveOverQuota`, `DriveConflict` |
| `children` | READ on `parent` | none | none | `DriveNotFound`, `DriveLocked`, `DriveLinkExpired` |
| `views` | per view, see §11 | none | none | `DriveForbidden` |
| `create_upload` | UPLOAD on `parent`; EDIT on `replaces` | none | reads the counter, writes nothing [010 §5] | `DriveForbidden`, `DriveFileTooLarge`, `DriveOverQuota`, `DriveConflict` (with `free_title`) |
| `finish_upload` | UPLOAD on `parent`; EDIT on `replaces` | `create` or `edit` | `+actual size` through the admission `UPDATE` | `DriveForbidden`, `DriveOverQuota`, `DriveConflict` |

Rules that hold for every row above.

- An unreadable node is `DriveNotFound`, never `DriveForbidden` [009 §2].
- The creator grant fires on every create when the actor's effective role at
  the new node is below EDIT: one `Drive Grant` row `(node, actor, EDIT)`
  [002]. It does not fire when the right came from a `$LINK` principal
  [008 §5].
- The activity row carries `via_link` when the grant that decided the right
  named a link, and `client` (the User-Agent) on WebDAV requests
  [008 §6, 009 §10].
- A Suite Admin passes every MANAGE check and is never refused one by a
  grant. Below MANAGE they hold only what their grants give (ADR 0001).

### 8.3 Create, per kind

| Kind | `blob` | `size` | `mime` | `url` | `content_doctype` / `content_docname` |
|---|---|---|---|---|---|
| `folder` | NULL | 0 | NULL | NULL | NULL |
| `file` | required | blob size | sniffed by the framework | NULL | NULL |
| `document` | NULL | 0 | the spec's `mime` | NULL | required, set once |
| `link` | NULL | 0 | NULL | required | NULL |

`create_document` runs in one transaction [005 §5]:

1. `access.require(parent, UPLOAD)`.
2. Insert the `Drive Node` row with `kind = "document"` and
   `content_doctype`, `content_docname` left empty.
3. Call the content type's `create_empty(node)` factory. When `from_node`
   is given, read its `content_docname` and call
   `duplicate(source_docname, node)` instead (§10.1). `from_node` may name
   a template or an ordinary document; there is no template verb [012 §6].
4. Write `content_docname` on the node and the node id on the document's
   node field. Both are set once and never change.
5. Write the creator grant when needed, then the `create` activity row.

Rejected: the app inserting first and creating the node in `after_insert`,
which is what `sheets/doctype/sheet/sheet.py:55` and
`slides/doctype/presentation/presentation.py:42` do today [005 §5].

### 8.4 Upload, end to end

Ten steps. Names in `frappe.storage.*` are the functions on branch
`forge/storage-v2`.

1. `POST /api/suite/drive/uploads` with `parent_node`, `filename`, `size`.
   The handler calls `sdk.upload.create_upload`.
2. `access.require(parent, UPLOAD)`.
3. Preflight, a plain read and no write. First `filename` against the
   Active siblings of `parent`: a collision answers `DriveConflict` with
   `free_title` (§8.6), and no session is created. Finish checks the title
   again, because it can be taken during the upload. Then
   `Drive Root.used_bytes` and `quota.effective_quota(root)` (§7.4). Refuse with `DriveOverQuota` when
   the quota is not 0 and `size > quota - used` [010 §5]. A replace
   session asks for `size - <replaced head size>` instead, never below 0,
   because the finish releases the old head before it admits the new one
   (§8.5). `quota.admit`
   does not run here; no byte has landed and no counter moves.
4. Call the internal `frappe.storage.upload.create_blob_upload(filename,
   size, is_private=True)` (§13.7), after Drive authorization. Bind the
   returned upload id to the destination server-side. The framework records
   a blob-only session policy; public clients cannot request that policy.
   The call returns `{"mode": "direct", "upload_id", ...}` when the driver
   offers a native target, else `{"mode": "chunked", "upload_id"}`.
5. Chunked mode: the browser `PUT`s each part to
   `/api/suite/drive/uploads/<upload_id>/chunk?offset=<n>`, which forwards
   to the internal `frappe.storage.upload.upload_blob_chunk` after checking
   the session's destination binding and current Drive access (§13.7).
   Cumulative size is enforced per chunk by the framework.
   Direct mode: the browser `PUT`s the bytes to the driver's target.
6. `POST /api/suite/drive/uploads/<upload_id>/finish` with `parent_node`,
   `title`, optional `checksum`, optional `content_modified` (RFC 3339 with
   its offset, §11.3),
   optional `replaces`. The handler calls `sdk.upload.finish_upload`.
   A create locks the parent chain (the order `create_file` uses) and checks
   `title` against the Active siblings before step 7. A collision answers
   `DriveConflict` with `free_title`, and the session is not claimed: the
   client finishes the same session again under a new title. The lock holds
   until the transaction ends, so of two finishes racing for one title, one
   creates and the other gets that refusal.
7. `frappe.storage.upload.finish_upload_to_blob(upload_id, checksum=...)`
   runs only after Drive revalidates the session binding and current
   destination/replacement permissions. It returns a `File Blob` and creates
   no `File` row. This function is a
   framework ask (see §13); today's `finish_upload` (`upload.py:110`) ends
   in `create_file_from_blob`, which Drive must not reach.
8. `quota.admit(root, blob.file_size)` runs the conditional admission
   `UPDATE` from §7 with the actual size. Zero rows affected raises
   `DriveOverQuota`; the transaction rolls back, the blob keeps no
   reference, and the framework GC removes it after 24 h [003, 010 §5].
9. `nodes.create_file(...)` (or `nodes.update(replaces, blob=...)`) writes
   the node, the creator grant, and the activity row.
10. `previews.enqueue_render(node)` queues one render job when the mime is
    renderable [006 §8].

Two facts a caller must respect.

- The framework caps the request body at `max_file_size` for any path
  outside `/api/method/upload_file` (`frappe/app.py:215`). Suite adds
  `/api/suite/drive/uploads/` to `streaming_request_paths` so a chunk body
  is streamed, not buffered, exactly as `/dav/` does today
  (`suite/hooks.py:341`).
- `is_private` is always 1. A Drive blob is never served by nginx from a
  guessable path; egress is signed and node-authorized [design].

`frappe.storage.upload.create_upload` refuses any mime outside the legacy
allow-list for a user without desk access, and every Drive website user is
such a user. Drive's session must not inherit that gate. The fix is
framework ask 7 (§13.7); Drive uses the trusted blob-upload session path
after its own UPLOAD check. Public waiver keywords are not introduced.

### 8.5 Replace, and the empty-head rule

`update(node, blob=..., size=..., mime=...)` replaces a file node's bytes.

1. `access.require(node, EDIT)`.
2. When the current head blob is set and its size is greater than 0, write
   one `Drive Node Version` row of kind `auto` holding the old blob, and
   charge its size to the root. A head of size 0 is not kept
   [009 §5]. This rule holds for the WebDAV PUT and for internal Drive
   workflows.
3. `quota.admit(root, new_size)`.
4. Write `blob`, `size`, `mime`, and `content_modified` on the node.
5. Delete the `Drive Node Preview` row and enqueue a render [006 §5].
6. Activity `edit` with `detail = {"blob", "size", "version": <seq>}`.

The browser replace is the exception (unified frontend ask D13). A replace
through `POST /uploads/<id>/finish` with `replaces`, or through
`PUT /nodes/<id>/content`, skips step 2: it writes no version and releases
the old head's size from the root before step 3. `used_bytes` moves by
`new - old`, and the recompute (§7.7) agrees. The activity `detail` carries
`"version": null`. The confirm tells the person the current file is not
kept. The WebDAV PUT keeps the version, because it is the only undo for an
editor's save over WebDAV.

### 8.6 Rename, and the sibling dedupe rule

`update(node, title=...)` needs EDIT.

- The title is compared against Active siblings only. A Trashed sibling
  never blocks a title [011 §8].
- On collision the caller is refused with `DriveConflict`. The UI asks for
  a new title. Drive does not silently suffix a user's rename.
- The refusal carries `free_title`: the title the dedupe rule below would
  give. A client offers it as Keep both and never predicts a suffix
  (unified frontend asks D11, D12).
- Every path that creates a node without a user in the loop deduplicates
  instead of refusing: `copy`, restore, and the Build patch. The rule is
  `get_new_file_name`'s: the oldest keeps the plain title, later ones get
  ` (2)`, ` (3)` (`suite/drive/utils/__init__.py:644`).
- A document created under a title nobody typed, such as "Untitled
  document", deduplicates too: `POST /nodes` takes `deduplicate_title:
  true` for a document and writes the free title instead of refusing.
- A file keeps its extension. A rename that removes or changes it is
  refused with `ValidationError` ("Keep the .pdf extension."). Letter case
  does not count, so `.PDF` may become `.pdf`. The extension is the text
  after the last dot, when that dot is not the first character and the
  text is 1 to 10 characters with no whitespace: `.env` and `v1.2 notes`
  have none, and `archive.tar.gz` has `gz`. A file with no extension may
  take any title. The rule covers files only; folders, links, and
  documents take any title.
- WebDAV MOVE is exempt. A desktop app saves a file by renaming it to a
  temporary name and back, so a WebDAV rename may change the extension.
- A document node keeps no extension of its own. Document export naming
  over WebDAV is deferred with document visibility (§12.2).

### 8.7 Move, as one path rewrite

`path` holds the ids of the ancestors below the root, root-relative, in the
form `/<id>/<id>/`, and the empty string for a top-level node. The path a
node gives its children is

```sql
CASE WHEN p.kind = 'root' THEN ''
     ELSE CONCAT(IF(p.path = '', '/', p.path), p.name, '/') END
```

The equivalent helper shared by ancestry-changing workflows is:

```python
def root_id(node: dict) -> str:
    return node["name"] if node["kind"] == "root" else node["root"]


def child_path(node: dict) -> str:
    if node["kind"] == "root":
        return ""
    return f"{node['path'] or '/'}{node['name']}/"
```

All subtree operations use this helper for their prefix. Moving a node to a
root node sets its path to `""`; moving it into a folder uses that folder's
child path. `dest_root` is `root_id(dest)`, never the root node's NULL field.
For quota and reservations this id also names the matching metadata row.

Guards, in order, before any write.

| Guard | Result |
|---|---|
| `access.require(node, EDIT)` | `DriveForbidden` |
| `expect_parent_node` given and `node.parent_node <> expect_parent_node` | `DriveMoved` |
| `access.require(dest, UPLOAD)` | `DriveForbidden` |
| `dest = node`, or `dest.path LIKE CONCAT('%/', :node, '/%')` | `DriveConflict` |
| `depth(dest) + height(subtree) > 40` | `DriveConflict` |
| Active sibling with the same title under `dest` | `DriveConflict` |
| Cross-root: `quota.admit(dest_root, subtree_bytes)` | `DriveOverQuota` |

Then two statements. `:old_prefix` is the moved node's own child prefix,
`:new_prefix` is what it becomes under the destination.

```sql
-- 1. the subtree below the node
UPDATE `tabDrive Node`
SET path = CONCAT(%(new_prefix)s, SUBSTRING(path, CHAR_LENGTH(%(old_prefix)s) + 1)),
    root = %(dest_root)s
WHERE root = %(src_root)s
  AND path LIKE CONCAT(%(old_prefix)s, '%%');

-- 2. the node itself
UPDATE `tabDrive Node`
SET parent_node = %(dest)s,
    path = %(dest_child_path)s,
    root = %(dest_root)s,
    modified = %(now)s,
    modified_by = %(actor)s
WHERE name = %(node)s;
```

Cross-root move then decrements the source root by the same delta, inside
the same transaction as the rewrite [010 §8]. The delta is
`SUM(node.size) + SUM(version.size)` over the moved node and every row
matching `path LIKE CONCAT(:old_prefix, '%')` in the source root.

Active and Trashed nodes both count. Reservations never move [010 §3, §8].
Own grants on the moved nodes travel with them, because grants name node
ids and no id changes [009 §7]. A signed-in mover keeps the role they had
on the moved node: when their role at the destination would be lower, the
move writes one grant for them on the node at their old role. A mover who
already holds a grant on the node, or who reached the destination through a
link, gets no row. This replaced an EDIT-only grant, which cost a
non-admin mover the right to share their own file [R2-T1-24].

`GET /nodes/<id>/move-preview?parent_node=<dest>` is the dry run that the
move confirmation reads (unified frontend §5.7). It checks the access that
the move checks (EDIT on the node, UPLOAD on `dest`), and writes and locks
nothing. It answers `{gains, role_now, role_after}`. `gains` holds each
principal whose own live grants would give it a higher role under `dest`
than they do now (§5.1), as `{principal, role, person?}`. Every link is `$LINK`,
without its token. `role_now` and `role_after` are the mover's own role on
the node before and after the move.

Benchmark: the subtree rewrite is 9.1 ms for 1000 nodes and is not affected
by the frozen `(parent_node, state, title)` index [004].

### 8.8 Trash, restore, purge

Trash stamps the subtree with one statement.

```sql
UPDATE `tabDrive Node`
SET state = 'Trashed',
    trash_root = %(node)s,
    trashed_at = %(now)s
WHERE kind <> 'root' AND state = 'Active'
  AND root = %(root)s
  AND (name = %(node)s OR path LIKE CONCAT(%(self_prefix)s, '%%'));
```

`state = 'Active'` in the `WHERE` is what makes restore work. A node
trashed earlier keeps its own `trash_root` and its own `trashed_at`, so
this statement does not touch it.

Restore is the inverse, anchored on `trashed_at`.

```sql
UPDATE `tabDrive Node`
SET state = 'Active',
    trash_root = NULL,
    trashed_at = NULL
WHERE state = 'Trashed'
  AND trash_root = %(node)s
  AND trashed_at = %(stamp)s;
```

`:stamp` is the node's own `trashed_at`, read under the row lock. The
inner folder trashed earlier stays in the trash [design C, 011 §7].

Only a trash root is restored: a node with `trash_root <> name` is refused
with `DriveConflict`, and comes back with its trash root. A trashed node
takes no other write: rename, move, copy, share and star are refused on
the trash root and on every node trashed with it. A write that only takes
something away stays open: revoking a grant, a deny, lowering an existing
grant's role, and removing a star. Lowering a role may not also mint a
link, change a password, extend the expiry, or send a share email.

Restore rules.

- EDIT restores what the actor trashed. Restoring anyone else's trashing
  needs MANAGE [002]. An actor who trashed through a link restores with the
  same link, checked as if the node were Active; no other link reaches a
  Trashed node (§6.10).
- The restored node's title is deduplicated against Active siblings before
  the state flips [011 §8].
- A document node opens read-only while it is Trashed. Edits and comments
  are refused [005].
- Trash and restore leave every grant row in place. While a node is Trashed,
  no share link reaches it, from the node or from a folder above it, and
  restore makes the same link work again (§6.10).

Accepted on 2026-09-05 in [accepted decisions](#accepted-decisions): when the
original parent chain is not Active, the user chooses the restore destination.
Drive must not select the nearest Active ancestor or root automatically.

- If the original parent chain is Active, ordinary restore keeps the original
  location.
- Otherwise, require an explicit eligible Active destination in the same root.
  The client submits the selected destination through `update(parent_node=...,
  state="Active")`. The HTTP request carries both `parent_node` and `state`.
- Without that destination, raise `DriveRestoreDestinationRequired`, a
  `DriveConflict` subclass with status 409, before changing any state,
  paths, titles, or activity. The envelope `type` is the subclass name, on
  `PATCH /nodes/<id>` and in a `POST /nodes/batch` failure. The client must
  ask the user where to restore (unified frontend ask D14).
- Validate destination access, root, and ancestry before applying the restore.
  Reparenting and subtree path changes occur in the same transaction as the
  state change. Deduplicate the title against the selected destination.
- Cancelling the choice leaves the item in Trash. Do not restore its parent
  folders automatically.

The destination picker is a frontend follow-up dependency. This backend spec
must support the explicit destination and refusal contract. Legacy clients
cannot complete this case until they support the choice; no shim may silently
select a destination for them.

Purge deletes the node row. There is no stored `Purged` state.

Like restore, purge takes only a trash root, and refuses any other node
with `DriveConflict`. An Active node goes to the trash first, and a node
trashed with a folder is purged with that folder.

Purge cascade, in this order, for the node and every descendant:

1. `Drive Comment` (through their threads)
2. `Drive Comment Thread`
3. `Drive Notification` (they point at activity rows)
4. `Drive Activity`
5. `Drive Recent`
6. `Drive Favourite`
7. `Drive Node Preview`
8. `Drive Node Version`
9. `Drive Grant`
10. `Drive DAV Lock`
11. `Drive DAV Property`
12. `Drive Legacy Route`
13. the content type's `on_purge(docname)` for each document node, which
    deletes the document and its satellites [005 §2]
14. `Drive Node`
15. `Drive Root.used_bytes -= SUM(node.size) + SUM(version.size)`

Notifications go before activity because they are pointers at it [011 §10].
No byte is deleted. Blobs die through the framework GC 24 h after the last
Link field stops naming them [003].

The daily trash sweep purges every node whose `trashed_at` is older than
30 days, one `trash_root` at a time.

Empty trash is per root, because trash is listed per root (§5.6). It needs
MANAGE on the root node, and it purges every trash root in that root,
shallowest first, in one transaction. A tree trashed earlier inside one
trashed later goes with the outer tree (unified frontend ask D16).

### 8.9 Copy

`copy(node, parent, title=None)` is the one COPY primitive. WebDAV COPY,
"new from template", "duplicate this deck", and paste across decks all call
it [009 §8, 012 §4, 014].

- READ on the source, UPLOAD on the destination parent. Unreadable children
  are skipped, not refused [009 §2].
- New nodes are owned by the caller and charged to the destination root
  [010 §8].
- Blobs are shared. No byte is copied.
- Grants are not copied. Versions are not copied. Comments are not copied
  [009 §8].
- `Drive Node Preview` rows are copied, pointing at the same preview blob,
  so a duplicate looks right at once [012 §8].
- Dead WebDAV properties are cloned, as today [009 §8].
- The creator grant fires when the caller is below EDIT at the destination.
- A document node is copied by calling the content type's `duplicate`
  factory, then copying its child media nodes and rewriting the app's own
  references from the old node ids to the new ones [012 §4].
- Inside one document, one media node per blob. Pasting the same picture
  twice reuses the node, so a logo on twenty slides is one node and one
  charge [012 §4].
- `is_template` is not copied. A copy of a template is an ordinary
  document.
- Title collision at the destination deduplicates; it does not refuse.

### 8.10 The leaf rule, and templates

A content document node may hold child nodes. It is always a leaf in every
listing [012 §1].

- `children(parent)` refuses when `parent.kind = "document"`:
  `DriveConflict`. No listing descends into a content document.
- Media nodes are reached only through §11's media route, and only through
  the document above them.
- Content document nodes and their children are hidden over WebDAV in this
  release (§12.2).
- The permission path walk is unchanged. READ on the deck reaches the
  pictures under it through the same walk, so no app writes
  permission code [012 §1].

Templates [012 §6]:

- `Drive Node.is_template` is one flag, for every content app.
- Who may use a template is the grant on its node. There is no other rule.
- Ordinary listings and `children` exclude `is_template` nodes. They appear
  only in the `templates` view [014].
- "New from template" is `copy` plus the app's declared `duplicate`. There
  are no template verbs.
- Shipped templates are documents in Administrator's Personal Root under a
  `Templates` folder, each with a `$GENERAL` READ grant, not `$PUBLIC`: a
  logged-out visitor may view a published deck but never start a new one.
  The exception is a template deck with no `File` row that Build migrates
  (§14.7), which keeps the guest read it had.

### 8.11 `content_modified`

`Drive Node.content_modified` is today's `File.file_modified` under its
decided name [009 §9].

| Written by | Value |
|---|---|
| create, replace | now, or the client mtime when one is given |
| `content.touch` | now [005 §4] |
| browser upload | the `content_modified` argument, RFC 3339 with its offset (§11.3) |
| WebDAV PUT | `X-OC-Mtime` (`suite/drive/webdav/put.py:941`), or `Win32LastModifiedTime` |
| a preview push | never [012 §8] |
| a grant write | never |

Read by the listing sort, the recents view, DAV `getlastmodified`, and the
ETag input for documents. `modified` stays the framework row time.

### 8.12 Concurrency and lock order

**Decision:** Drive's HTTP and WebDAV write requests run at READ COMMITTED
(`framework.begin_drive_write`, called by a `before_request` hook and by
`webdav/dispatch.py`). Every tree write takes the tree lock first, the root
`Drive Node` row, then locks the tree's other rows top-down. The full order,
including `User`, `Drive Root` and the reservation, is in the
[`suite.drive` docstring](../../suite/drive/__init__.py) ("Ordering").

- **Stable reads:** READ COMMITTED gives each statement a fresh snapshot.
  Code inside a Drive write that needs a value to stay fixed until it commits
  reads it with `FOR UPDATE`. For example, `versions._insert_version` reads
  `MAX(seq)` that way, so two writers cannot take the same sequence.
- **Why:** at REPEATABLE READ, range reads and updates also took gap locks.
  Those gaps reached into neighbouring trees, so writes to two different trees
  deadlocked with no row in common. In a repro of 2,800 writes to separate
  trees (2 threads, 200 operations each), the old code deadlocked 2 to 12
  times per run. The new lock order alone still deadlocked once in each of
  three runs, on a gap lock. With READ COMMITTED as well, there were 0
  deadlocks in 2,800 writes at 2 threads and 0 in 5,600 at 4 threads.
- **Not covered:** background jobs and content saves through
  `/api/v2/document` still run at REPEATABLE READ. A batch across several
  roots locks its trees in item order, not id order.

---

## 9. Versions, previews, comments, and the record tables

Schemas are in §3. This section is behaviour only.

### 9.1 Versions

`suite/drive/_core/versions.py`: `take_version`, `restore_version`, `thin`.

```python
def take_version(p: Principals, node: str, *, kind: str = "auto", label: str | None = None) -> int: ...
def restore_version(p: Principals, node: str, seq: int) -> int: ...
def label_version(p: Principals, node: str, seq: int, *, label: str | None, pinned: bool) -> None: ...
def delete_version(p: Principals, node: str, seq: int) -> None: ...
def thin(ladder: dict | None = None) -> dict: ...
```

Reading the version list or a version needs READ, except for a Guest, who
needs EDIT. A public reader sees the document but not its history.
Comments follow the same rule with COMMENT (§9.3).

Who writes a version.

| Trigger | Kind | Role |
|---|---|---|
| A file node's bytes are replaced over WebDAV or by a Drive workflow; a browser replace writes none (§8.5) | `auto` | EDIT |
| An app calls `take_version` on its save path | `auto` | EDIT |
| A person names a version | `named` | EDIT |
| A person marks a milestone or pins one | `milestone`, `pinned = 1` | EDIT |
| `restore_version`, before it writes | `auto` | EDIT |

Rules.

- A version row is immutable except `label` and `pinned`, which
  `label_version` sets under EDIT [006 §6].
- `delete_version` needs MANAGE. It deletes the row and releases its size
  from the root. It is the only other write to the table, and the thinner
  is the only other caller.
- A replaced head of size 0 is never kept [009 §5].
- Version bytes come from the content type's `version_bytes(docname)` for a
  document, and from the old head blob for a file node.
- `restore_version` first takes a version of the current state, so restore
  is never destructive [005 defaults]. It then calls the content type's
  `restore_version(docname, stream)` for a document, or repoints the head
  blob for a file node.
- Every version's size is charged to the node's root [010 §2]. Deleting a
  version frees the bytes.
- Versions and comments of a purged node go with it [005 defaults].

The retention ladder, one policy for every node kind [006 §7]:

| Age | Kept auto versions |
|---|---|
| under 24 h | all |
| 24 h to 7 d | one per hour |
| 7 d to 30 d | one per day |
| 30 d to 90 d | one per week |
| over 90 d | none |

`named`, `milestone`, and `pinned` versions are never thinned. They live
until the node is purged. `site_config` overrides the tiers under
`drive_version_ladder`. The `thin` job runs daily and decrements
`used_bytes` for what it deletes.

### 9.2 Previews

`suite/drive/_core/previews.py`: `enqueue_render`, `render`, `push_preview`,
`sweep_missing`, `enqueue_backfill`, `backfill_missing`.

```python
def enqueue_render(node: str) -> None: ...
def render(node: str) -> None: ...
def push_preview(p: Principals, node: str, image_bytes: bytes, mime: str) -> None: ...
def sweep_missing() -> dict: ...
def enqueue_backfill() -> None: ...
def backfill_missing() -> dict: ...
```

One derived artifact exists: a 512 px longest-side WebP, one row per node
in `Drive Node Preview` [006 §1, §2].

Render pipeline, for nodes with bytes.

1. Upload or replace calls `enqueue_render(node)`. No lock is taken; the
   source blob is immutable [006 §8].
2. `render(node)` looks for any `Drive Node Preview` row with the same
   `source_blob`. When one exists it writes a new row pointing at that
   preview blob and runs no render [006 §1].
3. Otherwise it renders by mime: image through PIL, a video frame through
   PyAV, a PDF page through pymupdf, as today. An unsupported mime writes
   no row. A video is read from a seekable source, because PyAV reads the
   index first, which an MP4 can keep at the end of the file, and then
   seeks to the middle frame. On a driver with native ranged reads, such
   as S3, the source is a buffered view over `read_range` that fetches only
   the parts PyAV reads. Its plain stream cannot seek, and reading it would
   download the whole file. A local or in-memory driver's stream is a
   seekable file already.
4. The preview blob is stored with `frappe.storage.blob.put_blob(stream,
   is_private=True, filename=...)`.

Content documents are never rendered by Drive. The app pushes one ready
image through `push_preview(node, image_bytes, mime)`, which needs EDIT on
the node and owes no `touch` [006 §3, 012 §8].

Row lifetime [006 §5]:

- bytes replaced: delete the row, enqueue a render
- node trashed: keep the row, so the trash view shows tiles
- node purged: delete the row in the same transaction
- node copied: copy the row, pointing at the same preview blob [012 §8]

Previews are free of quota [010 §2].

Serving. The folder page has already passed the permission check, so it
mints the URL itself: one signed `/f/` URL per row through
`frappe.storage.url.signed_url_for_blob` (§13.3) with a 15-minute TTL. The
browser fetches `/f/<blob>/<filename>?e=&s=` directly. There is no per-tile
permission request and no Python in the byte path [006 §4]. A signed URL
outlives an unshare by its TTL.

The listing field is `preview`, and it is opt-in: a page mints preview URLs
only when the caller asks for `expand=preview`. [006 §4] had the listing
mint one for every row; [014 §7] made it an expansion, and the later ticket
wins (§5.3). The field holds `{"url", "expires"}` (§11.3).

The gap sweep runs daily. It covers failed renders and any migrated file
the backfill below did not reach. Documents get no sweep [006 §8].

```sql
SELECT n.name
FROM `tabDrive Node` n
LEFT JOIN `tabDrive Node Preview` pv ON pv.node = n.name
WHERE n.state = 'Active'
  AND n.kind = 'file'
  AND n.blob IS NOT NULL
  AND n.mime IN %(renderable_mimes)s
  AND pv.name IS NULL
ORDER BY n.creation
LIMIT %(batch)s
```

`renderable_mimes` is the mime list the render pipeline handles. Index:
`Drive Node Preview.node` (the UNIQUE) drives the anti-join; the outer scan
is bounded by `LIMIT` and resumes from the last `creation` on the next run.

The backfill. The sweep queues one page of 500 a day, so a migrated site
with thousands of files would wait weeks for its thumbnails. After
migration, `backfill_missing()` makes them all in one job (decision of
2026-10-04). It runs the sweep's query page after page until a page comes
back empty, and it covers every Active file, media nodes under documents
included.

- Cleanup queues it once, after its last phase (§14.10), through
  `enqueue_backfill()`: one job on the long queue, after the patch commits,
  with a fixed job id so a second call while it is queued or running adds
  nothing. `bench migrate` does not wait for it. A Cleanup that refuses or
  fails queues nothing.
- The job renders each file itself and commits after each one. It does not
  queue one short job per file, because thousands of queued renders would
  fill the short queue that uploads use.
- It only moves forward. A cursor in the site cache records the last file
  it tried, so a job that stops partway continues after that file when it
  runs again. A finished run clears the cursor.
- A file that fails to render is logged, as a failed render job is, and
  passed over: the same run does not try it again. The daily sweep still
  does, as it does for any failed render.
- A file that already has a preview for its head is not in the query, so a
  second run renders only what is still missing.
- It returns how many previews it made, how many files it skipped (the file
  changed or left Active while the job ran) and how many failed, and how
  long it took. An operator can run it again in the foreground:
  `bench --site <site> execute suite.drive._core.previews.backfill_missing`.

The daily sweep stays as the safety net for failed renders and for queue
refusals.

### 9.3 Comments

`suite/drive/_core/comments.py` owns `Drive Comment Thread` and
`Drive Comment`.

```python
def create_thread(
    p: Principals,
    node: str,
    anchor: str,
    text: str,
    *,
    author_name: str | None = None,
    client_id: str | None = None,
) -> str: ...
def reply(
    p: Principals, thread: str, text: str, *, author_name: str | None = None, client_id: str | None = None
) -> str: ...
def resolve(p: Principals, thread: str, resolved: bool = True) -> None: ...
def edit_comment(p: Principals, comment: str, text: str) -> None: ...
def delete_comment(p: Principals, comment: str) -> None: ...
def threads(p: Principals, node: str, *, resolved: bool | None = None) -> list[dict]: ...
def reanchor_threads(p: Principals, node: str, anchors: dict[str, str]) -> list[dict]: ...
```

- The anchor is opaque. Drive stores it and lists it; the app resolves it on
  screen. Writer uses the comment id in the body, Sheets uses sheet plus
  cell id [005 §3, 011 §11].
- Adding a comment or resolving a thread needs COMMENT. Editing or deleting
  one needs EDIT, or being its author [005 defaults].
- A trashed node refuses new comments and edits [005 defaults].
- Reading threads needs READ, except for a Guest, who needs COMMENT.
- A guest's comment carries `owner = "Guest"` plus the `author_name` the
  visitor typed. The server sets the author; the client never does
  [008 §6].
- Mentions go into the comment's `mentions` field, each person once. Only
  people a picker on that node offers count: enabled users with the Suite User
  role, and those the node names who can read it. A Guest's or a share link
  author's comment stores only people who can read. A mention produces one
  `Drive Notification` for someone with access. Someone without one only gets
  it from a signed-in author who holds COMMENT on their own access and wrote
  `@[user]`, and never if a **Deny** naming them or their group keeps them out;
  an author who holds MANAGE also gives them COMMENT. An edit tells only people
  the comment's records never named.
- A create or a reply may carry a `client_id` (1 to 64 letters, digits,
  `-` or `_`), unique per node. A resend with the same id, after its answer
  was lost, writes nothing and answers the thread or comment the first send
  made: no second row, activity or notification. A reply id already used in
  another thread is refused with a conflict. A write without one is never
  matched.
- Each create, reply, resolve, edit or delete that changes a row calls the
  node's content type `threads_changed(node)` (§10.1) once the request
  commits, so the app can tell the document's open tabs to read the threads
  again. A resend or a resolve that changes nothing calls nothing. A failing
  callback is logged and never undoes the write.
- `reanchor_threads` gives threads of one document new anchors, as when the
  app's text came back under new ids after a restore. It needs EDIT and
  takes the node's lock. It moves at most 200 threads, all or none: a thread
  of another node refuses the whole call. Only `anchor` changes; resolved
  state, authors, timestamps and modified-by stay. An empty map writes
  nothing and calls nothing; otherwise `threads_changed(node)` follows the
  commit.

### 9.4 Activity

`suite/drive/_core/activity.py`: `record()`, plus the recents, favourites,
and notification helpers.

```python
def record(p: Principals, node: str, action: str, *, detail: dict | None = None) -> str: ...
```

Columns: `node`, `action`, `actor`, `at`, `via_link`, `client`, `detail`
(JSON) [011 §10]. The verb set is the eleven of §3.8: today's nine, with
`delete` split into `trash`, `restore`, and `delete`.

| Verb | Written by | `detail` keys |
|---|---|---|
| `create` | every create, `copy`, `finish_upload`, DAV LOCK-create | `kind`, `title`, `size`, `blob`, `content_doctype`, `copied_from` |
| `rename` | `update(title=)` | `old_title`, `new_title` |
| `move` | `update(parent=)` | `from`, `to`, `from_root`, `to_root` |
| `edit` | replace, `take_version`, `restore_version` | `blob`, `size`, `version` |
| `trash` | `update(state="Trashed")` | `trash_root`, `nodes` (the subtree count) |
| `restore` | `update(state="Active")` | `trash_root`, `nodes`, `reparented_to` |
| `delete` | `purge`, the daily trash sweep | `nodes`, `bytes` |
| `comment` | thread create, reply, resolve | `thread`, `comment`, `resolved` |
| `share_add` | a `Drive Grant` insert | `principal`, `new_role`, `expires_on`, `has_password` |
| `share_edit` | a `Drive Grant` update, and rotate | `principal`, `old_role`, `new_role`, `old_principal` |
| `share_remove` | a `Drive Grant` delete | `principal`, `old_role`, `scope`, `rows` |

`delete` means purge and nothing else. A row written before Build carries
today's single `delete` verb; §14.6 states how Build maps it.

Rules.

- One activity row per grant write, always. Publish and unpublish are grant
  writes whose principal is `$PUBLIC`; the UI labels them. There is no
  publish verb and no system actor [007 §7].
- `actor` is the session user, `Guest` included. The token is never an
  actor; `via_link` records which link decided the right [008 §6].
- `client` holds the User-Agent on WebDAV requests only [009 §10].
- Activity rows survive grant deletion and node trash. They go on purge
  [007 §7].
- `touch` writes no activity row. It is one indexed update [005 §4].
- A preview push writes no activity row [012 §8].

### 9.5 Recents, favourites, notifications

| Table | Written by | Read by | Cleared by |
|---|---|---|---|
| `Drive Recent` (`user`, `node`, `opened_at`, unique on the pair) | opening a node | the `recents` view | `DELETE /views/recents`, which never touches favourites [014] |
| `Drive Favourite` (`user`, `node`, unique on the pair) | the star toggle | the `favourites` view | the star toggle |
| `Drive Notification` (`activity`, `to_user`, `read`) | mentions, and grant writes naming a user | the notification list | mark-read |

- Opening a node writes a Recent, never an Activity [011 §10].
- A `recents` view row adds `opened_at`, the visit timestamp, to the base node
  fields.
- A Notification is a pointer at one Activity row. Its message renders from
  that row and cannot drift [011 §10].
- All three are deleted when their node is purged (§8.8).

**Share email** [issue 44, D21, D22]. A grant write asks for one explicitly:
`send_to` on a new `$LINK`, or `notify: true` on an `<email>` principal. The
email names the sharer, the node title, and the role, and links to `/l/<token>`
for a link or `node_url(node)` for a user, as an absolute URL. `grant`
registers one after-commit callback that pushes a `frappe.enqueue` job; the
job calls `frappe.sendmail`. Sending is never on the request path. The
callback catches and logs any push failure, such as Redis being down, so the
request still answers with the committed grant and a retry never mints a
second link. A mail failure never fails the grant. The in-app Notification above is written
either way.

Every mutating Drive workflow publishes one payload-free `drive:changed`
realtime event after commit to each affected user's room. Affected users are
the node owner and user or group grant holders that can be resolved for the
changed tree. Grant replacement also includes the displaced direct holder.
Frappe deduplicates identical user/event publications in one transaction.
Rollback publishes nothing. The event carries no node or root id.

A visit is the exception. It changes only the visitor's Recent list, so it
publishes the payload-free `drive:recent` to the visitor's room instead, and
an open page refreshes only its Recent reads.

---

## 10. Content app contract

One object per app is registered with the private content registry. The
contract types are exported by `suite.drive`; product adapters define their
`SPEC` with `from suite import drive`. Drive calls the app through that
object. The app uses only the package-root operations in §10.5 [005 §7].

### 10.1 `ContentTypeSpec`

```python
# suite/drive/_core/content.py (definition; re-exported by suite.drive)
from collections.abc import Callable
from dataclasses import dataclass
from typing import IO


@dataclass(frozen=True)
class Satellite:
    """A doctype that takes its rights from a content document's node: Read
    to see, Edit to change. Drive supplies the per-row check and the list
    filter; the app writes no permission code [005 §7]."""

    doctype: str
    link_field: str  # fieldname on `doctype` holding a Link to the content doctype


@dataclass(frozen=True)
class ContentTypeSpec:
    # identity. Set once, never changes.
    doctype: str  # the app's document doctype, e.g. "Writer Document"
    mime: str  # the mime written on the Drive Node, e.g. "frappe/writer"
    node_field: str  # fieldname holding the Link to Drive Node [005 §1]
    default_export: str | None = None  # WebDAV and ZIP format key; None = invisible over DAV [009 §3]
    export_formats: tuple[str, ...] = ()  # formats `export` accepts; includes default_export when set
    listing_type: str | None = (
        None  # the `?type=` value that lists these documents: document | spreadsheet | presentation
    )

    # factories. Drive creates the node first, then calls these.
    create_empty: Callable[[str], str] = None
    """(node) -> docname. Insert an empty document bound to `node`."""
    duplicate: Callable[[str, str], str] = None
    """(source_docname, node) -> docname. Used by copy, duplicate, and
	new-from-template [012 §4, §6]."""
    import_from_file: Callable[[str, str], str] | None = None
    """(file_node, node) -> docname. An xlsx becoming a sheet [005 §5]."""

    # bytes
    export: Callable[[str, str], tuple[IO[bytes], str]] | None = None
    """(docname, format) -> (stream, mime). Streamed, never stored [006 §2]."""
    version_bytes: Callable[[str], tuple[IO[bytes], str]] | None = None
    """(docname) -> (stream, mime). The bytes Drive stores as a version."""
    restore_version: Callable[[str, IO[bytes]], None] | None = None
    """(docname, stream) -> None. Drive has already taken a version of the
	current state, so this call is not destructive."""

    # preview. True when the app calls previews.push_preview; Drive never
    # renders a document and documents get no gap sweep [006 §3, §8].
    pushes_preview: bool = False

    # cleanup. (docname) -> None: delete the document and its app-owned
    # rows. Drive never reaches into app tables [005 §2].
    on_purge: Callable[[str], None] | None = None

    satellites: tuple[Satellite, ...] = ()

    # media sweep. (docname) -> the node ids the body still names. Only the
    # app can read its own body, so only the app can answer [012 §5].
    used_nodes: Callable[[str], set[str]] | None = None

    # comments. (node) -> None, after a comment write on the node commits
    # (§9.3). The app tells the document's open tabs to read the threads
    # again; a failure is logged and never undoes the write.
    threads_changed: Callable[[str], None] | None = None
    # Called after a grant or link change at or above the node commits (§5.11).
    # The app makes the document's open tabs check their access again.
    access_changed: Callable[[str], None] | None = None
```

Every callable takes and returns names, never documents. `create_empty`,
`duplicate`, and `on_purge` are required; the rest are optional and their
absence removes a capability, never breaks Drive.

### 10.2 The `DriveContent` mixin

```python
class DriveContent:
    """Mixin for a content doctype. Provides the four calls, and refuses
    the three fields Drive owns."""

    @property
    def node(self) -> str: ...
    @property
    def node_title(self) -> str: ...  # read-only, from the node

    def drive_check(self, role: int) -> None: ...  # point check, raises
    def drive_touch(self) -> None: ...  # debounced
    def drive_take_version(self, *, kind="auto", label=None) -> int: ...
```

Provides: the node id, the node title as a read-only property, the point
permission check, `touch`, and `take_version`. It also registers the
`before_insert` guard that refuses a document with no node.

Forbids, checked at boot by `content.validate_registry()` and by a test:

| Forbidden | Why |
|---|---|
| a `title` field | the title lives on the node only, with no mirror in either direction [005 §1] |
| a trashed or trashed-at field | the node state is the only lifecycle truth [005 §2] |
| share code, share endpoints, a share dialog | sharing has one home [005 §6] |
| a "document without a node" fallback | under [005 §5] that state cannot exist, so it is an error, not a case |

### 10.3 Registry and hook

```python
# suite/drive/_core/content.py
def registry() -> dict[str, ContentTypeSpec]: ...  # cached per site
def spec_for(doctype: str) -> ContentTypeSpec: ...
def validate_registry() -> None: ...


def touch(p: Principals, doctype: str, docname: str) -> None: ...
def list_media(p: Principals, node: str) -> list[dict]: ...
def sweep_unused_media() -> dict: ...


# suite/drive/framework.py
def doc_has_permission(doc, ptype="read", user=None, debug=False) -> bool: ...
def doc_query_conditions(user: str | None = None, doctype: str | None = None) -> str: ...
def satellite_has_permission(doc, ptype="read", user=None, debug=False) -> bool: ...
def satellite_query_conditions(user: str | None = None, doctype: str | None = None) -> str: ...
```

`registry()` reads the `drive_content_types` hook, a list of dotted paths to
`ContentTypeSpec` objects, and keys the result by `spec.doctype`.

The four hook signatures are implemented by `suite.drive.framework`. They are
the framework's, not ours. `has_permission` hooks
are called as `method(doc=doc, ptype=ptype, user=user, debug=debug)`
(`frappe/permissions.py:500`), and `permission_query_conditions` hooks as
`method(user, doctype=doctype)` (`frappe/model/db_query.py:1339`). A
handler that drops either keyword raises `TypeError` at request time.

`doc_has_permission` maps the ptype to a role with the §4 table, resolves
the node from `spec.node_field`, and answers one point check.
`satellite_has_permission` resolves the content document through
`Satellite.link_field`, then its node, and answers READ for a read ptype and
EDIT for anything else [005 §7].

`doc_query_conditions` returns the ancestor-union grant predicate from §5
against `<doctype>.<node_field>`. It replaces today's owner-or-direct-share
SQL (`suite/drive/overrides/file.py:530`), which cannot see a
folder-inherited grant.

### 10.4 Hook entries

A content doctype adds these lines to `suite/hooks.py`:

```python
drive_content_types = [
    "suite.writer.drive.SPEC",
    "suite.slides.drive.SPEC",
    "suite.sheets.drive.SPEC",
]

has_permission = {
    "Writer Document": "suite.drive.framework.doc_has_permission",
    "Presentation": "suite.drive.framework.doc_has_permission",
    "Sheet": "suite.drive.framework.doc_has_permission",
}

permission_query_conditions = {
    "Writer Document": "suite.drive.framework.doc_query_conditions",
    "Presentation": "suite.drive.framework.doc_query_conditions",
    "Sheet": "suite.drive.framework.doc_query_conditions",
}
```

A satellite doctype adds two more, pointing at the satellite targets:

```python
has_permission = {
    "Sheet Op Log": "suite.drive.framework.satellite_has_permission",
}

permission_query_conditions = {
    "Sheet Op Log": "suite.drive.framework.satellite_query_conditions",
}
```

The doctype's role row stays a wide-open `All` row, as `Writer Document`
has today [005 §6]. Guest access exists only through link grants.

Deleted with this: `doc_events` entries pointing at
`suite.drive.overrides.file.sync_content_file` (`suite/hooks.py:232-243`),
`suite.writer.overrides.filter_templates`,
`suite.writer.overrides.template_has_permission`,
`suite.writer.overrides.version_has_permission`,
`suite.slides...presentation.has_permission`, and
`suite.sheets.permissions.*`.

### 10.5 The public calls a content app makes

| Call | When | Cost |
|---|---|---|
| `drive.check(node, role)` | autosave, editor open | one point read, under 0.15 ms [design benchmark] |
| `drive.touch(doctype, docname)` | the save path, debounced | one indexed update, no doc load, no events [005 §4] |
| `drive.take_version(node, kind=..., label=...)` | an explicit "save a version" | one insert plus one `put_blob` |
| `drive.create_document(...)` or `drive.copy(...)` | new, duplicate, new-from-template | one transaction [005 §5] |
| `drive.push_preview(node, image_bytes, mime)` | Slides browser preview capture | one permission check and one preview replacement [012 §8] |

In each product adapter, `drive` in this table means:

```python
from suite import drive
```

No lower-level operation flows from app to Drive. The `ContentTypeSpec`
callbacks flow in the other direction when Drive asks an app to work with its
own document body. The "quiet write" of the original
question is not needed: the doc events it dodged mirrored title and trash,
and those are gone [005 §4].

### 10.6 Media listing and the unused-media sweep

`list_media(node)` answers one Read check on the document, then returns
every child node paired with a signed `/f/` URL for its blob, minted with a
15-minute TTL. The page re-requests at two thirds of the TTL, so at 10
minutes [012 §2, §3].

`sweep_unused_media()` runs daily. Drive owns the whole mechanism; the app
answers one question [012 §5].

1. Select document nodes whose `content_modified` is newer than the last
   run.
2. For each, call `spec.used_nodes(docname)`.
3. Keep every Active child media node that is in the answer or whose
   `creation` is newer than 7 days.
4. Read the bytes of every `Drive Node Version` of the document and keep
   every remaining node whose id appears in them. Each stored format names a
   picture by node id in plain text: the `writer-document/1` envelope in its
   `html` mirror, legacy Writer HTML (Build rewrote its ids), the
   `presentation/1` and `sheet/1` JSON, and the content layer's
   `{app}-document/2` record in its `media` list. A node id is an opaque
   hash, so a match anywhere is a reference. Restoring an old version
   therefore never brings back a picture that is gone.
5. Purge what is left, quietly. It does not go to the owner's Trash:
   document media is internal to the document, its owner never put it in
   Drive as a file, and a picture restored on its own has nowhere in the
   body to go back to. The purge is the §8.8 cascade, so the node's
   comments, previews, versions, grants and activity go with it and its
   bytes are released from the root's charge.

An app with no `used_nodes` is skipped, and its media is never swept. A
document whose `used_nodes` raises, or one of whose versions cannot be read,
is logged and skipped with all its media kept.

Slides answers its legacy slide thumbnails as used. A deck from before Drive
keeps `Slide.thumbnail` as an old file address (`/private/files/…` or a blob
URL). Build left that value as it was and turned the `File` behind it into a
media node below the deck, and the address still serves the picture. Slides
resolves each thumbnail URL to its blob, through the `File` row or the blob
URL itself, and reports the media node below the deck that holds that blob.

### 10.7 Worked declarations

Each is checked against the doctype as it stands today. The "app must add"
column is the work the app owes.

**Writer Document** (`suite/writer/doctype/writer_document/`). Fields today:
`content` (the Yjs body), `settings`, `versions` (child table of
`Writer Doc Version`), `updates`, `ycomments`, `html`, `collab`. It already
has no title field and no trashed field, so it is compliant on [005 §1] and
[005 §2].

```python
from suite import drive


SPEC = drive.ContentTypeSpec(
    doctype="Writer Document",
    mime="frappe/writer",
    node_field="node",
    default_export=None,
    export_formats=("html",),
    create_empty=create_empty,
    duplicate=duplicate,
    export=export,
    version_bytes=version_bytes,
    restore_version=restore_version,
    pushes_preview=False,
    on_purge=on_purge,
    satellites=(),
    used_nodes=used_nodes,
)
```

App must add: a `node` Link field; `export` reading the stored `html`
column; `used_nodes` scanning the body for embed node ids. App must delete:
`Writer Version` (its rows become `Drive Node Version`),
the `versions` field and its child table `Writer Doc Version`,
`Writer Template` (its rows become Writer Documents with `is_template`),
`ycomments` (its comments become Drive threads),
`filter_templates` and `template_has_permission`
(`suite/writer/overrides/__init__.py:9,16`),
`new_version` and `save_comments`
(`writer_document.py:40,110`), and `update_file` (`writer_document.py:100`),
which is replaced by `touch`.

Accepted on 2026-09-05 in [accepted decisions](#accepted-decisions): Writer
documents stay hidden over WebDAV, so `default_export` is `None`.
The explicit HTML export remains available through the content API's
`format` parameter. This decision does not remove app export behavior.

**Presentation** (`suite/slides/doctype/presentation/`). Fields today:
`slides` (child table), `title`, `slug`, `theme`, `thumbnail`,
`is_template`, `is_composite`, `reference_presentations`.

```python
from suite import drive


SPEC = drive.ContentTypeSpec(
    doctype="Presentation",
    mime="frappe/slides",
    node_field="node",
    default_export=None,
    create_empty=create_empty,
    duplicate=duplicate,
    export=None,
    version_bytes=version_bytes,
    restore_version=restore_version,
    pushes_preview=True,
    on_purge=on_purge,
    satellites=(drive.Satellite(doctype="Slide", link_field="parent"),),
    used_nodes=used_nodes,
)
```

App must add: a `node` Link field; `used_nodes` reading every
`Slide.elements` `src`, `Slide.background`, and every poster.
App must delete: `title` and `is_template` (both move to the node),
`thumbnail` and its File handling (`presentation.py:109-189`, `:361-395`),
the composite public invariant (`presentation.py:29-40`), the forced-public
row (`presentation.py:47-61`), the `is_template` early return
(`presentation.py:43`), `get_permission_query_conditions` and
`has_permission` (`presentation.py:490-498`), the webp convert-and-delete
(`presentation.py:581-625`), and `suite/slides/api/file.py` entire.
Slides keeps its browser capture and pushes it through `drive.push_preview`
[012 §8]. Conversion to webp happens before the node exists [012 §9].

**Sheet** (`suite/sheets/doctype/sheet/`). Fields today: `title`,
`sheets_data`, `head_seq`, `head_snapshot`, `trashed`, `trashed_on`,
`trashed_by`.

```python
from suite import drive


SPEC = drive.ContentTypeSpec(
    doctype="Sheet",
    mime="frappe/sheet",
    node_field="node",
    default_export=None,
    create_empty=create_empty,
    duplicate=duplicate,
    import_from_file=import_from_file,
    export=None,
    version_bytes=version_bytes,
    restore_version=restore_version,
    pushes_preview=False,
    on_purge=on_purge,
    satellites=(
        drive.Satellite(doctype="Sheet Op Log", link_field="sheet"),
        drive.Satellite(doctype="Sheet Collab State", link_field="sheet"),
    ),
    used_nodes=used_nodes,
)
```

App must add: a `node` Link field; `import_from_file` for the xlsx path.
App must delete: `title`, `trashed`, `trashed_on`, `trashed_by`,
`head_snapshot` (it retargets to a `Drive Node Version`),
`after_insert`'s `create_drive_file` (`sheet.py:55`),
`suite/sheets/trash.py` and its 30-day purge, the three DocShare endpoints
`share_sheet`, `unshare_sheet`, `get_sheet_shares`, and
`suite/sheets/permissions.py`. `Sheet Snapshot` is dropped; its rows become
`Drive Node Version` rows field for field, because its schema already
carries `seq`, `kind` (auto, milestone, named), `label`, `pinned`, and
`actor` [011 §11].

Accepted on 2026-09-05 in [accepted decisions](#accepted-decisions): Slides and
Sheets also declare `default_export = None`. All three content apps stay
hidden over WebDAV for this release. Enabling document exports over WebDAV
is later work, not a requirement of the initial rewrite.

---

## 11. HTTP API

Real routes under `/api/suite/drive/`, mounted by a translator, not a
dispatcher [014 §1, §2]. The app segment (`drive`) exists because eight
suite apps share one site and two of them want the noun `attachments`.

### 11.1 The translator

```python
# suite/drive/http/translator.py
import re

import frappe
from werkzeug.exceptions import NotFound

PREFIX = "/api/suite/drive/"
TARGET = "/api/v2/method/suite.drive.http.routes."

# (method, pattern, handler, path-segment names)
ROUTES = (
    ("POST", re.compile(r"^nodes$"), "node_create", ()),
    ("GET", re.compile(r"^nodes/([^/]+)$"), "node_get", ("node",)),
    ("PATCH", re.compile(r"^nodes/([^/]+)$"), "node_patch", ("node",)),
    ("DELETE", re.compile(r"^nodes/([^/]+)$"), "node_purge", ("node",)),
    ("GET", re.compile(r"^nodes/([^/]+)/children$"), "node_children", ("node",)),
    # ... one tuple per row of the table in 11.2
)


def handle_before_request() -> None:
    request = frappe.local.request
    path = request.path
    if not path.startswith(PREFIX):
        return

    rest = path[len(PREFIX) :].rstrip("/")
    for method, pattern, handler, names in ROUTES:
        if method != request.method:
            continue
        match = pattern.match(rest)
        if not match:
            continue

        # form_dict already holds the JSON body and the query string:
        # make_form_dict ran at frappe/app.py:221, before this hook at :226
        frappe.local.form_dict.update(dict(zip(names, match.groups(), strict=True)))
        frappe.local.form_dict.pop("cmd", None)

        target = TARGET + handler
        request.environ["PATH_INFO"] = target
        # `path` is assigned from PATH_INFO when the Request is built
        # (werkzeug/wrappers/request.py:124) and read again by
        # get_api_version() (frappe/api/__init__.py:104). frappe/app.py:215
        # already read it, so rewriting environ alone would route to v2 and
        # answer in the v1 envelope.
        request.path = target
        for cached in ("full_path", "url", "base_url"):
            request.__dict__.pop(cached, None)
        return

    raise NotFound
```

Facts this depends on, all verified on this bench.

| Fact | Where |
|---|---|
| `API_URL_MAP` is built at import time, so an app cannot add a rule | `frappe/api/__init__.py:92` |
| `before_request` runs at the end of `init_request` | `frappe/app.py:226` |
| `validate_auth()` runs after `init_request`, so API-key auth is not resolved at translate time; delegating means Drive never re-implements it | `frappe/app.py:118` |
| `/api/` is dispatched before the GET/HEAD/POST method gate, so PATCH and DELETE reach `frappe.api.handle` | `frappe/app.py:134` |
| `frappe.call(method, **frappe.form_dict)` turns form_dict keys into handler kwargs | `frappe/api/v2.py:71` |
| Success is `{"data": ...}` | `frappe/api/__init__.py:69` |
| Failure is `{"errors": [{"type", "message"}]}` | `frappe/utils/response.py:62` |

The hook is added to the existing list in `suite/hooks.py:336` beside the
WebDAV dispatcher. Suite also adds `/api/suite/drive/uploads/` to
`streaming_request_paths` so chunk bodies stream (§8.4).

Every handler in `suite/drive/http/routes.py` is `@frappe.whitelist` with
its verb declared, for example `@frappe.whitelist(methods=["PATCH"])`.
Routes reachable by a guest or a link holder add `allow_guest=True`. A
handler parses nothing beyond its arguments: it seeds principals from
`X-Drive-Links` (§4), calls the private Drive workflow, and maps the exception [014 §4].

### 11.2 Route table

`R` is the role and the node it is answered against. Every row of the table
is one `Route` in `suite/drive/http/translator.py`, and each row declares
what travels: a `body` TypedDict on every POST, PUT and PATCH (`Empty` when
nothing is sent), a `query` TypedDict on a GET or DELETE that takes
arguments, an `output` TypedDict, and the refusals it may answer. A row
whose bytes are not JSON (a chunk PUT, a download GET) is marked `stream`.
Every route under `/nodes/<id>` may raise `DriveNotFound`, `DriveLocked`,
and `DriveLinkExpired`; the translator puts that trio first on each of those
rows, so only extra errors are listed below. A malformed argument is a plain
400 `DriveError` and is never declared. The contract export
(`suite.composition.contract.write_all`) reads these declarations, so the
generated client validates every request and knows every answer.

Three answer shapes recur. A write that creates or changes one resource
answers that resource's shape (a node, a grant, a version, a thread, a
comment). A write that removes or touches rows answers `{count: <n>}`: every
DELETE, a purge, a visit, a star, a read receipt. A listing answers a cursor
page (§11.4).

**Nodes**

| Method | Path | R | Body | `data` | Extra errors |
|---|---|---|---|---|---|
| POST | `/nodes` | UPLOAD on `parent_node` | one body per kind: `{kind: "folder", parent_node, title}` \| `{kind: "file", parent_node, title, blob, size, mime, content_modified?}` \| `{kind: "link", parent_node, title, url}` \| `{kind: "document", parent_node, title, content_doctype, from_node?, is_template?}` | node shape | 403, 409, 413 |
| GET | `/nodes/<id>` | READ on node | `?expand=access,audience,breadcrumbs,contents_size,preview` | node shape | none |
| PATCH | `/nodes/<id>` | see §8.2 | `{title}` \| `{parent_node, expect_parent_node?}` \| `{state}` \| `{parent_node, state: "Active"}` for restore \| `{content_modified}` | node shape | 403, 409 (`DriveMoved` when `expect_parent_node` no longer holds), 413 |
| DELETE | `/nodes/<id>` | MANAGE on node | none | `{count}` | 403, 409 when the node is not a trash root |
| GET | `/nodes/<id>/children` | READ on node | `?limit=&cursor=&order_by=&ascending=&type=folder,document,spreadsheet,presentation,pdf,image,video,audio&expand=access,audience,breadcrumbs,contents_size,preview` | cursor page of node shapes | 409 on a document node |
| POST | `/nodes/<id>/copy` | READ on node, UPLOAD on `parent_node` | `{parent_node, title?}` | node shape | 403, 409, 413 |
| POST | `/nodes/batch` | per node | `{nodes: [...], patch: {...}}` | batch shape | none |
| POST | `/nodes/batch/purge` | MANAGE on each node | `{nodes: [...]}` | batch shape | none |
| PUT | `/nodes/<id>/content` | EDIT on node | `{upload_id, checksum?, content_modified?}` | node shape | 403, 413 |
| GET | `/nodes/<id>/content` | READ on node | `?format=` for documents; `?download=1` saves a file instead of showing it | 302 to a signed `/f/` URL, or the streamed export | 403 |
| GET | `/nodes/<id>/media` | READ on node | none | `{media: [{node, title, mime, size, url, expires}]}` | 403 |
| POST | `/nodes/<id>/preview` | EDIT on node | `{image: <base64>, mime}` | `{preview: {...}}` | 403 |
| GET | `/nodes/<id>/activity` | READ on node; `share_*` rows need MANAGE | `?limit=&cursor=` | cursor page of activity rows | none |
| POST | `/nodes/<id>/visit` | READ on node | none | `{count}` | none |
| PUT | `/nodes/<id>/favourite` | READ on node | none | `{count}` | 403 on a trashed node |
| DELETE | `/nodes/<id>/favourite` | READ on node | none | `{count}` | none |

`POST /nodes` takes four bodies, one per kind, and `kind` picks the body. The
generated client exposes them as four operations
(`node_create.create_folder`, `.create_file`, `.create_link`,
`.create_document`), so a folder cannot be sent with a `url` and a document
cannot omit its `content_doctype`. A title collision, for every kind,
answers `DriveConflict` with `free_title` in the error envelope (§8.6,
§11.6).

A move may name the folder the caller last saw the node in,
`expect_parent_node`. When the node is no longer there, the move is refused
with `DriveMoved` (a `DriveConflict`, 409) before any write (§8.2, §8.7).
That is what makes Undo safe: undoing an earlier move cannot pull a node out
of the folder a later move put it in.

`POST /nodes/batch/purge` is `DELETE /nodes/<id>` per node, each in its own
savepoint, with one activity row per purged node (unified frontend ask D15).
It purges the shallowest selected nodes first. A selected node below a
selected folder that was purged is gone with it, and is reported in `ok`.
It is a separate route rather than a `purge` flag on `POST /nodes/batch`, so
each route takes one body shape.

`GET /nodes/<id>/media` is the deck-media call. It runs one READ check on
the document, then mints a signed `/f/` URL per child node with a 15-minute
TTL. The page calls it again at 10 minutes [012 §2, §3, 014].

**Downloads**

| Method | Path | R | Body | `data` | Errors |
|---|---|---|---|---|---|
| POST | `/downloads` | READ on every selected node | `{nodes: [...]}` | download shape | 404, 409 |
| GET | `/downloads/<id>` | the requester | none | download shape | 404 |
| GET | `/downloads/<id>/content` | the requester; READ on every member | none | streamed ZIP | 404, as an HTML page |

A download is one person's zip of one or more nodes. Its name is 128 random
bits. `POST /downloads` records a `Drive Download` row in `Preparing` and
queues a job on the long queue after commit. The download shape is `{name,
title, status, delivery, size, expires_at, error, url}`. `status` is
`Preparing`, `Ready`, `Failed`, or `Expired` once a ready zip's day is over;
`url` is set only while it is `Ready`. One node names the zip after itself.
Several nodes under one readable folder name it after that folder. Anything
else is "Suite download.zip".

Asking again for the same nodes with the same links answers the caller's
`Preparing` or `Ready` row instead of building a second zip; a ready zip whose
member the caller can no longer read is not reused. A caller may have three
downloads `Preparing` at once, and a fourth is refused with `DriveConflict`.
Every Guest is one requester, so Guests are counted per set of links.

`delivery` says how the zip reaches the caller. A signed-in caller who reads
every selected node through their own principals gets an `Inbox` download:
the job is built with those principals alone, and a `Drive Notification` that
points at the download, not at an activity row, links the zip; the page that
asked polls as well, so the download also starts there while it stays open. A
Guest, or a caller who reads a selected node only through a share link, gets
a `Page` download: the row keeps the request's link credentials, there is no
notification, and the page that asked polls `GET /downloads/<id>` and opens
`url` itself. A browser navigation carries no `X-Drive-Links` header, so the
content route adds the recorded links to the caller's own principals.

The job checks READ on every selected node and every active descendant before
it writes bytes. One unreadable member fails the whole zip. It caps
uncompressed bytes at 4 GiB and writes `ZIP_STORED` entries, as Zip64 so a
file over 2 GiB fits, into a spooled file. `put_blob` then copies that file
into the active storage driver as a private `File Blob`, so the worker needs
free temporary disk of about twice the zip's size, up to 8 GiB. The job then
marks the row `Ready` or `Failed`, and an `Inbox` download notifies its
requester and emits `drive:changed`.

The content route rechecks READ on every recorded member, even one that has
moved out of the folder, before it streams the blob through the active
storage driver. A missing, trashed or unreadable member, a revoked or expired
link, or an expired zip refuses it. A browser opens this route itself, so a
refusal answers 404 as an HTML page that says why, not as a JSON envelope. A
download is visible only to its requester.

A zip expires 24 hours after it is ready. A download still `Preparing` an hour
and a quarter after it was asked for, which is the job timeout and a margin,
has stalled: `GET /downloads/<id>` answers it `Failed` at once, so a waiting
page stops, asking again neither reuses it nor counts it among the three, and
a job that only starts then builds nothing.
An hourly job then records it `Failed` and notifies an `Inbox` requester. A
download whose job
cannot be queued fails at once. The same job deletes expired downloads and
their notifications. The storage collector then frees the blob, because
`Drive Download.blob` is its only reference.

**Uploads**

| Method | Path | R | Body | `data` |
|---|---|---|---|---|
| POST | `/uploads` | UPLOAD on `parent_node`, EDIT on `replaces` | `{parent_node, filename, size, mime?, replaces?}` | `{mode, upload_id, ...}`; 409 with `free_title` when `filename` is taken by a node other than `replaces` |
| PUT | `/uploads/<upload_id>/chunk` | UPLOAD on `parent_node` | raw bytes, `?offset=` | `{upload_id, received}` |
| POST | `/uploads/<upload_id>/finish` | UPLOAD on `parent_node`, EDIT on `replaces` | `{parent_node, title, checksum?, content_modified?, replaces?}` | node shape |

`POST /uploads` refuses on the declared size before a session exists. A
size above the site's per-file limit (Frappe's `max_file_size`, 1 GB unless
the site sets its own) is `DriveFileTooLarge` (422), and it refuses that one
file only. A size the root has no room for is `DriveOverQuota` (413), never a
permission error [010 §5, 014]. It returns `DriveConflict` (409) with
`free_title` when an Active sibling of `parent` holds `filename`, before any
session exists (§8.4, unified frontend ask D11). With `replaces`, the session
is a replace session (§8.1): that file's own title does not collide, and the
session finishes only through that replace. Slide media uploads use this same call
and get the same error [012].

**Grants, links, publishing**

| Method | Path | R | Body | `data` |
|---|---|---|---|---|
| GET | `/nodes/<id>/grants` | MANAGE on node | `?principal=<p>` for the explain chain; `?inherited=1` for ancestor grants | `{grants: [...], owner, inherited?: [{grant, redacted, source_node, source_title}], access?: [{principal, role, source_principal, source_node, source_title}], explain?: {role, source, rows}}` |
| PUT | `/nodes/<id>/grants/<principal>` | MANAGE on node | `{role, expires_on?, password?, send_to?, notify?}` | grant row |
| DELETE | `/nodes/<id>/grants/<principal>` | MANAGE on node | `?below=1` for revoke-below | `{count}`: 1, or the rows removed with `below=1` |
| PATCH | `/grants/<id>` | MANAGE on the grant's node | `{role, expires_on?, password?}` | grant row |
| DELETE | `/grants/<id>` | MANAGE on the grant's node | none | `{count}` |
| POST | `/grants/<id>/rotate` | MANAGE on the grant's node | none | grant row |
| POST | `/links/unlock` | none | `{token, password}` | `{ticket, expires}` |

- A grant is written two ways. `PUT .../grants/<principal>` creates or
  replaces the row for one principal under the node, and is how a share is
  made. A row that exists is addressed by its id: `PATCH /grants/<id>`
  changes it and `DELETE /grants/<id>` removes it. This is the only way to
  change or remove a share link, because its `$LINK:<token>` principal is the
  credential and never belongs in a path (§4.4). The share dialog edits the
  rows it listed by id, and never rebuilds a principal spelling.
- Publish is `PUT .../grants/$PUBLIC {role: 10}`. Either DELETE removes only
  the local grant, for every principal. It never writes a deny. An explicit
  deny is `PUT .../grants/<principal> {role: 0}`, including `$PUBLIC`.
  Inherited access after deletion is shown by the grants explanation.
  There are no separate publish activity verbs [007 §1; accepted decisions].
- `?below=1` on the principal DELETE is `revoke_below` (§5.10). It deletes
  the principal's grants on the node and on every node under it, and `count`
  is the rows removed [002].
- A link is created with principal `$LINK`; the server mints the 22-char
  base62 token and returns `url = "/l/<token>"`. Rotate and the grant list
  return the same `url` for every link grant [008 §1, 014; unified frontend
  ask D17].
- A grant row is `{name, node, principal, role, person?, expires_on,
  has_password, sent_to, url?}`. `principal` is the stored spelling (§4.4)
  and the row key; `person` is the §11.3 person object, present when the
  principal is a user, so the dialog shows a name and an avatar without a
  second request. `owner` on the list is the person whose Personal root
  holds the node, `null` in the Shared root. The dialog also shows
  "Added by <name>" from the node's own `owner` (§11.3) when that is a
  different person, and always in the Shared root, so the person who added
  the node stays visible. That line is not the Owner row [R2-T1-24]. `grants` holds the node's
  local rows, expired ones included. `inherited` holds every live grant on
  an ancestor, nearest
  ancestor first, read in one query over the chain (`EXPLAIN_SQL` without
  the node itself). A deny on the node itself is local and stays in
  `grants` [issue 44, D19].
- `access` comes with `inherited`. It gives the role each user, group,
  `$GENERAL` and `$PUBLIC` named by a live grant really holds on the node,
  and the grant that gives it, so the dialog never shows a lower share as a
  person's access (ADR 0003). `source_principal` is the principal of that
  grant, such as a group the person is in. Links are left out.
- An inherited link row carries its secrets (token, `url`, `sent_to`, and
  the grant `name`) only when the caller has MANAGE on its source node.
  MANAGE on a child does not reach the parent, and an unprotected parent
  link opens the parent's whole subtree. Otherwise the entry has
  `redacted: true` and its `grant` is exactly `{node, principal: "$LINK",
  role, expires_on, has_password}`, with no other key. Every other entry has
  `redacted: false` and a full grant row.
- PUT and PATCH body: `role` and `expires_on` replace; an omitted or null
  `expires_on` clears the expiry, and a set one is RFC 3339 with its offset
  (§11.3). `password` patches: omitted keeps the
  hash, null or `""` clears it, a string sets it [issue 44, D20].
  `send_to: <email>` on `$LINK` mints the link, stores the address, and
  emails the link. It takes exactly one bare address; a list, a
  `Name <address>` form, or any other principal is refused with 400. `notify:
  true` on an `<email>` principal emails that user; it is never stored and
  omitted means no email (§9.5) [issue 44, D21, D22].
- `explain` is §5.8's object: `role`, `source`, and `rows`, each row
  `{node, depth, principal, role, expires_on, pass, held, winner}`
  [issue 44, D23].
- Refusals on the grant route: `$PUBLIC` above READ; `$PUBLIC` or `$LINK`
  naming a root node; `password` on a principal that is not `$LINK:*`; a
  link role above EDIT; a deny naming a Personal Root's own user inside
  that root. All are 403 [002, 007 §2, §5, 008 §8, §9].
- `rotate` mints a new token, keeps the role, the password, and the expiry,
  and writes one `share_edit` activity row carrying `old_principal`
  [008 §8].
- `unlock` takes the token in the body beside the password, because both
  are secrets and neither belongs in a URL or an access log. It verifies the
  passlib hash, counts failures per token in the site
  cache and refuses after 5 in 15 minutes with a 15-minute lockout. A wrong
  password before the limit answers 401 `DriveLocked`. The fifth failure, and
  every attempt during the lockout, answers 429 `RateLimitExceededError` with
  `Retry-After: <seconds left in the lockout>` [unified frontend ask D25].
  Success returns `ticket = exp + "." + HMAC-SHA256(site_secret, token + "|" +
  password_hash + "|" + exp)` with a 30-day `exp`. No row is written
  [008 §3].

Accepted in [accepted decisions](#accepted-decisions): expose `explain` as
`?principal=<p>` on `GET /nodes/<id>/grants`. The response includes the
explanation alongside grants. Test authorization and response shape.

`GET /l/<token>` is a website route, not an API route, served by
`suite/www/drive_link.py`. It resolves the grant and answers 302 to
`node_url(node)` with `#link=<token>` appended (§6.2). It sends no slug. An
unknown token answers 404 and an expired one 410, on the same page. The node
id never appears in a shared URL, and rotation changes the URL [008 §9;
unified frontend ask D24]. The old address `/drive/l/<token>` answers through
the same page until the composition redirect table sends it to `/l/<token>`
(unified frontend spec §14.3).

A composite deck's render is a Slides route, outside the Drive namespace.
It runs one READ check per referenced deck and returns a reference the
caller cannot read marked as unreadable, instead of dropping it silently
[007 §4, 012 §7].

**Views**

`GET /api/suite/drive/views/<name>`, cursor-paged. Frozen names:

| Name | Rows | Role |
|---|---|---|
| `shared` | the caller's grant roots outside their own Personal Root | per grant |
| `recents` | `Drive Recent` for the caller, newest first; each node row adds `opened_at`; Active nodes only | READ |
| `favourites` | `Drive Favourite` for the caller | READ |
| `trash` | Trashed nodes where `trash_root = name`, in roots the caller reaches | READ to list; EDIT or MANAGE to restore (§8.8) |
| `archived-roots` | Archived Roots holding a grant for the caller | per grant [001] |
| `templates` | readable nodes with `is_template = 1`, `?content_doctype=` filters | READ [012 §6] |
| `search` | title matches, ancestor-union grant filtered | READ |

`shared`, `recents`, `favourites`, `trash` and `search` accept the same
`?type=` as folder children, filtered in the query before the window. An
unknown value is refused (400). `templates` filters by `?content_doctype=`
instead, and `archived-roots` lists roots, not nodes; both refuse `?type=`
(400) rather than ignore it.

`DELETE /api/suite/drive/views/recents` clears the caller's recents and
never touches favourites [014]. `?nodes=a,b` clears those entries only; it
answers `{count}`. Every view excludes `is_template` nodes
except `templates`. Root nodes appear only through explicit root entry
points, not general node views. No view returns the children of a document node
[012 §1, 014].

Every node-valued view accepts `expand=access`; the workflow resolves roles
with one grant union for the page. `search`, `shared`, `favourites` and
`recents` also accept `expand=breadcrumbs`, because their rows come from anywhere in the
tree and the page shows where each one lives; the ancestor titles come from
one union for the page. There is no per-row access or breadcrumb query. Every node-valued view also accepts `audience` and `contents_size` (§11.3).

**Versions, comments**

| Method | Path | R | Body | `data` |
|---|---|---|---|---|
| GET | `/nodes/<id>/versions` | READ | `?limit=&cursor=` | cursor page of version rows |
| POST | `/nodes/<id>/versions` | EDIT | `{kind?: auto\|named\|milestone, label?}` | version row |
| PATCH | `/nodes/<id>/versions/<seq>` | EDIT | `{label?, pinned?}` | version row |
| DELETE | `/nodes/<id>/versions/<seq>` | MANAGE | none | `{count}` |
| GET | `/nodes/<id>/versions/<seq>/content` | READ | none | 302 to a signed `/f/` URL |
| POST | `/nodes/<id>/versions/<seq>/restore` | EDIT | none | the version taken of the head first, so the client can offer the way back; `null` when a zero-byte head left nothing to capture |
| GET | `/nodes/<id>/threads` | READ | `?resolved=` | `{threads: [...]}` |
| POST | `/nodes/<id>/threads` | COMMENT | `{anchor, text, author_name?, client_id?}` | thread row, its first comment inside |
| PATCH | `/nodes/<id>/threads` | EDIT | `{anchors: {<thread>: <anchor>}}` | `{threads: [...]}`, the moved threads |
| PATCH | `/threads/<id>` | COMMENT | `{resolved}` | thread row |
| POST | `/threads/<id>/comments` | COMMENT | `{text, author_name?, client_id?}` | comment row |
| PATCH | `/comments/<id>` | EDIT or author | `{text}` | comment row |
| DELETE | `/comments/<id>` | EDIT or author | none | `{count}` |

A version row is `{name, node, seq, kind, label, pinned, actor, person,
deleted_author, size, creation}`. `person` is the actor's name and avatar.
`deleted_author` is the email of whoever took a version that the legacy port
credited to Guest because their account was deleted; it is `null` on every
other version, and always `null` to a reader who is not signed in. A thread row is `{name, node, anchor, resolved, resolved_by,
resolved_at, creation, comments: [...]}` and a comment row is `{name, thread,
node, content, author, author_name, mentions, creation, modified}`.

**Notifications, roots, admin**

| Method | Path | R | Body | `data` |
|---|---|---|---|---|
| GET | `/notifications` | own | `?limit=&cursor=&unread=` | cursor page of `{activity, read, ...}` or `{download, read, ...}` |
| GET | `/notifications/unread-count` | own | none | `{unread: <n>}` |
| POST | `/notifications/read` | own | `{notifications: [...]}` or `{all: true}` | `{count}` |
| GET | `/roots` | signed-in caller | none | `{personal: {node, title}, organization: {node, title} \| null}` |
| GET | `/roots/<id>/usage` | own root, or Suite Admin for any | `?expand=breakdown` | `{used_bytes, reserved_bytes, quota_bytes, effective_quota}`; `breakdown` adds `by_type: [{type, bytes}]` and `largest: [{node, title, size, mime, kind, type}]` |
| PATCH | `/roots/<id>` | Suite Admin | `{quota_bytes}` \| `{state: "Archived"}` | root shape |
| DELETE | `/roots/<id>` | Suite Admin | none | `{count}` |
| POST | `/roots/<id>/trash/empty` | MANAGE on the root node | none | `{count}` |

`DELETE /roots/<id>` purges every node in an Archived Root. Only a Suite
Admin may call it, and only on an Archived Root. It removes the root pair
after descendant and reference cleanup (§3.2). The route id is the shared
root-node/metadata id. There is no reclaim clock
[010 §7]. The reservation functions stay Python-only for Meet and get no
HTTP endpoint [010 §3, 014].

`POST /roots/<id>/trash/empty` purges every trashed tree in the root (§8.8)
and counts the nodes removed. A caller below READ on the root gets 404, and
one below MANAGE gets 403 (§5.2).

`GET /roots` returns active root entry points only. `personal` is the
caller's Personal Root. `organization` is the active Shared Root when the
site has one, otherwise it is explicitly null.

**Settings and WebDAV**

These routes replace the `suite.drive.api.product` methods that touch Drive
data (§11.7). "Drive admin" is write permission on `Drive Disk Settings`,
today's `is_drive_site_admin` rule. None of these routes admits a guest.

| Method | Path | R | Body | `data` | Extra errors |
|---|---|---|---|---|---|
| GET | `/settings` | signed-in caller | none | `{webdav_enabled, auto_detect_links, writer_settings}`, the caller's §3.14 row; field defaults when the row does not exist | none |
| PATCH | `/settings` | signed-in caller | `{webdav_enabled}` | the same shape; creates the row on first write | none |
| GET | `/site-settings` | signed-in caller | none | `{is_admin, preview_size}`; a Drive admin also gets `webdav_enabled`, `webdav_allowed_methods`, `default_personal_quota`, `shared_quota` | none |
| PATCH | `/site-settings` | Drive admin | `{webdav_enabled}` | the admin shape | 403 |
| GET | `/webdav` | signed-in caller | none | `{}` when the site switch is off and the caller is no admin; otherwise `{globally_enabled, is_admin}`, plus `{server_url, username, enabled_for_user, two_factor_blocked, api_key}` when the switch is on | none |

- `PATCH /settings` writes the caller's own row only. `webdav_enabled` is
  the one field the legacy method wrote that survives Cleanup (§3.14);
  `writer_settings` and `auto_detect_links` are written through the
  document API today and stay there.
- `PATCH /site-settings` writes `webdav_enabled` only, as
  `set_webdav_enabled` does today. The other §3.13 fields are set in Desk,
  as today. The legacy `disk_settings` write path (root folder and the S3
  fields) is not carried: every field it wrote is dropped in Cleanup and
  storage configuration lives in `site_config` after Build (§3.13).
- `GET /webdav` is `webdav_config` unchanged: `api_key` doubles as the DAV
  username, and the secret is minted once by
  `suite.utils.user.generate_user_keys`, a Suite method outside this
  namespace. `is_admin` appears here and on `/site-settings` because the
  legacy client read it from both `webdav_config` and `is_site_admin`.
- Storage usage has no new route: `GET /roots/<id>/usage` above replaces
  `storage_bar_data`, and with `?expand=breakdown` it replaces
  `storage_breakdown`. The breakdown reads the root's Active nodes that hold
  bytes, so folders, links, and empty nodes are never listed. `by_type`
  groups them by one rule: a content document by its `content_doctype`, a
  file by its mime family in the legacy mime table (`Unknown` when the table
  has no entry). It is ordered by bytes, largest first. `largest` holds the
  10 largest of those nodes. Trash and versions count towards `used_bytes`
  (§7.1) but are not in the breakdown. The breakdown lists titles, so only
  the root's own user or a Suite Admin gets it; a manager of the root who is
  neither reads the totals and gets 403 for `?expand=breakdown`.

Three product methods are served by Suite-owned resources, defined in
`suite/api/routes.py` and the unified frontend spec §4.3, not here:
`GET /api/suite/users`, `GET` and `POST /api/suite/invitations`, and
`GET /api/suite/people?q=`. §11.7 maps the legacy names to them.

### 11.3 The node shape

Base fields, identical in a list row and in a detail fetch [014 §7]:

```json
{ "name": "a1b2c3d4e5", "title": "Q3 deck", "kind": "document",
  "parent_node": "f9e8d7c6b5", "root": "r1a2b3c4d5", "state": "Active",
  "trash_root": null, "trashed_at": null, "size": 0, "mime": "frappe/slides", "url": null,
  "content_doctype": "Presentation", "content_docname": "deck-7",
  "is_template": 0,
  "owner": { "id": "priya@example.com", "full_name": "Priya Nair",
             "user_image": "/files/priya.png" },
  "creation": "2026-09-01T03:44:22Z", "modified": "2026-09-04T05:32:10Z",
  "content_modified": "2026-09-04T05:32:10Z" }
```

**People on the wire.** A user the API publishes - a node's `owner`, a
grant's `person`, the `owner` of a grants list - is one person object,
`{id, full_name, user_image}`, never a bare email. `id` is the `User` id,
the value the columns store. `full_name` falls back to the id when the User
row is gone, and `user_image` is the stored `/files` URL or `null`. The
rows of one page are resolved in one query (`_core/people.py`), so a listing
never costs a lookup per row, and a client renders a name and an avatar
without a second request. `actor`, `author` and `resolved_by` on activity,
version, thread and comment rows are bare ids today; they become person
objects when a page needs them, not before.

**Times on the wire.** Every time the API publishes - `creation`,
`modified`, `content_modified`, `trashed_at`, `expires_on`, `at`,
`opened_at`, `resolved_at` - is RFC 3339 in UTC to the second, with a `Z`:
`2026-09-01T03:44:22Z`. The columns store the site's zone, naive (§3.1);
`suite/drive/_core/times.py` converts in both directions, and WebDAV
publishes the same string for the same row (§12.4). A time a client sends
(`content_modified`, `expires_on`) must carry its offset or `Z`. One without
it is `DriveError` 400: the sender does not know the site's zone, so the
server refuses to guess rather than read the time in a zone the sender never
meant. A browser formats every time in the viewer's zone.

`trash_root` is the stored column (§3.1): the node's own `name` on a trash
root, the trash root's `name` on a node trashed with it, and `null` while
Active. A client uses it to tell the node it may restore from the nodes
inside it, and to name and link that node from a trashed folder (§5.6).

`trashed_at` is the stored column (§3.1): when the trash root was trashed,
on every node trashed with it, and `null` while Active. Trash is ordered by
it, newest first, and shows it as its date column.

Five expansions, each costing its queries only when named in `?expand=`:

In responses, `root` is the effective root node id (§3.1), including the
node's own id when `kind=root`. The root node's stored `root` field remains
NULL. Root metadata fields stay on the root-administration response; do not
copy archive state or quota counters into the node's stored fields.

| Name | Adds |
|---|---|
| `access` | `{"role": 40, "via_link": "$LINK:...", "own_role": 10, "source_node": "...", "source_principal": "..."}` |
| `audience` | `{"kind": "public" \| "organization" \| "link" \| "people", "people": 3}`: how wide the node's sharing is and how many named people can open it, resolved by the same rule as access (§5). It names nobody |
| `breadcrumbs` | `[{"name", "title", "kind"}]` from the root down to the parent. `kind` tells a folder from a content document, which a client never lists as one (§8.10) |
| `contents_size` | Integer. The bytes of the files in a folder at every depth, trashed files left out. Folders only; other rows omit it |
| `preview` | `{"url": "/f/<blob>/<file>?e=&s=", "expires": <epoch>}` |

`access` is available on every node-valued detail, children page, and frozen
view. It is resolved in one batch per page. `breadcrumbs` is available on a
node detail and children page, and on the `search`, `shared`,
`favourites` and `recents` views with one ancestor-title union per page. `audience` and `contents_size` are available on a node detail, a children page and every node-valued view: `audience` costs two queries per page whatever its size (the live grants and the group members), and `contents_size` one query per page, none on a page with no folder. A `recents` row additionally carries `opened_at`; this is a view field,
not a stored node field.

Every node-valued detail, children page, and node view also carries
`favourite: true | false`, the caller's own `Drive Favourite` mark. It is read
in one query per page, is not an expansion, and is `false` for a Guest. A write
answers without it (`PUT` and `DELETE /nodes/<id>/favourite` answer
`{count}`), so a client that needs it again re-reads the node.

### 11.4 Cursor

```json
{ "data": { "rows": [ ... ], "next_cursor": "b2Zmc2V0OjUw" } }
```

- The cursor is opaque. The client echoes it back and never parses it.
- It holds a base64 offset today and can hold a keyset later with no call
  site changed [014 §6].
- `next_cursor` is `null` on the last page.
- `limit` defaults to 60 and is capped at 200.
- A page of 60 may return fewer rows, because permission filtering happens
  after the SQL window. There is no page count and no page jumping
  [014 §6].

### 11.5 Batch

```
POST /api/suite/drive/nodes/batch
{ "nodes": ["a", "b", "c"], "patch": { "parent_node": "folder-9" } }

{ "data": { "ok": ["a", "b"],
            "failed": [ { "node": "c", "type": "DriveForbidden",
                          "message": "..." } ] } }
```

Partial success is a result, not an error, and the response is 200. `patch`
takes the same fields as `PATCH /nodes/<id>`, `expect_parent_node` included:
an Undo of a batch move sends the folder it moved the nodes from, and each
node that has moved again since fails alone as `DriveMoved` while the rest
go back. One gesture is one request
and produces one activity row per node that moved [014 §8].

`POST /nodes/batch/purge` takes `{nodes}` and answers the same shape, in
purge order: shallowest first, then request order. A node removed by a
selected ancestor's purge is in `ok`. A
failure's `type` is the refusal's class name, so a restore that needs a
destination reads `DriveRestoreDestinationRequired`.

### 11.6 Errors

```python
# suite/drive/_core/errors.py
class DriveError(frappe.ValidationError):
    http_status_code = 400


class DriveNotFound(DriveError):
    http_status_code = 404


class DriveForbidden(DriveError):
    http_status_code = 403


class DriveLocked(DriveError):
    http_status_code = 401


class DriveLinkExpired(DriveError):
    http_status_code = 410


class DriveOverQuota(DriveError):
    http_status_code = 413


class DriveFileTooLarge(DriveError):
    http_status_code = 422


class DriveConflict(DriveError):
    http_status_code = 409


class DriveRestoreDestinationRequired(DriveConflict):
    pass  # 409


class DriveMoved(DriveConflict):
    pass  # 409
```

| Condition | Class | Status |
|---|---|---|
| Node missing, or hidden from you | `DriveNotFound` | 404 |
| Role below what the act needs | `DriveForbidden` | 403 |
| Password link, no ticket | `DriveLocked` | 401 |
| Link past `expires_on` | `DriveLinkExpired` | 410 |
| Admission `UPDATE` hit zero rows | `DriveOverQuota` | 413 |
| One file above the site's per-file limit | `DriveFileTooLarge` | 422 |
| Title taken, or node moved under itself | `DriveConflict` | 409 |
| Restore with the original parent chain gone and no `parent_node` | `DriveRestoreDestinationRequired` | 409 |
| Move with `expect_parent_node`, and the node is no longer in that folder | `DriveMoved` | 409 |
| A malformed argument (a bad value, a naive time, an unknown `type`) | `DriveError` | 400 |

The body is the v2 envelope, produced by the framework:

```json
{ "errors": [ { "type": "DriveOverQuota",
                "message": "Needs 4 MB, 1 MB free" } ] }
```

The class name is the code. Over quota is never a permission error, a
locked link is never a 403, and an expired link is never a locked one
[014 §5]. A file too large for the site is never over quota: a full root
refuses every file, so an upload client stops its queue on 413, while a
too-large file fails alone. That is why it is 422 and not 413.

A title collision adds one field to its error entry, `free_title`, the
title §8.6's dedupe rule would give:

```json
{ "errors": [ { "type": "DriveConflict",
                "message": "That name is taken in this folder.",
                "free_title": "report (2).pdf" } ] }
```

### 11.7 The old method names

The release that ships the routes deletes every one of the 69 old
whitelisted method names (`suite.drive.api.*`, `suite.drive.overrides.file.*`)
with the code behind them. Nothing answers them: a caller gets Frappe's
standard 404 for an unknown method. There was a staged plan, with shims
answering the old names for one release and a call counter deciding when
they could go; it was dropped on 2026-10-03 (see §14.10). The only legacy
shape that stays is `Drive Legacy Route`, the table the composition
redirect sends old page URLs and old share links through (unified frontend
spec §14.4).

The tables below record which route replaced each old name, so a reader of
an old client or an old bug report can find the new call.

**`suite.drive.api.files` (26)**

| Old name | New route |
|---|---|
| `upload_file` | `POST /uploads`, `PUT /uploads/<id>/chunk`, `POST /uploads/<id>/finish` |
| `create_folder` | `POST /nodes` with `kind=folder` |
| `create_link` | `POST /nodes` with `kind=link` |
| `rename` | `PATCH /nodes/<id>` `{title}` |
| `move` | `PATCH /nodes/<id>` `{parent_node}`, or `POST /nodes/batch` |
| `remove_or_restore` | `PATCH /nodes/<id>` `{state}`, or `POST /nodes/batch` |
| `delete_entities` | `DELETE /nodes/<id>`; `clear_all` is `POST /roots/<id>/trash/empty` on the caller's Home |
| `update_access` | `PUT`/`DELETE /nodes/<id>/grants/<principal>` |
| `set_favourite` | `PUT`/`DELETE /nodes/<id>/favourite` |
| `track_visit` | `POST /nodes/<id>/visit` |
| `remove_recents` | `DELETE /views/recents` |
| `search` | `GET /views/search` |
| `get_file_content` | `GET /nodes/<id>/content` |
| `stream_file_content` | `GET /nodes/<id>/content` |
| `get_thumbnail` | `GET /nodes/<id>?expand=preview` |
| `download_folder` | `POST /downloads` |
| `download_status` | the download's notification, or the `POST /downloads` result |
| `download_archive` | `GET /downloads/<id>/content` |
| `create_auth_token` | dropped; `/f/` signatures replace it [008] |
| `does_entity_exist` | `GET /nodes/<id>` |
| `get_new_title` | dropped; `DriveConflict` replaces it (§8.6) |
| `get_entity_type` | `GET /nodes/<id>` |
| `get_root_folder` | `GET /roots` |
| `redirect_to_original` | `GET /nodes/<id>` |
| `translate_old_name` | the composition redirect reads `Drive Legacy Route` (unified frontend spec §14.4) |
| `resolve_legacy_route` | the composition redirect reads `Drive Legacy Route` (unified frontend spec §14.4) |

**`suite.drive.api.list` (6)**: `files` to `GET /nodes/<id>/children`;
`shared`, `favourites`, `recents`, `trash` to `GET /views/<name>`;
`get_attachments` to `GET /nodes/<id>/media`.

**`suite.drive.api.permissions` (4)**: `get_user_access` and
`get_general_access` to `GET /nodes/<id>?expand=access`;
`get_entity_with_permissions` to
`GET /nodes/<id>?expand=access,breadcrumbs,preview`; `get_shared_with_list`
to `GET /nodes/<id>/grants`.

**`suite.drive.api.activity` (1)**: `get_entity_activity_log` to
`GET /nodes/<id>/activity`.

**`suite.drive.api.notifications` (3)**: `get_notifications` to
`GET /notifications`; `get_unread_count` to
`GET /notifications/unread-count`; `mark_as_read` to `POST /notifications/read`.

**`suite.drive.api.storage` (2)**: `storage_breakdown` to
`GET /roots/<id>/usage?expand=breakdown` and `storage_bar_data` to
`GET /roots/<id>/usage`, both on the caller's Personal Root. The shim renames
the route's two lists and keeps no type rule of its own; it lists files by
root, not by owner, and the route's cap replaces the old quota floor. Each
total row is `{mime_type, file_size}`, the keys the legacy Storage tab reads:
`mime_type` is the first non-`frappe…` mime of that type in the legacy mime
table, or null for a type the table does not hold.

**`suite.drive.api.scripts` (2)**: `sync_preview` to
`POST /nodes/<id>/preview`; `sync_from_disk` is dropped, because Build
takes over the disk import.

**`suite.drive.api.embed` (1)**: `get_file_content` to
`GET /nodes/<id>/media`.

**`suite.drive.api.product` (19)**. None of these touch a node. Each moves
to a resource route, or is retired with the surface that called it. The
bodies stay untouched until Cleanup deletes `api/product.py` whole.

| Old name | New route |
|---|---|
| `get_settings` | `GET /settings` |
| `set_settings` | `PATCH /settings` `{webdav_enabled}`; `single_click` names no field and is dropped |
| `is_site_admin` | `GET /site-settings` (`is_admin`) |
| `disk_settings` GET | `GET /site-settings` |
| `disk_settings` PUT | dropped; every field it wrote goes in Cleanup (§3.13) |
| `webdav_config` | `GET /webdav` |
| `set_webdav_enabled` | `PATCH /site-settings` `{webdav_enabled}` |
| `get_users` | `GET /api/suite/users` (Suite) |
| `get_user_groups` | `GET /api/suite/people?q=` (Suite; users and groups, paged) |
| `get_pending_invites` | `GET /api/suite/invitations` (Suite, over the framework's `User Invitation`) |
| `invite_users` | `POST /api/suite/invitations` (Suite) |
| `accept_invite` | the framework's emailed accept link (`frappe.core.api.user_invitation.accept_invitation`), sent by the Suite invitation resource |
| `get_my_invites`, `reject_invite` | dropped; `Drive User Invitation` rows stay, unread; the framework flow has no invitee inbox and no reject, an unaccepted invitation expires |
| `get_translations` | `frappe.translate.get_boot_translations`, called by the platform translation module (unified frontend spec §3.14) |
| `signup`, `send_otp`, `verify_otp`, `oauth_providers`, `signup_disabled` | dropped with `/drive/signup`; Frappe's `/login` owns sign-in, OAuth buttons, and the signup switch (unified frontend spec §10.10, §14.6) |

`Drive User Invitation` and `Account Request` have no reader once
`api/product.py` goes: `after_insert` sends the invitation email, and the
methods above are the only callers. Cleanup keeps both tables and their
rows and removes their permission hooks (§3.16, §14.10).

**`suite.drive.api.s3` (1)**: `fetch` to `GET /nodes/<id>/content`. The
name resolves a `File` row by its stored `file_url`, so it cannot answer
after Cleanup deletes those rows whatever the spec says. Build makes the
route sufficient before that: step 3 (§14.2) gives every S3 row a blob and
a node, Slides Build rewrites every element `src` from the stored URL to a
node id (§14.7), `Presentation.thumbnail` is dropped in Cleanup and decks
get previews, and Meet recording rows are Drive-owned `File` rows that
become nodes. Invitation emails are the other carrier of a dotted path;
they expire after one day (`EXPIRY_DAYS = 1`).

**`suite.drive.overrides.file` (4)**: `get_file_for_doc` to
`GET /nodes/<id>?expand=access`; the caller holds the node id from the
`/d/<node-id>` route, and a legacy document URL is redirected by the
composition table from the document's `node` field. The name resolves
through `File.get_for_doc`, so it too dies with the `File` rows. Its only
caller is `frontend/src/apps/drive/legacy/sdk.js`; the
`suite/public/frontend/assets/sdk-*.js` bundle is gitignored build output
of that file, not a checked-in artifact. The whitelisted `File` document
methods `share`, `unshare`, and `rename` are dropped in Cleanup with the
`File` override itself.

One address is permanent whatever else happens: `/dav`, because it sits
inside third-party file managers and is not a dotted path [014 §9]. The
two names earlier drafts called permanent are not: both resolve through
`File` rows Cleanup deletes, so keeping them would keep nothing.

Callers outside `frontend/src` count as Suite clients and must move before
Cleanup: `suite/public/js/FileUploader.vue`, the Desk file picker built into
`ff_integration.bundle.js`, calls `files.get_root_folder`, `list.files`, and
`files.upload_file` and moves to `GET /roots`, `GET /nodes/<id>/children`,
and the upload routes. Suite Python that imports a body Cleanup deletes
(`suite/writer/api/embed.py`, `suite/writer/api/docs.py`,
`suite/writer/api/general.py`, `suite/writer/overrides/__init__.py`,
`suite/writer/doctype/writer_document/writer_document.py`,
`suite/sheets/doctype/sheet/sheet.py`,
`suite/slides/doctype/presentation/presentation.py`,
`suite/drive/utils/api.py`) is retargeted in the same release (§14.10).

**The legacy-call counter** proves the move on production. Build counts
every call to every name in `CLASSIFICATION`, whatever its class, by name and
user agent. It counts every address Frappe runs a name on: the dotted path on
`/api/method/` in any API version or the old `cmd` form, and the three `File`
document methods through `run_doc_method`, `/api/resource/File`, and
`/api/v2/document/File`, for the verbs that run the method there (not PUT or
DELETE on the document). A refused call counts too. A CORS preflight does not.
The rule is that the counter never shows a false zero: a call may be counted
twice, never lost.

- `before_request` (`suite.drive.framework.count_legacy_call`, then
  `suite/drive/http/legacy_calls.py`) only buffers the call: one Redis script,
  no database write on the request. A path that cannot name a legacy call
  leaves before the shim table is imported. A counter fault never fails the
  call.
- Each name keeps at most 50 distinct user agents. Later ones count into one
  row whose user agent is `(other)`, so a client that rotates its user agent
  grows neither Redis nor the table, and every call is still counted.
- The scheduler job `suite.drive.jobs.flush_legacy_calls` runs every tick
  (`all`). It renames the buffer to an in-flight key in one atomic step, adds
  the batch to `Drive Legacy Call` rows, commits, and only then deletes the
  in-flight key. A flush that dies before its commit leaves the batch for the
  next flush. Flushes hold one Redis lock, so two never overlap.
- A row holds `legacy_name`, `user_agent` (cut to 255 characters), `count`,
  `first_seen`, and `last_seen`, one row per name and user agent. The rows
  survive a migrate, a deploy, and a cache flush. The buffer does not: calls
  not yet flushed are lost if Redis evicts the keys or the whole cache is
  flushed, which is why the flush runs every tick.
- Counts are cumulative and never reset. "Zero" means no count rose between
  two reads.
- A System Manager reads the rows in the Desk list of `Drive Legacy Call`,
  latest `last_seen` first. Only System Manager can read them. No role can
  create, edit, or delete a row, and the controller refuses every write that
  is not the flush, Administrator included.
- `bench --site <site> drive-legacy-calls` flushes and reads under the flush
  lock, then prints every row latest first and a final
  `total: <n> calls over <m> names`. `--json` prints the same as JSON. There
  is no reset flag.

Cleanup drops the doctype, the module, the command, and both hook entries
with the names (§14.10).

Hardening: Build adds `/api/suite/drive/` to `ALLOWED_WILDCARD_PATHS` and
Cleanup removes `/api/method/suite.drive.api.`
(`suite/hooks.py:564-592`). After that no Suite client or Suite server code
depends on a `suite.drive.api.*` dotted path. Site-wide enforcement is out
of scope; `DENIED_WILDCARD_PATHS = ["/api/"]` is declared at
`suite/hooks.py:596` and nothing in suite or frappe reads it, so the gate is
external [014 §10].

---

## 12. WebDAV

One mount: the user's Personal Root [009 §1 as amended by 010 §10].
`PROPFIND /dav/` lists that root. There is no `Everyone` mount, no
`Shared with me` collection, no grant-root query, and no collision suffix.
Content in the Shared Root or shared from another Personal Root is not
reachable over DAV. No DAV MOVE crosses roots.

### 12.1 Role per method

| Method | Role | Where |
|---|---|---|
| OPTIONS | none | pre-auth |
| PROPFIND | READ on the target; a child shows when its role is READ or higher | |
| GET, HEAD | READ | node |
| PUT, create | UPLOAD | parent |
| PUT, replace | EDIT | node |
| MKCOL | UPLOAD | parent |
| DELETE | EDIT (trash) | node |
| MOVE | EDIT on the source, UPLOAD on the destination parent, EDIT on an overwritten target | |
| COPY | READ on the source, UPLOAD on the destination parent; unreadable children skipped | |
| LOCK, existing node | EDIT | node |
| LOCK, unmapped URL | UPLOAD | parent |
| UNLOCK | the lock owner, or a Suite Admin | |
| PROPPATCH | EDIT | node |

Unreadable is always 404, never 403. The Suite Admin bypass applies only to
MANAGE checks on what an admin reaches by path; there is no admin mount of
other users' roots [009 §2].

### 12.2 Content documents

Writer, Slides, and Sheets content document nodes stay hidden in this
release, as accepted in [accepted decisions](#accepted-decisions). All three
declare `default_export = None` (§10.7).

- Exclude content document nodes from DAV listings and path lookup.
- Requests addressing a hidden document return 404. An available export
  function does not make that document reachable through DAV.
- Their child media nodes never appear or become reachable through those
  hidden document paths [012 §1].
- Ordinary uploaded files remain eligible for DAV, including uploaded
  `.docx`, `.xlsx`, and `.pptx` files. Visibility depends on node kind,
  not filename extension.

Document export naming, extension rules, and export-file operations over
DAV are deferred. Native content apps and explicit content API exports
remain separate from DAV visibility.

### 12.3 GET, PUT, LOCK, COPY

**GET** authorizes by node, then streams through the framework's public
stream-read with `send_file(conditional=True)` for Range and 304.
`drive_webdav_s3_redirect` survives as the opt-in 302 to a signed native
URL. Suite reads it and passes `allow_native_redirect` to `stream_blob`. Range on non-local drivers is a framework ask (§13) [009 §4].

**PUT** spools the body straight into
`frappe.storage.blob.put_blob(stream, is_private=True, filename=...)`.
There is no upload session; sessions are the browser's chunked path. Quota
is preflighted from `Content-Length`, or the spool ceiling is the free bytes
when the length is absent, and the admission `UPDATE` runs at commit
[009 §5, 010 §5]. Every replace keeps the old head as an `auto` version,
except a head of size 0 (§8.5). Deleted with this: the disk and S3 staging,
the generation keys, the compensation, and the drift repair in
`suite/drive/webdav/put.py:340-800`. `put_blob` is atomic.

**LOCK on an unmapped URL** creates an empty Active node under UPLOAD on the
parent, and the creator grant fires as for any create. The node holds no
blob. If the lock expires with no PUT, the empty node stays [009 §6].

**COPY** is the Drive copy primitive of §8.9. Blobs are shared, grants and
versions are not copied, dead properties are cloned [009 §8].

### 12.4 `content_modified`, ETag, auth, quota

- `content_modified` feeds `getlastmodified` and is set by a client mtime
  header (§8.11) [009 §9]. `getlastmodified`, `creationdate` and the HTTP
  API publish the same UTC instant for the same row (§11.3).
- ETags stay strong: the blob checksum for a file node, and
  `content_modified` plus the latest version seq for a document
  [009 §9]. Today's fallback shape is at
  `suite/drive/webdav/properties.py:19`.
- Auth stays HTTP Basic with a site password or an API key and secret,
  per-user opt-in, Guest refused. A DAV session's principals are the
  signed-in user's: email, groups, `$GENERAL`, `$PUBLIC`. No
  `$LINK:<token>` is ever added [008 §9, 009 §11].
- `quota-used-bytes` = `Drive Root.used_bytes` of the Personal Root.
  `quota-available-bytes` = `max(0, quota - used)`, omitted when the root is
  unlimited (RFC 4331 §4) [010 §9].
- DAV handlers call the same private Drive workflows as HTTP and produce the same activity rows. The
  actor is the session user, and the `client` column holds the User-Agent
  [009 §10].

### 12.5 Modules kept and deleted

Kept, relinked to `Drive Node`: `dispatch`, `auth`, `context`, `pathmap`
(title lookup on the frozen `(parent_node, state, title)` index), `propfind`,
`proppatch`, `deadprops`, `locks`, `lock`, `ifheader`, `conditional`,
`xmlutil`, `options`, `settings`, `log`. `Drive DAV Lock` and
`Drive DAV Property` keep their shape with `entity` retargeted.

Deleted: `perms.py` (the engine's folder-page batch replaces it), the
storage machinery in `put.py`, and every direct `manager.*` call in `get`,
`copy`, `structure`, and `lock`.

A Depth 1 PROPFIND costs the engine's three folder-page queries plus one
dead-property fetch and one lock fetch. The method allow-list, the per-user
opt-in, and the log settings survive. Litmus stays the acceptance test
[009 §12].

---

## 13. Framework asks (storage_v2)

Branch `forge/storage-v2` in `apps/frappe`. Seven asks. Each is a public
function or a keyword on one, never a hook: the map forbids new framework
hooks [design, 003]. Signatures are written against the code on the branch
today.

| # | Ask | Blocker |
|---|---|---|
| 1 | GC reference discovery [003] | **Yes.** Nothing ships before it. |
| 2 | `finish_upload_to_blob()` | **Yes.** The browser upload path needs it. |
| 3 | `signed_url_for_blob()` | **Yes.** Previews, media, and downloads need it. |
| 4 | `after_file_upload` never fires on the v2 path | No. Drive stops using the hook. |
| 5 | Public stream-read with Range on non-local drivers | **Yes on an S3 site**, for WebDAV GET. No on a local-disk site. |
| 6 | `relocate_blobs()` [011 amendment] | No. It runs after Build; Build and Cleanup do not depend on it. |
| 7 | Trusted blob-upload session interfaces | **Yes.** Drive requires its own authorization across create/chunk/finish without exposing public waiver arguments. |

Asks 1 to 6 come from the tickets. Ask 7 was found while writing §8.4 and
is new here.

### 13.1 GC reference discovery [003]

`frappe/storage/gc.py` counts only `tabFile` references today
(`get_orphan_blobs`, `is_still_orphan`). A blob held only by a `Drive Node`
row is deleted after 24 h. That is data loss.

The mechanism is meta-driven, with no hook. GC discovers reference columns
from meta at run time. It calls
`frappe.model.rename_doc.get_link_fields("File Blob")`
(`frappe/model/rename_doc.py:460`), the same discovery that rename and
delete already trust. That query returns standard DocFields, Custom Fields,
and Property Setter overrides, skips virtual doctypes, and flags Single
doctypes. Nothing is registered. An app that adds a Link field with
`options: File Blob` is covered on its next GC run.

**Reference rule.** A blob is live while any Link field with
`options: File Blob` names it. Nothing else keeps a blob alive: not a Data
column, not a Dynamic Link, not a blob name inside JSON. An app that holds a
blob any other way must also write a Link row.

```python
# frappe/storage/gc.py


def blob_reference_columns() -> list[dict]:
    """Every Link column pointing at File Blob, from meta.

    Returns [{"doctype": str, "fieldname": str, "issingle": 0 | 1}]. Public
    function, not a hook. Raises nothing: the caller decides what a
    discovery failure means."""


def orphan_predicate(blob_alias: str = "b") -> str:
    """One NOT EXISTS per discovered column, as one SQL fragment.

    Normal and child doctypes probe their own table. Single doctypes probe
    `tabSingles` filtered by doctype and field. Virtual doctypes are
    skipped: they have no table."""
```

The candidate query becomes:

```sql
select b.name, b.key, b.driver, b.is_private
from `tabFile Blob` b
where b.modified < %(cutoff)s
  and not exists (select 1 from `tabFile` where blob = b.name)
  and not exists (select 1 from `tabDrive Node` where blob = b.name)
  and not exists (select 1 from `tabDrive Node Version` where blob = b.name)
  and not exists (select 1 from `tabDrive Node Preview` where blob = b.name)
  and not exists (select 1 from `tabDrive Node Preview` where source_blob = b.name)
  and not exists (select 1 from `tabSingles`
                  where doctype = 'X' and field = 'y' and value = b.name)
limit %(batch)s
```

Behaviour, four rules from [003]:

1. `get_orphan_blobs` and `is_still_orphan` both build their predicate from
   `orphan_predicate()`, so the batch selection and the re-check under the
   row lock can never disagree.
2. **Unindexed reference column: include and warn.** Every discovered column
   is always in the predicate. A column without an index makes the run slow,
   never wrong. GC logs one warning per unindexed column per run, checked
   through `frappe.db.has_index` or the DocField `search_index` flag; either
   is accepted. Rejected: aborting the sweep, because one forgotten index on
   any app then stops cleanup site-wide.
3. **Discovery failure: delete nothing.** When the meta query fails, or a
   discovered doctype has no table (`TableMissingError`, an app installed
   but not migrated), the run logs an error and returns with
   `blobs_deleted = 0`. Upload-session expiry still runs. A blob kept one
   more day costs disk. A blob deleted under an incomplete reference set
   costs data.
4. The guard wraps discovery and the first candidate query.

Rejected: a `storage_blob_references` hook (a hook is one more thing an app
can forget); a hybrid of both (two mechanisms for one question); a Python set
difference (it reads every referencing table in full per batch); a LEFT JOIN
per column (it row-multiplies when one blob has many rows in one table) [003].

Cost per run on a suite site: five indexed probes per candidate blob (File
plus Drive's four columns), plus one per future column. Bounded by the
500-row batch (`gc.py:16`). No full scan of any referencing table.

Tests [003 §4]: a blob held only by a non-File Link survives GC; a blob held
only by a Single survives; a Custom Field Link counts; a missing table makes
the run delete nothing; the unindexed warning fires. Drive-side:
`blob_reference_columns()` contains all four columns of §3.17.

### 13.2 `finish_upload_to_blob()`

`frappe.storage.upload.finish_upload` always ends by calling
`create_file_from_blob` (`upload.py:166`), so a resumable session cannot end
without a framework `File` row. Drive's uploads end in a `Drive Node`.

```python
# frappe/storage/upload.py


def finish_upload_to_blob(
    upload_id: str,
    *,
    checksum: str | None = None,
    filename: str | None = None,
    is_private: bool | None = None,
) -> "FileBlob":
    """Turn a finished session into a blob. No File row.

    Everything finish_upload does up to and including validate_upload: load
    the session, enforce its server-owned policy (§13.7), refuse an empty session,
    claim the session atomically (claim_session), spool the parts or the
    direct object through put_blob, compare the checksum, validate the
    content. Then delete the session and return the blob."""
```

The public `finish_upload` retains its existing checks and rejects
blob-only sessions. It delegates to the same private finalizer, then calls
`create_file_from_blob`. The internal `finish_upload_to_blob` returns bytes
without a File row under the policy in §13.7. Public behavior stays guarded.

Tests: a chunked session finishes to a blob and creates no `File` row; a
direct session finishes and deletes the temporary object; a checksum mismatch
raises and deletes the session; two concurrent finishes leave one winner (the
`os.rename` claim holds); `finish_upload` still creates the same `File` row.

### 13.3 `signed_url_for_blob()`

`frappe.storage.url.signed_url(file, expires_in)` takes a `File` doc and
reads `file.blob` and `file.file_name` (`url.py:48`). Node-addressed egress
has no `File` row.

```python
# frappe/storage/url.py


def signed_url_for_blob(
    blob: "str | FileBlob",
    filename: str,
    expires_in: int = 3600,
    *,
    as_attachment: bool = False,
) -> str:
    """Expiring URL for a blob, with a caller-chosen filename.

    Prefers the driver's native signed URL, as signed_url does. Falls back to
    /f/<blob>/<filename>?e=<epoch>&s=<sig>, signed with
    make_signature(blob.name, filename, expires)."""
```

The file shows inline unless it is active content (html, svg, xml, js),
on every driver: the S3 presigned URL carries the blob's type and an
`inline` disposition. `as_attachment` makes it download instead; on `/f/`
it adds `&download=1`, outside the signature, because a download is never
less safe than inline.

`signed_url(file, expires_in)` becomes
`signed_url_for_blob(file.blob, file.file_name or file.blob, expires_in)`.
The `/f/` route needs no change: it accepts a valid HMAC before it touches
any table (`serve.py:88`), so node-authorized egress needs no new seam
[design].

Tests: a signed URL verifies through `verify_signature`; a URL past `e` is
refused; a filename that differs from the signed one is refused; an S3 blob
returns the driver's presigned URL; `signed_url(file)` is unchanged.

### 13.4 `after_file_upload` never fires on the v2 path

The hook fires in `frappe/handler.py:241`, inside `upload_file` only.
`finish_upload` never calls it, so an app that adopts an uploaded row through
the hook loses that adoption under the flag.

Ask: run the `after_file_upload` hooks on the new `File` doc inside
`create_file_from_blob` (`frappe/core/doctype/file/file_v2.py:231`), before
the insert, with `handler.py`'s contract (each hook takes `doc=` and returns
the doc).

Not a blocker for Drive: `suite.drive.overrides.file.after_file_upload` is
deleted, because Drive owns its endpoints and adopts no framework row. The
ask stands for every other app on the branch.

Tests: a registered hook fires on `finish_upload`, before the insert, and a
mutation it makes is saved; `upload_file` is unchanged.

### 13.5 Public stream-read with Range on non-local drivers

WebDAV GET authorizes by node, then streams with
`send_file(conditional=True)` for Range and 304 [009 §4]. Today
`frappe/storage/serve.py:134` gets Range for the local driver only, because
`send_file` needs a real path. `S3Driver.read` returns a botocore
`StreamingBody` (`s3_driver.py:76`), which is not seekable, so a Range
request over S3 sends the whole object.

```python
# frappe/storage/driver.py
class StorageDriver(ABC):
    def read_range(self, key: str, start: int, end: int | None, *, is_private: bool = False) -> IO[bytes]:
        """Bytes [start, end] inclusive. Default: read all and slice."""


# frappe/storage/serve.py
def stream_blob(
    blob: "str | FileBlob",
    filename: str,
    *,
    as_attachment: bool = False,
    environ: dict | None = None,
) -> Response:
    """Public: serve a blob's bytes to the current request.

    The response modes of build_response, without the permission check and
    without make_access_log: native redirect, X-Accel-Redirect, send_file for
    a local path, and a 206 built from read_range for a non-local driver with
    a Range header. The caller has already authorized the read."""
```

`S3Driver.read_range` passes `Range="bytes=<start>-<end>"` to `get_object`.
A driver without it keeps working through the default. `serve_file` keeps its
own permission check and calls `stream_blob` for the body.
`drive_webdav_s3_redirect` survives as the opt-in 302 to a signed native URL.
The framework does not read it: Suite passes it as `stream_blob`'s
`allow_native_redirect`.
Rejected: always 302 to a signed `/f/` URL, because it breaks the Windows
WebClient [009 §4].

Tests: `Range: bytes=0-99` returns 206 and 100 bytes on the local driver and
on the memory driver; an open-ended range returns the tail; an unsatisfiable
range returns 416; a matching `If-None-Match` returns 304; `stream_blob`
writes no access log and runs no permission query.

### 13.6 `relocate_blobs()` [011 amendment]

After Build, an S3 suite site holds blobs in two places: Drive's objects
copied into the framework layout (`driver = s3`) and legacy attachments under
`Home` linked in place on local disk (`driver = local`, `<rel_path>` keys,
`backfill.py:148`). One storage location is a framework job, not a suite job.

```python
# frappe/storage/relocate.py


def relocate_blobs(batch_size: int = 100, target_driver: str | None = None) -> dict:
    """Move every blob whose driver is not the configured one. Resumable.

    Per blob: copy the bytes to the target driver under make_key(target, blob, filename),
    take the row lock the GC takes (get_value(..., for_update=True)), rewrite
    `driver` and `key`, commit, then delete the old bytes through
    frappe.db.after_commit. Returns {"moved", "bytes", "skipped", "errors"}.
    Commits per batch, so a stopped run resumes: a blob already on the target
    driver is skipped."""
```

It needs no Drive knowledge and no Drive code, runs after Build at any time,
and on a local-disk site moves the in-place files to `<blob>/<filename>`
keys. The old bytes go after commit, so a crash leaves an unreferenced
object, never a blob row pointing at nothing.

Rejected: a suite job in Build or Cleanup (Drive would then write and delete
bytes, and would copy a key layout that already drifted from the spec once);
leaving two locations [011 amendment].

Tests: a local blob moves to S3 with matching bytes, a rewritten `driver` and
`key`, and no old file; a rerun after an interrupted batch moves the rest; a
blob already on the target is untouched; a driver error on one blob is logged
and the run continues; a blob deduped onto an existing target key keeps one
row; a GC run during a relocation deletes nothing live.

### 13.7 Trusted blob-upload sessions

Accepted in [accepted decisions](#accepted-decisions): Drive authorizes its
uploads through grants and uses a trusted internal storage path. Public
framework clients cannot disable upload permission or MIME checks.

The current `create_upload` and `finish_upload` methods are whitelisted HTTP
methods. `upload_chunk` also repeats the legacy permission check. Adding
waiver keywords to those public endpoints is not the accepted design.

Required storage interface (ordinary Python calls, not HTTP-whitelisted):

```python
def create_blob_upload(filename: str, size: int, *, is_private: bool = True) -> dict:
    """Trusted caller has authorized the destination; open a blob-only session."""


def upload_blob_chunk(upload_id: str, offset: int, data: bytes) -> dict:
    """Append to a blob-only session after caller authorization."""
```

`finish_upload_to_blob` (§13.2) is also an internal Python interface. The
existing public upload methods retain their checks and delegate to shared
private session machinery. The trusted blob path skips only the legacy
framework document/Guest permission gate and filename MIME allowlist.
Drive must already have checked its own UPLOAD/EDIT permissions.

Session policy is server-owned and immutable. A public upload creates a
normal File session. The trusted interface creates a blob-only session.
Public chunk and finish endpoints must reject blob-only sessions, and
client input cannot convert a session or choose its policy. The shared
private finalizer can serve both wrappers without exposing a public bypass.

Drive binds each upload id to its authorized destination server-side and
revalidates access on create, every chunk, and finish. Being the session's
`Guest` owner is not sufficient authorization: all link visitors share that
user. A changed finish destination requires its own permission checks.
A revoked or expired link cannot authorize another chunk or finish.

Both paths preserve declared and cumulative size limits, session ownership
and binding checks, checksum verification, content sniffing/validation,
atomic finish claims, and temporary-object cleanup. No duplicate storage
session implementation or new framework hook is introduced.

Tests: an authorized Guest upload and a website user's ZIP upload complete
through Drive while ordinary framework defaults remain unchanged. Requests
cannot disable public checks or use public endpoints to finish a blob-only
session. Cover chunk authorization, forged destination changes, revoked
links, replayed finishes, partial uploads, direct uploads, and quota refusal.

---

## 14. Migration

Two patches: additive Build, then Cleanup one release later [011 §1].

### 14.1 Build gate

Build throws when any of these is false [011 §2]:

| Check | Reason |
|---|---|
| `frappe.storage.enabled()` | a site must not half-migrate |
| `Drive Disk Settings.enabled` (S3) implies `storage_driver = "s3"` and `storage_driver_config` in `site_config` | the S3 copy step needs a configured driver |

Build then calls `frappe.storage.backfill.run()` itself. It is idempotent
(`frappe/storage/backfill.py:31`) and links every local Drive file to a
blob in place. A local row still without a blob becomes a node with no blob
and is listed in the report. Build runs in `post_model_sync`; the rename of
`Drive Entity Log` to `Drive Recent` is a `pre_model_sync` step
[011 §13].

Precondition outside this spec: Frappe Cloud must allowlist
`storage_driver` and `storage_driver_config` before `suite.frappe.io`
migrates.

**Precondition on S3 sites: bucket CORS.** After Build, the browser
reads from and writes to the bucket directly in two places:

- **Text previews.** `TextPreview` fetches `GET /nodes/<id>/content`,
  which answers 302 to a signed S3 URL. The browser follows the redirect
  and reads the body from the bucket.
- **Direct uploads.** `upload_target` in `frappe/storage/s3_driver.py`
  returns a presigned POST, and the browser posts the file to the bucket.

Both requests go to another origin, so the browser blocks them unless the
bucket's CORS rules allow the site's origin for `GET`, `HEAD` and `POST`.
On the rehearsal, a bucket with no CORS rule broke both. Set the rule
before the migrate, and list every origin the site is served from, a
custom domain included:

```json
{"CORSRules": [
  {"AllowedOrigins": ["https://<site>"],
   "AllowedMethods": ["GET", "HEAD", "POST"],
   "AllowedHeaders": ["*"],
   "MaxAgeSeconds": 3000}
]}
```

`aws s3api put-bucket-cors --bucket <bucket> --cors-configuration
file://cors.json` sets it, with `--endpoint-url` for a store that is not
AWS. `aws s3api get-bucket-cors --bucket <bucket>` shows what is set.

A possible follow-up, not built: the preflight below already reaches the
bucket, so it could also read the rules with one `GetBucketCors` call and
report NO-GO when no rule allows the site's origin for these three
methods. The call is read-only. Some S3-compatible stores do not support
it and some keys may not read it, so that case would have to report the
rules as unknown, not as missing.

**Upgrade floor.** Only a site whose `Patch Log` holds
`suite.drive.patches.drop_team_doctypes #2` is supported
(`build.gate.UPGRADE_FLOOR_PATCH`). Every older Drive patch was deleted from
`patches.txt` and disk, so Build may assume that schema. A site with older
Drive patches in its log but not the floor is refused before any step runs,
both in the `pre_model_sync` rename and in Build; the operator upgrades to
the last release that still carried those patches first. A site with no
Drive patch at all is a fresh install and passes.

Two read-only checks run before the migrate, by hand:
`bench --site X execute suite.drive.patches.build.preflight.check` (GO /
NO-GO on storage config, bucket reach, the floor, the legacy objects and
the server) and `bench --site X execute suite.drive.patches.build.dry_run.run`
(the census of rows Build would write and skip). Neither writes.

The storage check compares the two bucket names exactly. It compares the two
endpoints after it removes a trailing slash and puts the scheme and host in
lower case, so a different host, port or path is still a different bucket.

**Preflight: the server.** MariaDB's global `max_allowed_packet` must be at
least 64 MiB: Build inserts rows larger than the default limit, Writer
bodies among them. Node 22.13 or newer must be on the bench user's `PATH`:
after the migration, the converter that makes legacy documents
collaborative runs on it. Either one missing is NO-GO, with the fix in the
message.

**Preflight: legacy objects.** The preflight groups every blobless S3
`File` row by key layout and heads 25 objects per layout, chosen the same
way on every run. `--kwargs "{'every_object': True}"` heads all of them. An
object is defective in one of three ways:

| Defect | Meaning |
|---|---|
| `missing` | the bucket has no object at the row's key |
| `size_differs` | the object's size is not `File.file_size` (a truncated upload) |
| `no_object_path` | the fetch URL names no key at all |

Build copies past every defect and records the row as missing bytes
(§14.9), so the preflight is where a defect stops the migration. Some
objects were lost long before the migration, and no run brings them back,
so a defect blocks only until an operator has looked at it:

- A defect on a **Removed** row never blocks. §14.4 does not migrate the
  row, so its bytes are not needed. The report lists it as not migrated.
- A defect on an **Active** or **Trashed** row (§14.4 migrates both) is
  NO-GO, unless it is on the site's list of accepted known defects.

The list is site data, kept with the site and never in the repository,
because it names real files. Site config `drive_preflight_accepted_defects`
holds its path, absolute or relative to the site directory; keep it under
`private/`:

```json
{"defects": [
  {"file": "<File name>", "key": "<object key>",
   "defect": "missing", "note": "<why it is accepted, and who checked>"}
]}
```

An entry accepts one defect, on one row, at one key. The same row with a
different defect or key blocks again. Every listed row is headed on every
run, whether or not the sample includes it. An entry that no longer matches
a defect, for example because the object came back, is reported as stale
so the operator can remove it. A list that cannot be read, or has an
unknown field or defect kind, is NO-GO.

The report has separate sections for blocking defects, accepted defects
(with their notes), defects on Removed rows, and stale entries. The verdict
is GO when every check passes and no defect blocks.

### 14.2 Build order

1. Gate.
2. `frappe.storage.backfill.run()`.
3. S3 copy step: for each Drive `File` row whose `file_url` is a
   `suite.drive.api.s3.fetch?path=` URL and which has no blob, stream the
   object once to compute its sha256, server-side `CopyObject` it to
   `private/<site prefix>/<blob>/<filename>` (`frappe.storage.blob.make_key`)
   in the same bucket, record the copy in Build's copy ledger, insert one
   `File Blob` with `driver = "s3"`, and set `File.blob`. Build derives the blob name from the checksum, so a rerun
   finds an object an interrupted run already copied. Objects above 5 GB go
   through the boto3 managed multipart copy. The step is resumable by the
   `File.blob` check [011 §3]. A `Ready` private S3 blob with the same
   checksum is reused instead of copied. `File Blob` has no unique index on
   content, so any other blob with that checksum, such as a `Pending`
   upload, does not stop the step: Build stores its own blob beside it.
4. Root nodes and their matching metadata pairs, atomically per pair.
5. Nodes, walked from each root by depth, with title dedupe and trash
   propagation.
6. Grants, from `Drive Permission` and Sheet `DocShare`.
7. Versions and comments.
8. Slides media, decks, previews, and templates (§14.7).
9. Favourites, recents, activity, legacy routes, DAV locks and properties.
10. Content document node links.
11. Settings, quotas, reservations.
12. `used_bytes` recompute, run as the last step.
13. Report.

Every target row keeps its source id. A rerun skips complete, validated
records; a root is complete only when both its node and metadata exist.
Repair or fail on an incomplete/mismatched pair before migrating descendants.
Commit per batch of 1000 rows without splitting a root pair across commits. Bulk SQL inserts
for nodes, grants, and side tables; the ORM only where bytes are written
[011 §13].

### 14.3 Roots and ids

`Drive Node.name = File.name`, including a root node. Its matching
`Drive Root.name` and `Drive Root.node` both equal that same File name. New nodes keep generating 10-char hashes. Build needs no id map,
so bookmarks, shared URLs, and every side table keep working [011 §4].

| Source | Becomes |
|---|---|
| the `Drive` folder | one `kind=root` node plus its Shared metadata, state Active; both retain the File id |
| `Users/<email>` | a `kind=root` node plus Personal metadata with `user = <email>`; metadata Active when enabled, otherwise Archived; node remains Active |
| children of a root folder | top-level nodes with `parent_node = root_node_id`, `root = root_node_id`, `path = ""` |
| the `Users` row | dropped |
| a user with no folder | no row; a Personal Root is created lazily on first use |

### 14.4 Nodes

Only rows reachable by walking `folder` up to `Drive` or a `Users/<email>`
folder become nodes. Framework attachments under `Home` stay File rows,
except Slides media, which §14.7 turns into nodes and Cleanup then removes
(§14.10). Broken chains are skipped and reported [011 §6].

Reachability is the whole rule: `attached_to_*` is not consulted. A
framework attachment the legacy hooks filed under a Drive root (a user's
avatar, the Suite Settings logo, a Meet recording) is a Drive row and
becomes a file node like any upload. Drive nodes require private blobs:
Build copies public bytes privately without changing the original blob.
Before deleting a reachable framework attachment, Cleanup preserves a
stable `File` copy under `Home` with the original attachment link. Public
originals also keep a `Home` copy so stored public URLs still work and GC
retains their blobs. Local attachment URLs remain unchanged; S3 framework
attachment fields naming the old fetch URL move to the canonical blob URL.
Because Build gives every reachable row a node (or reports
it as a skip the operator must accept) in the same migrate, Cleanup's gate
1 never refuses a site because of attachments; it refused the development
site only because the legacy hooks kept filing new rows for two days after
Build had run.

| `Drive Node` | From |
|---|---|
| `title` | `file_name` |
| `parent_node` | `folder`, including the root node id directly under a root; NULL only on root nodes |
| `root` | the root node reached; NULL on the root node itself |
| `path` | ids of the ancestors below the root |
| `kind` | `root` for the root folders handled in §14.3; else `folder` if `is_folder`; `link` if `file_type = "Link"` (with `url = file_url`); `document` if `content_doctype` is `Writer Document`, `Presentation`, or `Sheet` (with the content ref); else `file` |
| `blob` | `File.blob`, file nodes only; a private copy if the original is public |
| `size` | `File Blob.file_size` for files with a blob; 0 for folders and files whose bytes are missing |
| `mime` | `File Blob.mime_type` for files with a blob; NULL when bytes are missing |
| `content_modified` | `file_modified` |
| `owner`, `creation`, `modified` | copied |

A row with `content_doctype = "File"` (an adopted library attachment,
`suite/drive/overrides/file.py:624`) becomes a plain file node from its own
blob; the content link is dropped.

**Trash** [011 §7]: a row with status Trashed becomes a Trashed node with
`trash_root = itself` and `trashed_at = file_modified`. Every Active
descendant of a Trashed row also becomes Trashed, with `trash_root` and
`trashed_at` copied from the nearest Trashed ancestor. Rows with status
Removed, and everything below them, are not migrated and are counted.

**Titles** [011 §8]: Active siblings sharing a title are deduped by the
`get_new_file_name` rule: the oldest keeps it, later ones get ` (2)`,
` (3)`. Every rename is reported. Trashed siblings are left alone.

### 14.5 Grants

Per `Drive Permission` row. Grants round down, denies round up [002].

| Row | Becomes |
|---|---|
| `deny = 1`, any flags | NONE (total deny) |
| `share` and `write` | MANAGE |
| `write` | EDIT |
| `upload` | UPLOAD (gains read; forced by the strict ladder) |
| `comment` | COMMENT |
| `read` only | READ |
| `share` without `write` | share ignored; the highest content flag wins |
| no flags | dropped |

`user = ""` rows [007, 008, 011 §9]:

| Row | Becomes |
|---|---|
| read only | one `$PUBLIC` READ grant |
| above read | one `$PUBLIC` READ grant plus one `$LINK:<token>` grant at the mapped level, fresh 22-char base62 token, `password_hash = NULL`, `expires_on = NULL` |
| deny | one `$PUBLIC` deny |
| on a root node | dropped, counted under the public/link root guardrails |
| forced-public rows on composite decks (`presentation.py:47`): a read-only row on a composite deck whose own `is_public` is 0 | dropped, not mapped [011 amendment]. On a deck whose `is_public` is 1 the row maps as read only |

Sheet `DocShare` rows become grants on the sheet's node: `read` to READ,
`write` to EDIT, the `everyone` row to `$GENERAL` at the same level. Rows
for missing users are dropped and counted [011 §11].

Presentation and Writer Document `DocShare` rows become grants the same way
in step 10. Every converted or dropped `DocShare` row on a governed doctype
is then deleted, after its columns are journaled under the site's private
directory. `Drive Grant` is the only permission table (§1), and the read
guards refuse every list while a share row survives.

Dropped and counted: rows naming a User or User Group that no longer
exists; rows on an unmigrated entity; rows with no flags; rows invalid
under the root guardrails. Rows naming `Administrator` or `Guest` are
dropped too: the first reads through `is_drive_admin`, the second through
`$PUBLIC`. Surrounding whitespace in a stored address is stripped before
the row is classified. Duplicate `(entity, user)` rows collapse as
`dedupe_drive_permissions.py` does: deny wins, else the most permissive.
Every grant gets `expires_on = NULL`. Grants on Trashed nodes are kept. No
link reaches a Trashed node until it is restored (§6.10).

Anchors: the owner row on `Users/<email>` becomes MANAGE for that user on
the Personal root node; `$GENERAL` read on `Drive` becomes `$GENERAL` READ
on the Shared root node. Migrated sites keep what their row maps to; the fresh-site
`$GENERAL` UPLOAD anchor is not forced on them [002, 011 §9].

Creator grants: legacy gave an entity's `owner` every right without a
permission row; `owner` grants nothing here (§3.1), and a fresh node gets
an EDIT grant for its creator when the parent gives less (§4.2,
`access.add_creator_grant`). After every row above has become a grant,
Build applies that same rule once to migrated nodes: for each non-root
node whose `owner` is a person (not Administrator or Guest) and whose
effective role on the node, as the engine answers it, is below EDIT, Build
writes `(node, owner, EDIT)`, or raises the owner's own lower grant to
EDIT. An owner never ends below EDIT on their own node, so an explicit
deny on the owner is raised to EDIT as well (legacy ignored it for the
owner); this is the one place a stored deny moves up, and §14.9 counts
each one under `creator_denies_overridden` so the operator sees which
decisions were overridden. A dead owner is counted. Without this, a user
who uploaded into a folder they held UPLOAD on could only download their
own files and could not restore the ones they had trashed. §14.9 reports
`creator_grants_minted` (rows written or raised from a lower positive
role) and `creator_denies_overridden`; the two are disjoint.

Kept rights: legacy decided each flag on its own, from the nearest row
that set it, and inside one folder it read a person's own row first, then
their groups' rows, then `$GENERAL`, then the public row. A Sheet
`DocShare` added its role on top of that. So upload from a far folder
survived a nearer comment row, a group's edit row survived the person's
own comment row on the same folder, and an `everyone` edit share survived
the person's own read share. The engine gives a person their highest grant
(§5), so it keeps all three. It cannot join two rows into a role neither
gives: legacy gave MANAGE to a person with `write` from one row and `share`
from another, and the engine sees only EDIT. After the creator grants,
Build compares, for every person and every node that holds a legacy row
or Sheet share, the role legacy gave there with the role the engine
answers. Legacy's role needs read, and takes MANAGE only from `write` with
`share`. Legacy's rows are read one by one, so a grant row beside a deny
row for the same principal still gives its flags. A row that grants only
`share` writes no grant (`no_flags`), but the comparison still reads it,
because legacy took `share` from it for the nodes below. Where the engine
answers less, Build writes:

1. **Raises.** A group or `$GENERAL` grant that came from a legacy row is
   raised to the lowest role legacy gave anyone it decides, on any node,
   but never above the role legacy gave somebody who holds that principal
   alone. Without a deny row for a group or a person on the path, legacy
   gave a member of more groups at least what it gave a member of fewer,
   so a person who joins the group, or signs up, after Build gets no more
   from the grant than legacy would have given them. With such a deny row
   on the path of any node the grant decides, legacy could give a member
   of two groups less than a member of one, so the grant is not raised
   (`raises_skipped`). Today's people get person grants (2) instead, and a
   later member gets only what the unraised grant says.
2. **Person grants.** Each person still below legacy gets
   `(node, person, legacy role)`, or their own grant there is raised.

The counts below are person-item pairs: one person on one node that holds
a legacy row or Sheet share. A position inherited from a folder counts
again on every node below it that holds a row of its own. `exceeded`,
`exceeded_by_public_deny` and `share_lost` leave out the node's owner and
the Suite Admins: legacy gave them everything, so no role Build gives them
is above legacy's, and the creator rule and ADR 0001 already decide what
they lose. The owner of a folder still counts on the nodes below it.
`behind_deny`, `upload_added` and `from_groups` count every person.

Build decides all of these once and saves the list beside its record
(`drive-build-kept-rights.json`, readable by the site's account only)
before it writes any of them, in one commit. A run killed before that
commit, or a rerun, writes the saved list again rather than comparing anew
against grants it already raised. So a kill at any point ends with the
roles an uninterrupted run gives, and a rerun writes nothing. The list
carries the database marker of the Build record it was decided under. A
list whose marker differs is left from another run, and Build refuses it
(`ForeignRecordError`). A list that exists but cannot be read, or holds a
malformed row, stops the run; Build does not decide again.

Cases left as they are, on purpose, each counted under §14.9's
`legacy_rights`:

- A person the engine denies stays denied, because a deny rounds up to a
  total deny (above): `behind_deny`.
- Legacy could grant `write` without `upload`. The ladder has no role for
  that. Owner decision, 2026-11-16: the person keeps EDIT and so gains
  upload, as the per-row mapping already does, and each case is counted:
  `upload_added`.
- Legacy let `share` work without `write`. The ladder gives MANAGE only
  with EDIT, so the share right is lost: `share_lost`.
- This rule does not take away what the per-row mapping gave above legacy.
  The pairs that end above legacy's role are counted, not lowered:
  `exceeded`, and of those `exceeded_by_public_deny`, where a `$PUBLIC`
  deny binds only people with no grant of their own (§6.5) while legacy
  applied it to everyone. Owner decision, 2026-11-16: decide only if a run counts
  any.
- A raise left out because a deny row for a group or a person is on its
  path: `raises_skipped`. A person who joins that group after Build gets
  the unraised grant, which can be less than legacy gave them.
- A person grant outranks a group deny on the same node, so it does not
  follow one the person meets later by joining the group. This
  needs a deny row for a group on the path, and it is not counted.
- Public grant rows are not compared and not counted. Legacy gave a
  signed-in person the flags of a public row, such as comment or upload;
  §14.5 turns a public grant into `$PUBLIC` READ plus a link, and this rule
  does not undo that. No `legacy_rights` count covers these losses;
  `links_minted` (one link per node whose public row gave more than read)
  is the nearest number. Public deny rows are compared, as above.
- Media under a presentation takes its rights from the presentation, as in
  the creator rule, and is not compared.

A person grant written because of a group's row (`from_groups`) stays when
that person leaves the group. The other counts are `kept` (grants written
or raised), `group_raises` and `person_grants`. The
Sheet shares are read back from the `DocShare` journal, because step 6 has
deleted them by then.

### 14.6 Side tables and content-app data

| Source | Target | Rule |
|---|---|---|
| `Drive Favourite` | `Drive Favourite` | copied unchanged, retargeted |
| `Drive Entity Log` | `Drive Recent` | renamed pre-model-sync; `last_interaction` becomes `opened_at` |
| `Drive Entity Activity Log` | `Drive Activity` | `message`, `old_value`, `new_value`, `meta_value` fold into `detail`; verbs map one for one, except `delete` (see below) |
| `Drive Notification` | none | dropped; they carry no activity link, so the inbox starts empty |
| `Drive Legacy Route`, `Drive DAV Lock`, `Drive DAV Property` | same | retargeted by the node identity map |
| `Drive Token` | none | dropped; it is not a link [008] |
| `Writer Version` | `Drive Node Version` | ids kept; `manual` maps to kind `named`, else `auto`; `label` from `title`; `seq` by creation order; bytes are the snapshot HTML through `put_blob`, with each borrowed picture pointed at the document's copy (§14.7); `blob` and `size` describe those bytes |
| `Sheet Snapshot` | `Drive Node Version` | field for field; bytes are the snapshot JSON; an existing `Sheet.head_snapshot` must name that Sheet's migrated version |
| Writer `ycomments` | `Drive Comment Thread` and `Drive Comment` | anchor = the comment id; mentions go into `detail` |
| Sheets cell threads in `sheets_data` | same | anchor = sheet plus cell id |

**Unavailable Sheet history.** A migrated Sheet may name a `head_snapshot`
absent from its source history. Build preserves its live `sheets_data` and
`head_seq`, migrates every existing snapshot, and records the unavailable
head in the report's content evidence. `sheet_snapshots_missing` is the
exact count. `missing_sheet_snapshots` lists the first 10,000 Sheet and
snapshot ids. A rerun recomputes both from the source. Build creates no
replacement version and leaves the source head untouched until Cleanup
drops that legacy column. An existing source snapshot with missing or
changed target bytes, fields, or ownership still refuses migration.

**Indexes for per-document reads.** Steps 7 and 10 read legacy rows once
per content document. `Writer Version` has no index on `doc`, and the
legacy `File` columns `content_doctype` and `content_docname` have none, so
each of those reads would scan the whole table. Before step 7 reads any
history, Build adds an index on `Writer Version (doc, creation, name)` and
one on `File (content_doctype, content_docname)`. It skips a table that is
missing a listed column and an index whose leading columns already match.
It asks MariaDB for `ALGORITHM=INPLACE, LOCK=NONE` and falls back to a
plain `ALTER TABLE` when MariaDB refuses that. The DDL commits, so it runs
between batches. Cleanup drops both indexes with their tables and columns.

**The old `delete` verb** (§3.8, §9.4). `Drive Entity Activity Log` has one
`delete` verb for three acts. Build maps each row by the `File.status` of
the entity it names, read at map time:

| `File.status` of the named row | `Drive Activity.action` |
|---|---|
| Trashed | `trash` |
| Removed, or the File row is gone | `delete` |
| Active | `restore` |
| any other case | `trash` |

A row whose entity is Active is a restore: the last `delete`-verb act on it
put it back. A row that names no migrated node is dropped and counted.
Build writes `detail.migrated = true` on every mapped row, so a reader can
tell a derived verb from a recorded one.

Build migrates every version; the daily thinning job applies the ladder
afterwards, and the report counts what it will thin. Each content doc gets
its `node` link from its File row. When `File.status` and `Sheet.trashed`
disagree, File wins and the case is reported. A content doc with no File
row, Presentation templates excepted, gets a node created in its owner's
Personal Root and is reported [011 §11]. A content doc whose File rows are
all Removed is purged through the app's `on_purge`, satellites included, and
reported; the old Drive deleted such documents in a nightly sweep, and §5.13
allows no governed row without a node.

### 14.7 Slides media, previews, and templates

From the [012] amendment to [011]:

- Slide media `File` rows (`attached_to_doctype = "Presentation"`) become
  child nodes of the deck node, one node per deck per blob. Duplicates
  within a deck collapse to one node. A video poster is a media node like
  any other. A media File that was Trashed in the old tree becomes an
  Active child of an Active deck, so the deck is not purged out from under
  a body that still draws it. The media `File` row stays until Cleanup step
  1 deletes it (§14.10).
- `Slide.elements` JSON is rewritten: `src` holds the node id,
  `attachmentName` is dropped. `Slide.background` and legacy `/files/`
  paths are rewritten the same way. A legacy `poster` may be a dict, not a
  string.
- A deck whose `Slide` rows are rewritten moves `Presentation.modified`, in
  the same transaction as the rows, so a push built on the old stamp is
  refused and can't restore old links. This is the one source stamp Build
  moves. `modified_by`, the deck's node stamps, and every deck it doesn't
  rewrite keep theirs.
- **Pictures another document owns.** A deck or a Writer document can show
  a picture that is filed under a different deck or document; the legacy
  embed routes served it to anyone who could read the picture. The new
  routes serve a picture only through the document that holds it (§9.4),
  so Build copies the picture into the document that shows it: a new media
  node under that document, for the same `File Blob`, with no bytes copied.
  The document's owner owns the copy, and a copy under a Trashed document is
  Trashed with it. The reference is rewritten to the new node, and the
  other document keeps its own node. Build adds no grant: the copy is read
  through the grants of the document that shows it. Build copies only a
  stored file below another document whose blob is Ready, and, for a deck,
  a Drive file that no other deck's media spells: a slide can name a plain
  upload by its old `/private/files/` address, and Cleanup deletes the
  `File` row that served it. Any other
  reference stays in the body as it is and is reported as missing. A
  document that already holds a node for the same blob reuses it, so a
  rerun copies nothing and rewrites nothing. Writer bodies are rewritten in
  `content` (the live Yjs attributes, in all three media id spellings) and
  in `html`. A Writer body pycrdt cannot read is left as it is and reported.
- **Borrowed pictures in Writer versions.** Restoring a version puts its
  HTML back into the live body, so a version must name the same copies.
  Step 7 maps each version's HTML onto the document's copies before it
  stores the bytes. A picture that only an old version shows is copied
  too, and a blob still gets one copy for the body and every version. Only
  the id inside each picture reference changes; every other byte stays as
  the source has it. The version's `blob` and `size` are those of the
  rewritten bytes, so a rerun derives the same bytes and passes the
  checksum check.
- **Borrowed pictures in Writer templates.** Every document made from a
  template copies its body, so step 8 gives the template node its own
  copies and rewrites the template body the same way, before it writes the
  template's `Writer Document`. A legacy template has only HTML, so its
  Yjs `content` is the empty body and only `html` changes. Step 8 validates
  a stored template document against the source body with this rewrite
  applied, so a rerun that finds the copies passes, and a stored document
  that still names the other document's node is refused.
- **Pictures directly inside a list item.** The Writer image node is inline,
  and a list item, a task item, a blockquote, a table cell, and the
  document root accept only blocks, so the editor drops an image that sits
  directly inside one. ProseMirror cannot mix inline and block content in
  one content expression, so the schema cannot accept it. In the same pass
  as the picture copy above, Build wraps each such image in the Yjs
  `content` in its own paragraph, with every attribute kept. An image inside
  a paragraph, a heading, an image group, or a code block is left alone, so
  valid content is not rewritten and a rerun changes nothing. The `html`
  copy, Writer versions, and Writer templates get no wrap: they are HTML,
  and the editor's HTML parser wraps loose inline content itself.
- `Presentation.thumbnail` Files become `Drive Node Preview` rows on the
  deck node. The field and its `attached_to_field` handling go.
- Template decks (`is_template = 1`) gain nodes in Administrator's Personal
  Root under `Templates`, each with `$GENERAL` and `$PUBLIC` READ grants and
  `Drive Node.is_template = 1`. They have no node today
  (`presentation.py:43`), so this is a create, not a move. The old hook read
  every template deck to Guest, hence the `$PUBLIC` grant.
- `Writer Template` rows become `Writer Document` rows with nodes and
  `is_template`, granted the same way but without `$PUBLIC`: the old hook
  refused Guest. The doctype is then dropped.
- Build writes no preview rows for files or media nodes. The backfill that
  Cleanup queues makes them after the migrate (§9.2), and the daily gap
  sweep catches any it missed. Deck previews come from the thumbnail Files
  above.

### 14.8 Settings, quota, reservations

| Source | Target |
|---|---|
| `Drive Disk Settings.quota` (MB) | `default_personal_quota` (bytes, value x 1024^2) |
| none | `shared_quota` starts at 0 (unlimited) |
| `Drive Settings.quota` > 0 (MB) | that user's Personal Root `quota_bytes` (x 1024^2) |
| `Drive Storage Reservation.storage_owner` | `root`, the owner's Personal Root |

A reservation owner with no Personal Root gets one created in Build.
`Drive Root.used_bytes` is not written by the mapping; the daily recompute
fills it as the last Build step [010 §6, 011 §12].

### 14.9 Report

Printed and saved as JSON under the site's private directory [011].

```json
{ "removed_rows_skipped": 0, "broken_chains_skipped": 0,
  "blobless_nodes": 0, "title_renames": 0,
  "grant_rows_dropped": { "dead_principal": 0, "unmigrated_entity": 0,
                          "no_flags": 0, "root_guardrail": 0 },
  "links_minted": 0, "creator_grants_minted": 0, "creator_denies_overridden": 0,
  "legacy_rights": { "kept": 0, "group_raises": 0, "person_grants": 0,
                     "from_groups": 0, "raises_skipped": 0,
                     "behind_deny": 0,
                     "exceeded": 0, "exceeded_by_public_deny": 0,
                     "upload_added": 0, "share_lost": 0 },
  "docshare_rows_dropped": 0,
  "trash_disagreements": 0, "orphan_content_docs_adopted": 0,
  "activity_rows_dropped": 0, "activity_verbs_derived": 0,
  "versions_to_thin": 0,
  "s3_objects_copied": 0, "s3_bytes_copied": 0,
  "personal_roots_created_for_reservations": 0,
  "media_nodes_created": 0, "media_duplicates_collapsed": 0,
  "slide_elements_rewritten": 0, "deck_previews_created": 0,
  "deck_previews_skipped": 0,
  "template_nodes_created": 0, "writer_templates_converted": 0,
  "composite_rows_dropped": 0 }
```

`links_minted` is the count owners must be told about: their old
anyone-with-link URLs changed [011 §9].

**Skipped rows.** Counts are not enough to act on. After the report Build
writes `private/drive-build-skipped.json`: every row it read and did not
convert, with its id and reason, plus every file whose bytes were missing
(`missing_bytes`: a node with no blob, never a lost node or a crash). A
*refusing* skip is a reachable, not Removed row that ended with no node
(`over_capacity_skipped`, `invalid_parent_skipped`, `unsaveable_skipped`,
`roots_skipped`, `unmigrated_reachable`). While any is present Build raises
after writing the file, so the migrate stops with the converted rows
committed and the operator either fixes the rows and migrates again or sets
site config `drive_build_accept_skips` to accept the loss. Cleanup reads the
same key: its reachable-node check (§14.10) prints the rows and lets them
through, and its first step deletes their `File` rows with the rest of
Drive's legacy rows. After the migrate, the backup named in
`drive_cleanup_backup` is the only copy of them. Removed rows, broken
chains, missing bytes and dropped grants and shares are reported but do not
refuse.

**Restored database.** The record lives in `private/`, not the database. A
database restored without its `private/` directory (Frappe Cloud restores
only the database after a failed migrate) would meet a record that claims
steps the database never saw, and a rerun would skip them. So Build and
Cleanup each stamp their record with a random marker, and keep the same
marker in the database (`tabDefaultValue`, keyed by the record's file name)
before the record claims any work. A record that claims work under a marker
the database does not hold, or under no marker, is refused before any step
reads it, and the refusal names the file. The fix is to move every
`drive-build-*` and `drive-cleanup-*` file and folder in `private/` aside
and migrate again, or to restore the database and `private/` from the same
backup. A record that matches is resumed, and the migration log says so.
Build also still refuses a record that says the tree is done over a
`Drive Root` table that is empty.

**Copied objects.** Every legacy S3 object the copy step placed is appended
to `private/drive-build-copied-objects.jsonl` by key, before the `File.blob`
link is written. Build and Cleanup delete no bucket object; §14.11's manual
command reads this ledger.

### 14.10 Cleanup

Runs in the same `bench migrate` as Build: `suite/patches.txt` names
`suite.drive.patches.cleanup` directly after `suite.drive.patches.build`,
both under `[post_model_sync]`. Frappe's model sync never drops a column
and removes orphan doctypes only after the patches have run, so every table
and column Build read is still there when Cleanup starts. The code that
ships with this release is new-model only: no legacy doctype has a
controller, no old method name answers (§11.7), and both runtime switches
(`suite_flip_shell`, `suite_flip_files`) are gone. Deploying the release is
the point of no return (decision of 2026-10-03; the earlier plan of one
release between Build and Cleanup, and the "Ticket 36" deferral, are void).

Cleanup refuses to run, before it changes anything, unless all of these
hold:

1. The operator has recorded the backup taken before this migrate, in site
   config: `bench --site <site> set-config drive_cleanup_backup "<backup>"`.
   `<backup>` is free text naming the backup (a path, an S3 URL, an id). The
   value is written into Cleanup's state record.
2. Every reachable Drive `File` row has a node, checked live against the
   site, not against Build's state. With `drive_build_accept_skips` set,
   the rows without a node are printed and do not refuse (§14.9).
3. `frappe.storage.gc.blob_reference_columns()` exists and names all four of
   Drive's blob columns, so deleting File rows does not orphan every blob
   under the framework GC [003].

Each refusal names the gate and what to do about it. Cleanup needs no
bucket access at all: it deletes no bucket object (see the last step).

Then, in order:

- Delete the Drive-owned `File` rows, the `Drive` and `Users` root rows, and
  every Removed row. First preserve public originals and valid framework
  attachments as stable `Home` copies (§14.4). Also delete the Slides media `File` rows Build turned
  into nodes (§14.7): a row goes when a `file` node directly under its
  deck's node holds the row's own blob and no slide body on the site still
  names the row's URL (Build leaves a URL it could not adopt in place). Only
  the row goes; the bytes stay with the node's blob. Thumbnail-only rows
  and rows whose blob Build swapped for a same-content one stay. The state
  file counts the rows deleted and the rows kept because a body names them.
- Delete the seven `File` custom fields (`section_break_nfot8`, `mime_type`,
  `status`, `file_modified`, `column_break_tapww`, `content_doctype`,
  `content_docname`), drop the five `tabFile` columns they created (Frappe
  leaves a deleted Custom Field's column behind), and delete the three
  `File` property setters. Their fixture files are gone with this release,
  so a later `bench migrate` cannot recreate them.
- Drop every legacy Drive doctype's table (`Drive Permission`, `Drive Entity
  Activity Log`, `Drive Token`, `Drive User Invitation`, `Account Request`,
  `Drive Legacy Call`, `Drive Entity Log`; `Drive Team` and `Drive Team
  Member` were dropped by the upgrade-floor patch Build requires) and the old
  `Drive Notification` columns, after which `Drive Notification.activity`
  becomes required.
- Check that no `DocShare` row remains on a governed doctype (Build deleted
  them); drop `Writer Version`, `Writer Doc Version`, `Writer Template`, and
  `Sheet Snapshot`; keep `ycomments` (Writer's conversion places old comments
  from it, then clears it); strip cell comments from `sheets_data`.
- Drop the title and trashed columns on content doctypes; `user_folder` and
  `quota` on `Drive Settings`; `quota`, `root_folder`, `thumbnail_prefix`,
  `flat` and the S3 fields on `Drive Disk Settings`; `storage_owner` on
  `Drive Storage Reservation`. The doctype JSON files no longer declare any
  of them.
- Delete the local `.thumbnail` sidecars. On an S3 site this step deletes
  nothing and records 0.
- Nothing in the bucket. Cleanup deletes no bucket object, so after the
  migrate every legacy object Build copied is still in place next to its
  canonical copy, and the backup restore of §14.11 is still a complete
  rollback. Deleting the legacy objects is a separate, manual command run
  later (decision of 2026-10-03):

  ```
  bench --site <site> execute suite.drive.patches.cleanup.delete_legacy_objects.run
  bench --site <site> execute suite.drive.patches.cleanup.delete_legacy_objects.run \
      --kwargs "{'confirm': True}"
  ```

  The first form is a dry run. It reports, per legacy key layout (leading
  slash, bare key at the bucket root, under `root_folder`, per-user folder
  at the root), how many keys it would delete and their bytes, how many it
  must keep and why, and how many `File` rows Build recorded under
  `missing_bytes`, whose objects it never touches. The second form deletes,
  in batches of 1000. The command works only from Build's copy ledger
  (§14.9), never from a bucket listing, and HEADs every canonical copy in a
  batch before deleting the batch, requiring its size to equal the ledger's;
  a missing or mismatched copy stops the run before that batch and names
  the key. Every deleted key is appended to
  `private/drive-legacy-objects-deleted.jsonl`, so a rerun skips it, and a
  legacy key the HEAD finds gone counts as done. Keys are HEADed and
  deleted exactly as the ledger spells them. A ledger key is kept when it
  starts with `private/` or `public/`, equals its own destination, or is
  named by a `File Blob` row.

  The command refuses, with or without `confirm`, naming every failed
  condition at once, unless Cleanup has completed every phase, Build's
  storage step has completed, the copy ledger exists and is not empty,
  `storage_v2` is on with `storage_driver = "s3"` and the configured bucket
  is the ledger's bucket, and at least one `File Blob` row has
  `driver = "s3"`. The last check is what catches a database restored from
  the pre-migration backup: no row then references a canonical copy, and
  the command answers "no blob references, refusing".

Local legacy files are never deleted: backfilled blobs point at them in
place through `../<rel_path>` keys.

When every phase has run, Cleanup queues the preview backfill (§9.2) on the
long queue. It runs after the migrate commits, so `bench migrate` does not
wait for it, and it makes a thumbnail for every migrated file that can have
one.

### 14.11 One storage location, and rollback

After Build, an S3 site holds blobs in two places: Drive files copied into
the bucket (`driver = "s3"`) and legacy attachments under `Home` linked in
place on local disk (`driver = "local"`). The framework's
`relocate_blobs()` (§13) folds them into one. It runs after Build, at any
time. Build and Cleanup do not depend on it [011 amendment].

Rollback is the backup restore named by `drive_cleanup_backup`, and nothing
smaller. There is no partial undo at any stage: Build and Cleanup run in one
migrate, and the release carries no code that could serve the old model.
The `DocShare` preimage journal (§14.5) is kept as a record of what Build
deleted; it is not a rollback path.

That restore (database plus the site's files) is a complete rollback for as
long as the legacy objects are in the bucket, and the migrate leaves them
there: Build copies, Cleanup deletes no bucket object (§14.10). The
restored rows point at the legacy keys, and the legacy keys still answer.
The rollback window closes only when an operator runs
`suite.drive.patches.cleanup.delete_legacy_objects.run` with
`--kwargs "{'confirm': True}"`. After that the legacy objects are gone and
only the canonical copies remain, so the backup restore no longer brings
back a working site. Run it once the migrated site has been checked, not as
part of the migrate.

---

## Fixed numbers

Every number the spec fixes, once. "picked" means the tickets left it to
the spec.

| Number | Value | Where | Source |
|---|---|---|---|
| Signed `/f/` URL TTL, previews and media | 15 minutes | §6.8, §9.2, §10.6, §11.2 | picked |
| Media link refresh point | two thirds of the TTL, so 10 minutes | §6.8, §10.6, §11.2 | picked |
| Unlock ticket lifetime | 30 days | §4.8, §5.11, §6.3, §11.2 | [008] |
| Unlock failures per token | 5 in 15 minutes, then a 15-minute lockout, in the site cache | §6.3, §11.2 | picked |
| Collab server re-check interval | 5 minutes | §6.7 | [008] |
| Unused-media grace period | 7 days | §10.6 | picked |
| Trash retention before the purge sweep | 30 days | §5.6, §8.8 | [011], as today |
| Version retention ladder | all auto versions for 24 h, one per hour to 7 d, one per day to 30 d, one per week to 90 d, none beyond; `site_config.drive_version_ladder` overrides | §9.1 | [006] |
| Preview | 512 px longest side, WebP | §3.13, §9.2 | [006] |
| Tree depth cap | 40 | §3.1, §8.7 | design |
| Node id | 10-char hash | §3.1, §14.3 | [011] |
| Link token | 22 chars base62, about 128 bits | §3.3, §4.4, §11.2, §14.5 | [008] |
| Folder and view page size | 60 rows by default, 200 at most | §5.3, §8.1, §11.4 | picked |
| Link items supplied per request | 20; reject excess | §4.7 | accepted; initial limit |
| `Drive Node.path` column length | `varchar(500)`; validate actual ids, depth, and full-index creation on the target database | §3.1 | accepted; verification pending |
| Build commit batch | 1000 rows | §14.2 | [011] |
| S3 multipart copy threshold | 5 GB | §14.2 | [011] |
| Old whitelisted methods deleted | 69, in 11 files, 26 guest-callable | §11.7 | [014] |
| Preview backfill | pages of 500, until none are left; one long-queue job, 6 h timeout, queued once after Cleanup | §9.2, §14.10 | picked |
| Daily jobs | five: usage recompute, preview gap sweep, version thinning, trash purge, unused-media sweep | §7.7, §8.8, §9.1, §9.2, §10.6 | [006, 010, 011, 012]; expiry retention accepted |
| Framework GC orphan age | 24 h | §2.4, §8.4, §8.8, §13.1 | framework, `gc.py:17` |
| Framework GC batch | 500 rows | §13.1 | framework, `gc.py:16` |
| `relocate_blobs` batch | 100 blobs | §13.6 | picked |
| Folder page SQL budget | under 2 ms: 0.57 ms window plus 0.4 ms for both grant queries | §2.3 | [004], design |
| Point check budget | 0.112 ms | §2.3, §10.5 | design |
| Autosave check interval | every 2 s to 5 s per open editor | §2.3 | design |
