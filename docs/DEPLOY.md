# Deployment

Production runs on AWS (eu-west-1); the Terraform and the step-by-step
procedures are in [deploy/aws/README.md](../deploy/aws/README.md). This page
covers what any deployment needs.

The same image runs three ways: the web app (`node src/server.ts`), the
worker (`node src/worker.ts`) and migrations (`node scripts/migrate.ts`).

## Required configuration

| Variable | Notes |
|---|---|
| `DATABASE_URL` | Postgres 14+ connection string. A `PGHOST` starting with `/` (Unix socket directory) overrides the host. |
| `DATA_ENCRYPTION_KEY` | 32 random bytes, base64. Encrypts secrets stored in the database (none since the move to Stripe Connect, which needs no per-business keys). Required; keep it backed up for when it is used again. |
| `CRON_SECRET` | Long random string for `POST /internal/cron`. |
| `PUBLIC_BASE_URL` | The platform host, e.g. `https://app.reservo.pt`. Stripe's webhook endpoint is `<PUBLIC_BASE_URL>/hooks/stripe`. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | The platform's Stripe key and its Connect webhook's signing secret. Empty = online payments off. |
| `PLATFORM_DOMAIN` | Studios get `<slug>.<PLATFORM_DOMAIN>`, e.g. `reservo.pt`. |
| `TRUST_PROXY_HOPS` | `1` behind a load balancer (the ALB). |
| `INLINE_WORKER` | `false` when a scheduler or the worker runs jobs. |
| `MEDIA_STORAGE` | `s3` in production (default when `NODE_ENV=production`), `local` in development. |
| `MEDIA_BUCKET`, `AWS_REGION` | S3 bucket for uploads. Credentials come from the ECS task role. |
| `MEDIA_BASE_URL` | Where browsers load images from, e.g. `https://media.reservo.pt` (CloudFront). Also added to the CSP. |

Optional: `MEDIA_DIR` (local storage folder, default `data/media`),
`MEDIA_MAX_BYTES` (default 15 MB), `MEDIA_MAX_PER_TENANT` (default 60).

Messages: `EMAIL_PROVIDER=brevo`, `SMS_PROVIDER=brevo`, `BREVO_API_KEY`,
`EMAIL_FROM` (a domain verified in Brevo); `WHATSAPP_PROVIDER=meta`,
`META_WHATSAPP_TOKEN`, `META_WHATSAPP_PHONE_ID` and the approved template names.

## AWS shape

- **App:** ECS Fargate (ARM64, 0.25 vCPU / 512 MB) behind an Application
  Load Balancer with an ACM wildcard certificate; health check `/healthz`;
  rolling deploys with circuit-breaker rollback.
- **Database:** RDS for PostgreSQL 16, `db.t4g.micro`, 7-day backups,
  encrypted, private subnets, 5432 open only to the app's security group.
- **Secrets:** Secrets Manager, injected as ECS task secrets.
- **Images:** private S3 bucket served through CloudFront (Origin Access
  Control); the task role may only put/delete under `t/`.
- **Jobs:** an EventBridge rule every minute calling
  `POST https://app.<domain>/internal/cron` (API destination with the bearer
  token).
- **Migrations:** a one-off ECS task with `node scripts/migrate.ts`, run
  before the service gets the new image. Migrations are additive, so the old
  version keeps working while the new one rolls out.
- **Logs and alarms:** JSON on stdout to CloudWatch Logs; alarms on 5xx, no
  healthy task, `"level":"error"` lines and RDS CPU/storage, emailed via SNS.

## Operating it

- **Backups:** test an RDS restore once before the first paying customer.
- **Alerts worth adding:** `/readyz` failures, `payment start failed` and
  `callback with bad anti-phishing key` log lines.
- **Rotating `DATA_ENCRYPTION_KEY`:** decrypt all `tenants.payment_secrets`
  with the old key and re-encrypt with the new one in a one-off script, then
  swap the secret.
- **Uptime:** studios lose bookings if the site is down. Keep at least one
  task running (`desired_count`); a second task and Multi-AZ RDS remove the
  single points of failure.
