---
name: delete-comment
description: Review and remove code comments in a scoped Suite cleanup. Use for comment audits, cleanup batches, and enforcing the comment policy.
---

Use the requested paths. For a repository-wide trim, choose a batch small enough to review in full.

1. Run `node .github/scripts/comment-policy.mjs inventory` from the repo root. Filter its JSON Lines output by path. Inspect any requested file formats the scanner misses separately.
2. Read each comment alongside its code. Treat consecutive lines that explain one idea as a group.
   - **Tautology** repeats the code. Delete it.
   - **Stale** describes behavior that no longer exists. Verify against callers, tests, or history, then delete it.
   - **Excuse** explains an implementation shortcut. Identify the concrete fix and search for a matching issue. File a focused follow-up when authorized, then remove the comment once the work is tracked.
   - **Decision record** explains a durable trade-off. Preserve it in the relevant existing spec, context, or ADR. Create a standalone ADR only when the decision warrants one.
3. Preserve behavior-bearing directives, generated markers, and license notices. Check inline removal boundaries and review the diff for behavior changes.
4. Run focused checks and `pnpm check:comments <base-ref>`. Meet, Slides, and Calendar require zero ordinary comments in the covered formats. Elsewhere, the check rejects additions relative to the base. Re-run the inventory and report what was removed, what remains, and any issue or documentation links.
