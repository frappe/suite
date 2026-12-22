# Python Backend

These rules apply to Python/Frappe code, not the Node services nested here.

- Follow the Python backend section of `../STANDARDS.md`.
- Enforce business validation and permissions on the server. Don't fix workflows by bypassing permission checks.
- Don't commit transactions inside document events.
- Test permission-sensitive behavior as a normal user, not only Administrator.
- Run Frappe tests with `pilot frappe --site <site> run-tests --module <dotted.test.module>`. `Local bench` in `../AGENTS.md` covers the bench and its site. "Testing is disabled for the site" exits 0 but ran nothing: run `pilot dev setup` again.
- `ruff check .` and `ruff format --check .` must pass; both fail CI. Run mypy, at CI's version, with `pilot dev exec -- sh -c 'uvx "mypy~=2.4" --python-executable "$VIRTUAL_ENV/bin/python"'`; the bench's own `mypy` is basedmypy, which reports thousands of unrelated errors. A module absent from the `ignore_errors` list in `pyproject.toml` must stay clean, and a module you clean up leaves that list in the same change.
- After changing a route table in `http/translator.py`, run `pilot frappe --site <site> execute suite.composition.contract.write_all`, then `pnpm generate:contract` at the repo root, and commit `contract.json` and `generated.ts`. CI fails on drift.
