# Contacts

The Contacts app lives at `/contacts`. Its code keeps the old name `people`:
the folder, the area id and the route names. Old `/people` links redirect to
the same path under `/contacts`, with the query and hash kept.

Contacts and address books belong to Mail accounts. Contacts excludes accounts
that only share calendars. Mail, Calendar, and Contacts share the last selected
account. An explicit account in the Contacts URL takes precedence. Switching
accounts returns to the corresponding list because the open contact or address
book belongs to the previous account.
