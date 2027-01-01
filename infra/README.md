# Production deployment

Live app: https://wealth.kristiansmith.dev. Source: https://github.com/ravenkls/wealth-tracker.

AWS account `235607286117`, region `eu-west-2`. CloudFront's ACM certificate is in `us-east-1`. The existing `kristiansmith.dev` Route 53 zone supplies DNS.

## Runtime

- Private S3 assets behind CloudFront with origin access control and an extensionless-path SPA rewrite.
- `/api/*`, `/auth/*` and `/mcp` route uncached to HTTP API Gateway and one ARM64 Node 24 Lambda.
- One on-demand DynamoDB table with `pk`/`sk`, `expiresAt` TTL, point-in-time recovery and deletion protection.
- A private transaction worker and EventBridge Scheduler running every five minutes import Endute and Monzo transactions into the same table. Monzo is read at most every 15 minutes within that schedule. The same run reads connected balances: Endute every time, Monzo and Trading 212 at most every 15 minutes.
- One rotating KMS key for provider credentials. Ciphertext is bound to the user/connection using encryption context.
- Google OAuth configuration in Secrets Manager, loaded on cold start. No secrets in Terraform state, Lambda environment variables, browser bundles or GitHub secrets.
- HttpOnly, Secure, SameSite=Lax session cookies. Both API mutations and logout validate the public origin.
- CloudWatch Lambda/API logs retained for 14 days. Request logs omit URLs, bodies, cookies and credentials. API throttling is 20 requests/second with a 40-request burst.

## Bootstrap (administrator, once)

Use an AWS profile with permission to create the state bucket, lock table and GitHub OIDC role. The existing GitHub OIDC provider is reused. Bootstrap is separate from CI so the pipeline cannot alter its own trust configuration through Terraform.

```sh
AWS_PROFILE=kristian terraform -chdir=infra/bootstrap init
AWS_PROFILE=kristian terraform -chdir=infra/bootstrap plan -out=bootstrap.tfplan
AWS_PROFILE=kristian terraform -chdir=infra/bootstrap apply bootstrap.tfplan
AWS_PROFILE=kristian aws s3 cp infra/bootstrap/terraform.tfstate s3://wealth-tracker-terraform-235607286117/bootstrap/terraform.tfstate.backup --sse AES256
```

Bootstrap state remains local and ignored; preserve its encrypted S3 backup. On a new workstation download that backup to `infra/bootstrap/terraform.tfstate` before changing bootstrap. Never initialize a second unmanaged copy of these resources.

The deployment role trusts only this repository's `main` branch, accepting both GitHub subject formats. AWS credentials are issued per job through OIDC. No AWS access keys are stored in GitHub.

## CI/CD

Pull requests and main pushes run formatting, lint, TypeScript, unit tests, API/web builds, DynamoDB integration tests and Terraform validation/security assertions. Main then builds the deployable zip, applies the reviewed-in-source Terraform configuration, publishes assets before index.html, invalidates CloudFront and checks the public site, API health and anonymous session response. Concurrent production runs are serialized.

Terraform state is encrypted/versioned in S3 and locked using DynamoDB. Provider versions and checksums are committed. The pipeline retains older hashed frontend assets so open clients survive a deployment. To roll back application code, revert the offending commit and let main deploy; do not roll back the database or delete Terraform state.

The first deployment creates an empty Google secret resource. Seed it using the operator command below before smoke checks can pass. This command uses the existing ignored `.env` and sends only Google client credentials to Secrets Manager; it never prints their values.

```sh
AWS_PROFILE=kristian pnpm --filter @wealth/api ops seed-google
```

Register `https://wealth.kristiansmith.dev/auth/google/callback` with that Google client. Keep the localhost redirect for development. Google Cloud's publishing/test-user settings still govern who can authorize that client.

## One-time local data migration

Stop editing the local app during the copy. The operator command takes a private local backup, requires exactly one local profile, copies that user's records while preserving keys and revisions, and excludes sessions/OAuth attempts. Trading 212 credentials are decrypted only in memory and re-encrypted with KMS. Existing differing production records are never overwritten. Retries compare existing records, including decrypted credentials, so a partially completed copy can resume safely. The local database is unchanged.

