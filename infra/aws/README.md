# AWS infrastructure

One CloudFormation stack per stage, `seance-api-staging` and `seance-api-production`. Each holds:

- a Lambda function, the proxy (a placeholder answering 503 until its code is deployed),
- an API Gateway HTTP API with two routes, `POST /` for the RPC calls and `OPTIONS /` for the browser's CORS check, plus request throttling,
- a custom domain with its ACM certificate and Route 53 records, e.g. `https://seance-api-staging.andrejkolic.com`.

Each stage's subdomain, allowed origins and throttling live in [`deploy-config.json`](deploy-config.json). The proxy itself checks the origins, because API Gateway can't allow localhost on any port.

| Stage | URL | Séance sites it accepts |
| --- | --- | --- |
| staging | `https://seance-api-staging.andrejkolic.com` | `seance-dev`, `seance-staging`, and any `localhost` or `127.0.0.1` port |
| production | `https://seance-api.andrejkolic.com` | `seance` |

## One-time setup: GitHub OIDC

GitHub Actions deploys with a role it gets through OIDC, so no AWS keys are stored in GitHub. The role only trusts jobs that run in this repo's `staging` or `production` environment, and it can only change this project's stage stacks.

With admin AWS credentials and `gh`, `jq` and the AWS CLI installed, run once:

```bash
./infra/aws/scripts/oidc.sh
```

It reuses the account's GitHub OIDC provider (`oidc.oidc_arn` in `deploy-config.json`), deploys the `seance-api-github-oidc` stack and prints the role ARN. Save it as the repo secret `AWS_ROLE_ARN`. Run it again after adding an environment to `deploy-config.json`, so the role trusts it.

## One-time setup: the RPC provider URL

The proxy forwards each call to `RPC_UPSTREAM_URL`, the provider's URL with its key, e.g. `https://mainnet.helius-rpc.com/?api-key=…`. Save it as the secret `RPC_UPSTREAM_URL` of each GitHub environment, `staging` and `production`:

```bash
gh secret set RPC_UPSTREAM_URL --env staging
```

**Deploy: AWS: Infrastructure** passes it to the stack as a hidden parameter, which becomes the function's environment variable, so changing it means running that workflow again. A local `deploy.sh infra` reads it from the shell's `RPC_UPSTREAM_URL`, and without it keeps the stack's current value.

Why: [Provider URL comes from a GitHub environment secret](../../docs/decisions/0001-provider-url-from-github-environment-secret.md)

## Deploy

Deploy the infrastructure first, then the Lambda function: run the **Deploy: AWS: Infrastructure** workflow, then **Deploy: AWS: Lambda**, and choose the environment in each. A stack update leaves the deployed code alone. Locally, with AWS credentials:

```bash
./infra/aws/scripts/deploy.sh infra staging     # create or update the stack
pnpm build && ./infra/aws/scripts/deploy.sh lambda staging   # upload dist/index.mjs
./infra/aws/scripts/deploy.sh outputs staging   # print ApiUrl, LambdaFunctionName, ...
./infra/aws/scripts/deploy.sh validate          # check the templates with CloudFormation
```

The first deploy of a stage waits for DNS validation of its certificate, usually a few minutes.

## Checks

The `Verify: Code` workflow runs the handler's format, type, lint and test checks and its build, then actionlint, zizmor, shellcheck and cfn-lint, on every PR; none of them needs AWS credentials.
