---
root: false
targets:
  - cursor
  - claudecode
description: TypeScript conventions. Auto-attaches to .ts files.
globs:
  - '**/*.ts'
cursor:
  alwaysApply: false
---

# TypeScript

- Infer types — annotate only what TS cannot infer.
- `as const` over enums.
- Derive a union type from its `as const` constant (`keyof typeof RANKS`, `(typeof LEVELS)[number]`), never list the names twice; `satisfies Record<T, …>` only when `T` comes from elsewhere.
- `satisfies` over `as` when narrowing config or literal objects — keeps the type narrow without widening.
- Avoid non-null assertions (`!`). If unavoidable, add a `// NOTE:` comment explaining why.
- Mark params and data structures `readonly` when mutation is not intended.

```typescript
// ✅
const Status = { Active: 'active', Inactive: 'inactive' } as const;
const RANKS = { debug: 0, info: 1 } as const;
type Level = keyof typeof RANKS;

type Config = { timeout: number; retries: number };
const defaults = { timeout: 5000, retries: 3 } satisfies Config;

// ❌
enum Status {
  Active,
  Inactive,
}
const defaults = { timeout: 5000, retries: 3 } as Config;
type Level = 'debug' | 'info';
const RANKS: Record<Level, number> = { debug: 0, info: 1 };
```