```sh
AWS_PROFILE=kristian pnpm --filter @wealth/api ops migrate
```

Migration logs report entity counts, never balances or credentials. Backups are under the ignored `.private/` directory with owner-only permissions. After migration, use the production app as the source of truth; local and production databases do not synchronize.

## Operations

Run `pnpm build` before Terraform plan/validate because the Lambda zip hash is part of the plan. Use `AWS_PROFILE=kristian terraform -chdir=infra init` to access the remote production state locally. Never run apply concurrently with CI.

If health fails, check `/aws/lambda/wealth-tracker-production` and `/aws/apigateway/wealth-tracker-production` in CloudWatch. Rotate Google credentials by updating the secret then recycling Lambda configuration; warm runtimes cache the secret. KMS rotation retains decryption of existing credentials. Losing or deleting the KMS key prevents decryption, so the key and data table are protected from Terraform destruction.

DynamoDB point-in-time recovery restores into a new table. A restore requires a deliberate cutover of the Lambda table setting and Terraform state, not an in-place overwrite. Trading 212 history remains resumable in the foreground. Endute transaction imports use the private worker and five-minute schedule defined in `endute-sync.tf`.

## Enrich imported savings history

`AWS_PROFILE=kristian pnpm --filter @wealth/api ops enrich-history /absolute/path/to/private-manifest.json` adds first-of-month reading dates, declared Trading 212 coverage and approved monthly income to previously imported totals. The private manifest contains `userId`, `connectionIds`, a UUID `cashCoverageId`, `monthlyIncome` in pence, and `snapshots` entries with `month`, `expectedVersion` and a UUID `operationId`. Never commit this file. Confirm the dates, coverage, income assumption and absence of pension payments from cash before running.

The command requires complete provider history, checks the entire snapshot set and expected versions, retains a private backup, and creates atomic snapshot/revision/receipt saves. It preserves balance totals and reports how many intervals reconcile. Retrying the same manifest resumes safely; a later user edit is rejected rather than overwritten. It does not update the local database or change the budget salary.

## Enable the Endute transaction scheduler

Before the first deployment containing `endute-sync.tf`, apply the updated bootstrap IAM policy using the administrator profile. CI cannot update its own deployment policy. Review the bootstrap plan and apply it before pushing the application deployment; this adds only the scoped Scheduler and execution-role permissions described in `bootstrap/github.tf`. Preserve the existing bootstrap state and refresh its encrypted S3 backup using the procedure above.

The worker reuses the application bundle through `index.syncHandler`, has a 600-second timeout, 1024 MB (writing insights runs SQL in a second process) and no API Gateway route. Sync and categorisation jobs stop themselves well inside two minutes; the longer limit is for writing insights. Scheduler invokes a registry dispatcher; user jobs are invoked asynchronously through IAM. Payloads contain user IDs and registry cursors, never credentials or transactions. Lambda async delivery and scheduler retries are bounded to five minutes; the next scheduled run reconciles incomplete work. Existing Endute connections register on their next app load; new connections register atomically at creation. Disconnect unregisters them. Monzo connections register on the next app load and are dropped by the first scheduled run that finds no bank connected.

## Gemini transaction categorisation

Terraform creates `wealth-tracker/production/gemini` without a secret value. Put the shared key in the server-only root `.env` as `GEMINI_API_KEY`, then run `AWS_PROFILE=kristian pnpm --filter @wealth/api ops seed-gemini` after the infrastructure deployment. The operator validates the AWS account and sends `{ "apiKey": "..." }` directly to Secrets Manager without printing it. Never use a `VITE_` variable or commit the key. The worker reads the key lazily and caches successful reads for five minutes. Missing keys do not break sign-in, imports or category editing; the worker reports a setup error and backs off for 30 minutes.

