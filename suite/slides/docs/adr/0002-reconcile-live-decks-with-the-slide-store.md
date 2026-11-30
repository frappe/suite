# Reconcile live decks with the slide store

Converted presentations use one Yjs document per deck. Slides and elements are flat maps keyed by ID. An element's parent ID identifies its slide. A reorder writes a single order key, and readers break equal-key ties by ID so collaborators converge. A frame stores position, dimensions, and alignment together so concurrent changes cannot combine fields from different frames. Rich text uses a Yjs XML fragment.

The editor mirrors this document into the existing slide store. Local edits publish only changed fields. Remote updates reconcile existing objects in place so active editors and selections retain their identity and remote changes do not echo back. An open rich-text editor writes directly to its XML fragment. Centered text can be flattened for display without publishing a change on open.

Undo and redo track this tab's writes across slides, elements, and text as one history. A step that would discard another editor's work is refused. If the room can no longer accept edits, the editor keeps unsent work on the device, deferring to the room's recovery copy when one exists to avoid duplicate copies.
