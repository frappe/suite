# Building & releasing

The Sheets frontend is part of the unified `frontend/` app. It has no build of
its own. Its code is in `frontend/src/apps/sheets/`.

The build writes to `suite/public/frontend/`. Git ignores that folder, so built
files are not committed. Do not add them to a commit.

- To work on the frontend, run `pnpm install` and `pnpm dev` from the repo root.
- To make a production build, run `bench build --app suite`.

The steps are in the root [README](../../README.md#development-setup).

The Node jobs of server sync run a second bundle, the converter, that holds the
same IronCalc build as the browser (`suite/sheets/sync/node.py`). Rebuild it
after a change to code that it contains, such as the code that applies a
change: `pnpm build:content` from the repo root builds it with the other content
bundles. When it is out of date, the server refuses to use it and says so
("the converter bundle is out of date, rebuild it").
