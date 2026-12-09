---
root: false
targets:
  - cursor
  - claudecode
description: >-
  Always-applied principles: research-first workflow, simplicity, concise
  communication, and pre-done quality checks.
cursor:
  alwaysApply: true
---

# Engineering Philosophy

Single-package pnpm repo: one TypeScript Lambda handler, TypeScript strict. Branch: `main`. Repo commands: `AGENTS.md`.

## Before you write

- Read `package.json`, configs, and source before proposing changes — never guess.
- Follow existing patterns; identify the right layer: handler (`src/`), infra (`infra/aws/`), or CI (`.github/`).
- When multiple approaches exist, list tradeoffs concisely before coding.

## Simplicity (KISS & YAGNI)

- Write the minimum code that cleanly solves the problem.
- No abstractions, wrappers, or "future-proof" utilities without a concrete second use case.
- Prefer explicit, readable code over clever one-liners.
- Short, single-purpose functions.

## Communication

- In code blocks, show only changed segments — not hundreds of unchanged lines.

## Code style

- No comments that narrate what the code does. Comments explain _why_, not _what_. JSDoc is the exception — see the jsdoc rule.

## Before calling it done

Run `pnpm lint`, `pnpm test`, and `pnpm check:type`.
