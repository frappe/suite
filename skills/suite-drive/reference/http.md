# Drive over HTTP

Use HTTP for an upload, and when frappectl and MCP are both out of reach. Every other call is shorter through frappectl, as [SKILL.md](../SKILL.md) shows.

## Sign in

Sign in with an API key of the user you work for. Read the key and the secret from the environment:

```sh
SITE=https://<the user's Suite site>
AUTH="Authorization: token $FRAPPE_API_KEY:$FRAPPE_API_SECRET"
AGENT='X-Frappe-Agent: <your own name>'
```

- Send both headers on every call. The agent header marks what you change as made by you for the user. Without it, the change reads as the user's own.
- To check the key, `GET $SITE/api/method/frappe.auth.get_logged_user` answers the user's id as `message`.
- Never ask for the key or the secret in the chat. Never use one that was pasted there, because a chat keeps what is typed in it.
- When a secret was pasted, tell the user to make a new one with **Regenerate secret**.
- When the variables are empty, ask the user to set them in their own terminal and start you from it.

The user makes the key in Suite:

1. Open Settings, then Drive, then External access.
2. Turn on **Connect file apps**. When that switch is missing, a Suite admin turns on **Let everyone connect file apps** first.
3. Select **Generate API key**.

## Paths

Every path starts with `$SITE/api/suite`. Send a body as JSON, with `-H 'Content-Type: application/json'`.

```sh
curl -X PUT $SITE/api/suite/drive/nodes/<node>/grants/<user id> -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{"role": 40}'
```

| Task | Verb | Path | Body or query |
| --- | --- | --- | --- |
| Find home | GET | `/drive/roots` | None |
| List a folder | GET | `/drive/nodes/<folder>/children` | `?cursor=` |
| Search by title | GET | `/drive/views/search` | `?term=` |
| Shared with the user | GET | `/drive/views/shared` | None |
| Get one item | GET | `/drive/nodes/<node>` | None |
| Make a folder | POST | `/drive/nodes` | `{"kind": "folder", "parent_node", "title"}` |
| Move | PATCH | `/drive/nodes/<node>` | `{"parent_node"}` |
| Rename | PATCH | `/drive/nodes/<node>` | `{"title"}` |
| Trash, or take out | PATCH | `/drive/nodes/<node>` | `{"state": "Trashed"}` or `{"state": "Active"}` |
| Find a person | GET | `/people` | `?q=` |
| Share | PUT | `/drive/nodes/<node>/grants/<user id>` | `{"role": 40}` |
| Stop a share | DELETE | `/drive/nodes/<node>/grants/<user id>` | None |
| Who has access | GET | `/drive/nodes/<node>/grants` | None |
| What changed, and by whom | GET | `/drive/nodes/<node>/activity` | None |
| List versions | GET | `/drive/nodes/<node>/versions` | None |

## Answers

- Every answer wraps its result in `data`.
- A refusal answers `errors[0]`, with its class as `type` and a `message`.
- A taken title answers `DriveConflict`, and `free_title` names a title that is free.
- An id that is not found answers status 404.
- Taking an item out of the trash answers `DriveRestoreDestinationRequired` when its old folder is gone. Send `{"state": "Active", "parent_node": "<folder>"}` to restore into that folder.
