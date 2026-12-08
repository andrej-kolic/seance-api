# Provider URL comes from a GitHub environment secret

- Status: accepted
- Date: 2026-12-08

## Context

The proxy forwards to the RPC provider's URL, which carries the provider's key. Each stage needs its own value, kept out of the repo and the browser, with no fixed monthly cost.

## Decision

Each GitHub environment, `staging` and `production`, holds the URL as the secret `RPC_UPSTREAM_URL`. **Deploy: AWS: Infrastructure** passes it to the stack as the `NoEcho` parameter `RpcUpstreamUrl`, which sets the function's `RPC_UPSTREAM_URL` environment variable.

## Rejected

- SSM Parameter Store SecureString, read at cold start: free, but needs code, an IAM permission and adds cold-start latency.
- Secrets Manager: $0.40 per secret a month.
- An environment variable set by hand: the next stack update removes it.

## Consequences

- The URL is readable in the Lambda console's configuration.
- Changing the key means running the infra deploy again.