The configured model is `gemini-3.8-flash` (`GEMINI_MODEL`), asked to think lightly; categorisation uses only `batchGenerateContent`. Its Batch price is held in `batchPrices` in `apps/api/src/integrations/gemini.ts` for the cost estimate shown before a full recategorise; update it when the model or Google's prices change. The existing five-minute private scheduler dispatches a separate categorisation registry, including users who disconnected while a batch was running, so completed jobs can release capacity. Each user can have three active batches, each containing up to 500 transactions in groups of 25. A project-wide DynamoDB lease limits active batches to ten; no SQS queue is required. Input size is capped at 2 MB per batch, substantially below Gemini's inline limit. Definite request failures back off for 30 minutes; individual failed outputs get at most three attempts, then display a failed state. Explicit recategorisation retries them.

New/changed Endute rows and pending categorisation entries are committed atomically. First category creation and explicit recategorisation queue existing history in resumable pages. Imported fields, custom results and manual overrides are separate records. Results must match the current category version, recategorisation generation and source transaction fingerprint; manual overrides cannot be overwritten by batch results. The model receives bounded descriptions, merchant/counterparty, amount, currency and classification codes plus that user's category IDs and names (no additional instructions), and for a merchant seen before, the category IDs its earlier transactions ended up in with how many and whether the user chose them. It does not receive credentials, account names, raw payment references or internal transaction IDs. Transactions remain visible while processing.

Before a batch is built the worker reads the most recent 3,000 transactions as a merchant memory. A pending transaction whose merchant the user has consistently categorised themselves (by hand or by rule) takes that category without being sent, stored with source `memory`; one choice is not enough when the payee is a person or when automatic answers for the merchant disagree with it. Everything else is sent with its merchant's history. An answer is stored with a `review` reason when it differs from the merchant's usual category, when the model marks it as a guess, or when it is a first payment of £50 or more to a merchant; the Budget page lists this month's flagged payments under "To sort", and categorising one by hand, even to the same category, clears the flag.

Gemini batch creation is not idempotent. Before submitting, the worker persists an uncertain-submission marker and a unique display name. If a response is lost, it checks the batch list for that name and never blindly resubmits. An unresolved submission remains visible as a warning and retains a capacity slot. If Google never accepted the request, operator intervention is necessary: verify the unique display name in the Google project before deleting the corresponding `categoryBatch` and `categoryActive` ElectroDB items. Its pending entries remain available for the next submission. Do not delete a submitted job merely because it is slow; Google's 24-hour target is not a deadline guarantee.

## Gemini insights

The Overview "Worth knowing" feed is written by Gemini with the same server key. `GEMINI_INSIGHTS_MODEL` (Terraform: `gemini-3.8-flash`) names the model; it needs function calling and is called synchronously through `generateContent`, not in batches. If the key cannot use that model, a generation fails with a message naming it and the feed keeps what it had: change the variable in `infra/api.tf` and deploy.

Recording a snapshot, or pressing Regenerate on Overview, marks a generation as requested and invokes the private worker asynchronously with `{ "kind": "insights", "owner": "…" }` (`WORKER_FUNCTION_NAME` gives the API the worker's name; the shared Lambda role may already invoke it). The worker loads the owner's snapshots, budget and whole transaction history into an in-memory SQLite database (`node:sqlite`, built into the runtime) in a child process, and lets the model query it with SQL until it submits its insights. The child inherits no credentials, cannot attach or write another database file, returns at most 200 rows per statement and is killed and rebuilt if a statement runs for more than five seconds or exhausts its memory. A run is limited to 18 model turns, 30 statements and eight minutes, and asks the model for its high thinking level.

Every pound amount and percentage in a submitted insight must match a number from a query result or from the plan figures supplied; the model is asked to fix the ones that do not, and any still unsupported after three attempts are dropped. The result, the model that wrote it and its token counts are stored in one `insights` record per user and returned by the `insights_get` MCP tool. A second delivery of the same job finds it claimed and does nothing; a job that has not reported back after eleven minutes is shown as failed and can be requested again.

Unlike categorisation, the model here can read merchant names, descriptions, the user's category, account and holding names, balances and notes. It never receives credentials, internal identifiers or the bank's own name for the account a transaction belongs to.
