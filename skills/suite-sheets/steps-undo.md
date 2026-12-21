# Steps: undo

A step of the [steps call](agent-guide.md#apply-steps) that takes back a change you made, so a user can say "undo that".

## undo

```json
{ "op": "undo", "rev": 57 }
```

`rev` is the `rev` that one of your writes answered: a steps call, a cell write, a row add, a sheet add or a row height set. The undo puts back what that change replaced, where those cells, rows and sheets are now, and answers the `rev` it made, as a write does.

- An undo goes alone in its call, without `base_rev`. Other steps in the same call are refused with `UNDO`.
- Only your own writes can be undone, those made through these calls as the same user. An edit made in a tab, or another user's change, is refused with `UNDO_REV`. A person undoes their own edits in the tab, and the tab's undo never takes back yours.
- An undo of an undo does the change again. Send the `rev` that the undo answered.
- A change that other changes came after can still be undone. Rows a person inserted or deleted elsewhere since are followed, as a tab's undo follows them.

## Refused

It is refused, and nothing is written, when the change can't be taken back whole. `UNDO_REV` and `UNDO` come as `SheetsRefused` (422). The others come as `WriteRefused` (409): here `CHANGED` and `GONE` mean after the change you undo, not after a `base_rev`.

| Code | Why |
| --- | --- |
| `CHANGED` | Someone changed a cell the change wrote, a look it set, or the height or width of a row or column it sized, after it. The message names the cell, the row or column, or the sheet for a look. Read it, and write it yourself if you still want it changed |
| `GONE` | A row, column or sheet the change wrote was deleted after it |
| `CANT_UNDO` | Someone typed in the rows, columns or sheet the change added, sorted its rows again, or restored a version, after it |
| `NOTHING` | Everything the change did is undone already, by you or by a person |
| `OLD_REV` | The change is older than the spreadsheet keeps. Use version history |
| `UNDO_REV` | `rev` is not a change you made through these calls |
| `UNDO` | The undo was sent with other steps or with `base_rev` |

A cell protected after the change refuses the undo, naming the cell, as a `set` step is refused.
