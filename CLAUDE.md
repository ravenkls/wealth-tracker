# Wealth Tracker

## Shipping changes

The owner is the only maintainer of this project, so a pull request would only be reviewed and
merged by them. When a piece of work is finished and `pnpm check` passes:

- Commit it and push it straight to `main`.
- Do not open a pull request.
- Do not ask whether to push, or whether to open a pull request. Push, then say what was pushed.

## Checks

- Node 24 is required (see `.nvmrc`). In a Claude cloud session, run
  `export PATH=/opt/node24/bin:$PATH` before any `pnpm` command.
- `pnpm check` runs formatting, lint, type checks, tests and the build.
