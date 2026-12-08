# seance-api

Mainnet RPC proxy for [Séance](https://github.com/andrej-kolic/seance): it adds the RPC provider's key on the server, so the key never reaches the browser.

- [`src`](src/handler.ts): the Lambda handler. It answers CORS for the Séance sites of its stage, forwards only the methods in [`src/methods.ts`](src/methods.ts), and sends each call to `RPC_UPSTREAM_URL`.
- [`infra/aws`](infra/aws/README.md): AWS infrastructure, one stack per stage (staging, production).

## Develop

Needs Node.js 24 (`.nvmrc`) and pnpm.

```bash
pnpm install
pnpm test          # handler tests
pnpm check:type    # TypeScript
pnpm lint          # oxlint
pnpm format        # oxfmt
pnpm build         # bundles the handler to dist/index.mjs
```

A method Séance starts calling must be added to `src/methods.ts` first: the proxy answers any other method with a JSON-RPC "Method not found" error.
