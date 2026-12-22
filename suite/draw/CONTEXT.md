# Draw

Draw owns a drawing's scene. Drive owns its identity, title, location, grants,
lifecycle, and versions after adoption.

## Language

- **Drawing**: The content document that stores one scene.
- **Scene**: The JSON body with `rectangles` and `lines`. Rectangle entries also
  include ellipses, diamonds, text, embedded images, and freehand strokes.
- **Node**: The Drive Node linked through `Drawing.node`. Use Drive's vocabulary
  from `suite/drive/CONTEXT.md` for grants, roles, versions, and lifecycle.

## Adoption status

This branch registers `SPEC` and applies Drive's point and list permission hooks
to Drawing. `suite.drive.patches.adopt_drawings` runs between Drive Build and
Cleanup. It binds existing drawings before registry validation. The current
development site has not run these changes.

The migration preserves drawing names, bodies, owners, timestamps, and legacy
titles. The new node has the same name as the Drawing. It lives in the owner's
personal root. Duplicate sibling titles use Drive's numbered suffixes. Invalid
owners, conflicting identities, and ambiguous shares stop adoption. They do not
cause drawings to be skipped or deleted.

Existing System Managers receive Manage grants on the legacy drawings they could
previously administer. These grants capture access at migration time. Later role
changes do not remove or add those grants. New drawings follow Drive's normal
grant rules. No user is promoted to Suite Admin.

