# Contacts

Contacts lives inside Mail. It has no rail item and no avatar-menu entry.
People reach it from the Contacts row at the end of Mail's sidebar, and leave
through Back to Mail at the top of the Contacts sidebar. While Contacts is
open, the rail keeps Mail highlighted. `Cmd+K` still finds contacts and offers
Contacts as an app to go to.

The Contacts app lives at `/contacts`. Its code keeps the old name `people`:
the folder, the area id and the route names. Old `/people` links redirect to
the same path under `/contacts`, with the query and hash kept.

Contacts and address books belong to Mail accounts. Contacts excludes accounts
that only share calendars. Mail, Calendar, and Contacts share the last selected
account. An explicit account in the Contacts URL takes precedence. Switching
accounts returns to the corresponding list because the open contact or address
book belongs to the previous account. From one Mail account, the Contacts row
opens that account's contacts. From All accounts it opens `/contacts`, which
picks the last selected account. Back to Mail opens `/mail` (the default
mailbox or All Inboxes).
