---
status: accepted
---

# The highest grant wins, and a deny cuts off what is above it

A person can reach one item through several **Grants**: their own, one for a
group they are in, one for everyone at the organization, and any of these on a
folder above. Until now the grant nearest the item decided, and at the same
place a person's own grant came before a group's.

That rule lowered people without telling anyone. Asha creates a budget sheet in
a shared folder and gets Edit on it. Later the Finance group, which she is in,
gets Manage on the folder. Everyone in Finance can now manage the sheet, except
Asha, because her own Edit is nearer. Sharing a file with everyone as View had
the same effect on people who could edit it through the folder.

Decision: **a person holds the highest role that any of their grants gives.** It
does not matter where the grant sits or whether it names them, their group, or
everyone. The only way to give somebody less than they already have is **No
access**, stored as a **Deny**.

`suite.drive._core.access.Acc` is the only place that applies this rule. Item
checks, listings, search, WebDAV, move previews, and the migration all call it,
and the Share dialog shows its answer. Two places repeat the rule:
`framework._list_predicate` repeats the Read half in SQL, and
`tests/test_predicate_agreement.py` holds the two together. `resolveRole` in the
dialog's `shareModel.ts` predicts the caller's own role, to ask before a change
takes it away.

## What a deny does

A deny works as it did before this decision.

| Grant | With a deny on the item |
|---|---|
| On a folder above | Cut off, whoever it names |
| On the item, for the same or a wider audience | Cut off. A deny on a person cuts off their group and everyone. A deny on a group cuts off everyone and other groups |
| On the item, for a narrower audience | Counts. A person's own grant beside a deny on their group, or on everyone, lets them in |
| On something inside the item | Counts there. This is how one person is let into a closed folder |
| A **Share Link** or publication | Never passes a deny naming the person or their group. Passes a deny on everyone when it sits nearer the item |

So who can open an item does not change with this decision. Only the role of
people who can already open it does, and only upwards.

## Consequences

- A lower share no longer holds anyone back. To let a person only view one file
  in a folder they can edit through a group or everyone, deny that group or
  everyone on the file and share it with them as View. The others in that group
  then need their own shares. When the folder names the person, a deny and a
  View share for them cannot sit on the same file, so the file has to move out
  of the folder.
- The Share dialog shows the role a person really has. When it is higher than
  the share on this item, the row says what is shared here and where the higher
  access comes from. "Deny access here" is offered on that row, because lowering
  the share would change nothing.
- Lowering or removing a grant can leave a person's access as it was.
- A deny on a group or everyone in a Personal Root still writes the root's owner
  a Manage grant beside it. A grant to a group or everyone no longer needs one.
- The migration no longer writes grants to hold a person at a lower role.
- The migration still lowers the shares on a template presentation to View, but
  no longer stops a folder's shares or links from reaching it. Whoever can edit
  the folder can edit a template kept in it.
- A Guest's cap at Edit outside their own Personal Root applies to each grant
  before the highest is taken.

## Rejected

- **Nearest wins, with the lowered people listed in the dialog.** The rule stays
  hard to predict, and people who are lowered find out only when they cannot do
  something.
- **Highest wins, and a deny loses to any grant.** A deny on a file inside a
  folder shared with a group would then do nothing.
- **A deny that nothing can pass.** One person could not be let into a closed
  folder, which the Shared Root's private folders rely on.