Sharing is Drive's: a drawing can be shared with people, with a link, or with
anyone (Drive's public links, when Suite Settings allows them). A guest who
opens a drawing through a link can read it and cannot edit it yet, even through
an edit link: the content layer refuses a guest's session and updates with
`signed_out`. The editor shows guests a notice with a sign-in link. A link
preview (`suite/www/suite.py`, `case "Drawing"`) shows the title and the Draw
icon. Drawing's baseline permissions remain for authenticated users, narrowed
by Drive's grants.

Existing DocShares become Drive grants. Their full rows are journaled under the
site's private directory before removal. Adoption does not commit. A failure
rolls the patch back, and completed links are verified rather than recreated on
a rerun. The legacy title column remains, frozen by `legacy_fields`. New titles
belong to Drive alone. Frappe's body change tracking is disabled in favor of
Drive versions.

Adoption belongs to the Drive migration package. Draw does not import private
Drive modules, and the runtime Drive facade does not gain a migration operation.

Before migrating a site with existing drawings, take a database and file backup.
Record its path in the `draw_adoption_backup` site config value. Suite's separate
Drive Cleanup backup requirement still applies. Keep the site in maintenance
mode during the upgrade. A fresh site with no drawings or shares needs no Draw
adoption backup marker.

## Content and lifecycle

The adapter's row callbacks are wrapped by the content layer (`with_content`).
For a drawing with a log, the layer creates, copies, versions and purges the
log; for an older one not converted yet, the row callbacks still create empty
scenes, copy bodies, and supply version snapshots with schema `drawing/1`.
Row restores validate the scene fields that the editor reads, and a live
drawing's row refuses a restore. Version capture preserves an older saved scene
even if it fails these checks. Old scenes are limited to 64 MiB, 10,000 objects,
and 100,000 freehand points in total; a live drawing has the layer's limits.

Pictures are Drive files below the drawing, named by node id. Draw declares
Drive's media callbacks for both the log and an old scene, so a copy carries
its pictures and Drive's sweep keeps the ones in use.

Node assignment and body deletion require the adapter's internal lifecycle
context. The mixin prevents reassignment of an existing node. Drive callbacks
join the caller's transaction and do not commit.

## Document surface

Draw registers a document surface with Suite's shared Home, Files, and document
host. It has no separate homepage. Drive owns creation, titles, sharing, and
navigation. The editor keeps its toolbar and property bar, and a reader sees
no toolbar, no property bar and no editing or history actions. The `/draw/` entry
redirects to Home. Existing `/draw/editor?drawing=<name>` links open the adopted
node through the document host.

The drawing's menu has Drive's Versions panel. Picking a version shows it read
only over the live drawing, which stays as it is. Someone who can edit can
restore it inside the open editor, as Writer and Slides do, because the server
refuses a row restore for a drawing with a log. The tab reads the version (a
live state, or an old `drawing/1` scene that it upgrades with the converter),
and the content layer keeps the current state as a version first. Then one
change makes the drawing match the version and keeps the ids of shapes that
are still there, so everyone in the drawing sees it live.

## Live editing

A drawing is a collaborative document in the content layer (`suite/content`),
like Writer, Sheets and Slides. Its Yjs doc has two open roots, `rectangles`
and `lines`. Each holds one map per shape under the shape's id, and the map
holds the shape's fields as plain values. `frontend/src/apps/draw/collab/scene.ts`
names the fields, and `suite/draw/content/schema.json` must list the same ones:
the server refuses a push that names any other. The checker bundle also refuses
a doc whose scene the canvas could not draw.

Collaboration is always on. Install and migrate turn it on, so a new drawing
starts with a log. The row's `content` keeps an older drawing's scene until the
drawing converts, and is never written after that. The row's `body` holds the
latest checked state, which the content layer writes. Saving the row with a
changed `content` while the drawing has a log is refused.

An older drawing converts in the background, or when someone opens it. The
converter (`collab/conversion.ts`) gives a shape whose id can't be a map key a
new id, and refuses a scene the canvas can't draw or one past the layer's size
limit. Until it converts, the editor shows the old scene read only, and it says
so. A refused drawing stays read only.

Pictures are Drive files below the drawing. An image shape's `src` names the
file's node, and the editor shows it through the session's signed media URL.
After Drive adoption binds each drawing to its node, and before any drawing
converts, migrate moves each embedded data URL into such a file
(`patches/store_pictures_in_drive.py`). A drawing that patch could not move,
or one in the trash, keeps its data URLs, and converts only if they fit.

Conversion keeps the old stacking: shapes with no layer or the same layer were
drawn lines first, then in list order, and the converter numbers every shape's
layer in that order before writing the doc.

The canvas keeps its own copy of the scene. When a change ends (a drag, a
property, a paste), the copy is compared with what the canvas last showed, and
only the changed fields are written. A shape someone else deleted is not brought
back by an edit to it. Changes from others are shown between gestures: during a
drag or while text is being typed they wait, then show. Undo and redo take back
this tab's own changes only, through a Yjs undo manager.

Presence carries the pointer and the selected shape ids. Other people's
pointers and selections are drawn on the canvas in their colours, and the
header lists who is here. Only people who can edit share presence.

Unsent changes stay on the device through the content layer, so leaving asks
first only when they are not kept there. When edit access goes, the room stops
writing and keeps what was not sent.

## Manual verification after activation

Use two ordinary users and an isolated Suite site with a recorded backup.

1. Adopt an existing drawing. Verify its name, title, owner, and scene survive.
2. Create a drawing through Files. Reload it and compare its scene.
3. Copy the drawing. Verify the copy has its own identity and the same artwork.
4. Save a version, edit, and restore it. Verify only the scene changes.
5. Grant the second user Read. Verify reads succeed and body writes fail.
6. Grant Edit, then revoke it. Verify subsequent writes fail without data loss.
7. Attempt node reassignment and generic document deletion. Verify both fail.
8. Trash and restore through Files. Verify the scene survives. Purge only a
   disposable drawing and verify its body has no Deleted Document copy.
9. Open one drawing as both users. Draw, move and delete in both tabs. Verify
   each tab shows the other's shapes, pointer and selection, and that undo takes
   back only that tab's own change.
10. Open an old drawing with an embedded picture before migrating. After
    migrating, verify the picture shows and is a file below the drawing.

These journeys have not run. The current development Bench still serves the
original Draw checkout. Rehearse on an isolated site before upgrading that site.
