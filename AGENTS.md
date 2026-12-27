# AGENTS.md

Canonical instructions for AI agents working in this repository.

## Product overview

Mainnet Solana RPC proxy for [Séance](https://github.com/andrej-kolic/seance). One TypeScript Lambda handler behind an API Gateway HTTP API: it answers CORS for its stage's Séance sites, forwards only the methods in `src/methods.ts`, and adds the provider's key on the server. No framework, no database, no local server.

## Node.js version

`.nvmrc` specifies **Node 24** (matches the Lambda runtime and CI). **pnpm** is pinned via `packageManager` in `package.json`.

## Common commands

- All code checks and the build: `pnpm quality-checks` (format, type, lint, test, build; not the agent rules)
- Test: `pnpm test`
- Type check: `pnpm check:type`
- Lint: `pnpm lint`
- Format: `pnpm format`; check only: `pnpm check:format`
- Build: `pnpm build` bundles the handler to `dist/index.mjs`
- Agent rules: `pnpm rules:check` fails when a generated file differs from its source

The `Verify: Code` workflow runs all of these on every PR, plus actionlint, zizmor, shellcheck and cfn-lint on the workflows, scripts and templates.

## Documentation map

| Doc | Purpose |
| --- | --- |
| [`README.md`](README.md) | What the proxy does, local development |
| [`infra/aws/README.md`](infra/aws/README.md) | Stacks, stages and their URLs, one-time setup, deploy |
| [`infra/aws/deploy-config.json`](infra/aws/deploy-config.json) | Each stage's subdomain, allowed origins and throttling |
| [`docs/decisions/`](docs/decisions/) | Decision records: why the repo works this way |

## Agent config (rulesync)

This repo uses [rulesync](https://github.com/dyoshikawa/rulesync) to generate tool-specific files from `.rulesync/`:

| Edit | Do not edit directly |
| --- | --- |
| `AGENTS.md` (canonical) | — |
| `.rulesync/rules/`, `.rulesync/commands/` | `.claude/rules/`, `.claude/commands/`, `.cursor/rules/`, `.cursor/commands/` |

After changing `.rulesync/**`, run `pnpm rules:install` and commit the generated outputs.

The `code-comments`, `concision`, `conversation-style`, `decisions`, `documentation`, `git`, `security` and `testing` rules come from [`andrej-kolic/playbook`](https://github.com/andrej-kolic/playbook), set in `rulesync.jsonc` and pinned in `rulesync.lock`. `pnpm rules:outdated` checks for changes, `pnpm rules:update` takes them. Edit them in the playbook repo, not in `.rulesync/rules/`: a file there with the same name replaces the playbook rule.

## Direct commits to main

A small fix goes straight to `main`, without a PR: one that changes no handler behavior and no infra, such as docs, comments, agent rules or Dependabot config. A push to `main` runs no CI, so before pushing run `pnpm quality-checks`, and `pnpm rules:check` when `.rulesync/` changed. Anything else, `src/`, `infra/` or `.github/workflows/` included, goes through a PR.

## Gotchas

- **Deploy** only when asked: it changes a live API. Workflows and commands: [`infra/aws/README.md`](infra/aws/README.md#deploy).
- **A new RPC method** Séance calls must be added to `src/methods.ts`; any other method gets a JSON-RPC "Method not found" error.
- **The provider URL** carries the provider's key: it lives only in the `RPC_UPSTREAM_URL` secret of each GitHub environment, never in the repo or a log: [0001-provider-url-from-github-environment-secret](docs/decisions/0001-provider-url-from-github-environment-secret.md).
