# Suite

Frappe app with a Vue frontend and separate realtime services.

Ship tier: prod

- Prefer deep modules. For module design or refactoring, use the `improve-codebase-architecture` skill.
- Load only context relevant to the task; don't read whole documentation trees.
- Follow `STANDARDS.md` for how code is written; `ARCHITECTURE.md` for where it goes.

## Local bench

Use `pilot dev` from this checkout; `pilot dev --help` lists the commands. Don't use a shared `~/frappe-bench`: it links a different Suite checkout, so it runs other code.

- Start with `--no-watch`, unless you change `suite/public/js/*.bundle.js`: the asset watcher uses about 2.8 GB.
- `pilot frappe --site <site> <command>` replaces `bench --site <site> <command>`.
- Stop the bench when you finish, and drop it before you delete a worktree.

## Tests

1. Before adding a test, name the regression it would catch and search nearby tests and callers for that behavior. If an existing test would already fail for that regression, skip the new case. If the same setup and action can expose a new outcome, extend the existing scenario.
2. Assert observable behavior using an expectation derived from the requirement. Never compute the expected result with the code under test or assert a value that a mock supplies directly.
3. For a regression test, run it against the old behavior or temporarily break the specific behavior it protects. Verify that it fails at the intended assertion and passes with the fix.

## Context

- Frontend work: `frontend/AGENTS.md`. Python backend work: `suite/AGENTS.md`.
- For app behavior changes, read relevant specs under `specs/<app>/`, domain context at `suite/<app>/CONTEXT.md`, and decisions under `suite/<app>/docs/adr/`, where present.
