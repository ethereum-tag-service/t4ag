# AGENTS.md — t4.ag

t4.ag is a Next.js app for minting TAG coins for hashtags on ETS (Base Sepolia). It is not part of the ETS protocol. Protocol, contracts and the data endpoint live in the ETS repo (`ethereum-tag-service/ets`).

## Gate

Run before every commit:

```bash
fnm use 24
corepack pnpm install --frozen-lockfile
corepack pnpm lint
corepack pnpm test
corepack pnpm build
```

CI (`.github/workflows/ci.yml`) runs the same steps on pull requests and `main`. `corepack pnpm typecheck` is not in the gate: 5 known errors (BigInt literals with target ES6).

## Rules

- **Vendored code.** `lib/vendor/` is copied from ETS at the commit named in each file header. Do not edit it in place. To update, re-copy from the ETS source path, keep the header (source path, commit, changes), and record any change in the header.
- **No workspace dependencies.** Do not add `workspace:*` or monorepo-relative paths.
- **Lint by hand.** Run `biome check`; never `biome check --fix` or `--write` across the repo. Fix findings by hand.
- **Secrets** come from environment variables only. Never print a secret; compare by hash (`… | sha256sum | cut -c1-12`). Every variable the app reads is `NEXT_PUBLIC_*` and ships to the browser; never put a key in one.
- **No file deletion** without explicit permission. No `git reset --hard`, `git clean`, `rm -rf`.
- **Edit code by hand.** No script-based bulk edits.
- **Copy** (README, UI, comms): state the fact and stop. Lexicon and copy rules: [CLAUDE.md](./CLAUDE.md#lexicon-policy-4).

## Issue Tracker (bd)

t4.ag work is tracked with `bd` (beads), prefix `t4ag`. Run `bd prime` for commands.

- **Local-only.** `.beads/` is gitignored and the tracker has no Dolt remote. This repo is public: never commit `.beads/`, add a `sync:` block or Dolt remote, or run `bd dolt push`.
- ETS and Tagcaster each have their own tracker. To read or write another one, set `BEADS_DIR` for that command: `BEADS_DIR=<ets-checkout>/.beads bd show ets-k5p9`. `bd where` prints the database a command will use.

## Layout

See [CLAUDE.md](./CLAUDE.md#key-files). Interface contract: [SPEC.md](./SPEC.md). Deploy and incidents: [DEPLOY-OPS.md](./DEPLOY-OPS.md).
