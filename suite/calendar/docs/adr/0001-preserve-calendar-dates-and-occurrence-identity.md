# Preserve calendar dates and occurrence identity

An all-day event carries calendar dates and an exclusive end. Display and editing preserve those dates across time zones. A timed event is displayed in the viewer's zone, and form wall-clock inputs are interpreted in that zone before writing UTC times to the API.

JMAP event IDs are scoped to their account. The Calendar grid uses account and row ID for rendering. Operations that target a recurring event use the master ID and occurrence identifier. An expanded row can have a synthetic ID, so comparing the row ID with a search result or link can miss the same event. When an edit to one occurrence applies to the whole series, shift the series anchor by the occurrence's edit rather than replacing the anchor with that occurrence's date.

An occurrence override is a patch over its series. When Stalwart omits inherited properties from an expanded override, Calendar fills them from the master and gives explicit override values precedence. This keeps a start-only move from dropping the duration, organizer, or participants. Track removal of the compatibility behavior in [issue #1392](https://github.com/frappe/suite/issues/1392).
