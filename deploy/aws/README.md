# Reservo on AWS

ECS Fargate behind an Application Load Balancer, RDS PostgreSQL 16, Secrets
Manager, CloudWatch alarms to email. Region `eu-west-1`. Terraform state in S3
with native locking.

```
internet ─▶ ALB :443 (:80 redirects) ─▶ ECS task :8080 (public subnet, public IP,
                                         SG: only from ALB) ─▶ RDS :5432 (private subnet)
                                                            └─▶ S3 media (gateway endpoint)
internet ─▶ CloudFront media.<domain> ─▶ S3 media (private, Origin Access Control)
```

No NAT gateway (saves ~€35/month): tasks sit in public subnets with a public
IP so they can reach ECR, Secrets Manager, CloudWatch and Stripe, and their
security group accepts connections only from the ALB.

## Files

| File | What |
|---|---|
| `bootstrap/` | One-time: S3 bucket for Terraform state |
| `main.tf` | Providers, backend, variables |
| `network.tf` | VPC, subnets, security groups |
| `database.tf` | RDS Postgres 16 (encrypted, private, 7-day backups, deletion protection) |
| `secrets.tf` | `DATABASE_URL`, `DATA_ENCRYPTION_KEY`, `CRON_SECRET` in Secrets Manager |
| `ecs.tf` | ECR, log group, IAM, task definitions (app + one-off migrate), service |
| `alb.tf` | Load balancer, target group (`/healthz`), HTTP listener |
| `https.tf` | ACM wildcard certificate, HTTPS listener + redirect, Route 53 records, EventBridge cron |
| `domains.tf` | Businesses' own domains: zone, certificate (apex + www), alias records, listener certificate |
| `media.tf` | S3 media bucket, CloudFront + us-east-1 certificate, ECS task role, S3 gateway endpoint |
| `monitoring.tf` | SNS email + alarms: 5xx, no healthy task, error logs, RDS CPU/storage |
| `run-task.sh` | Runs a one-off task (migrations, seed) and waits for the exit code |

## Credentials

Terraform 1.10's S3 backend can't read an `aws login` session (the AWS
provider can). Either export the session's short-lived credentials
(`eval "$(aws configure export-credentials --format env)"`, they expire in
~15 min, too short for an RDS apply) or point Terraform at a config whose
profile refreshes them:

```ini
# ~/.aws/terraform.config, then: export AWS_CONFIG_FILE=~/.aws/terraform.config
[default]
region = eu-west-1
credential_process = env AWS_CONFIG_FILE=/Users/YOU/.aws/config aws configure export-credentials --format process
```

Use AWS CLI v2 (`aws login` needs it). The Makefile picks
`/opt/homebrew/bin/aws` when it exists and exports
`AWS_CONFIG_FILE=~/.aws/terraform.config` when that file exists, so `make`
works straight from an `aws login` session (the founder's Mac has both
since 13 Dec 2026). Plain `terraform` or `./run-task.sh` calls still need
`export AWS_CONFIG_FILE=~/.aws/terraform.config` (and `AWS=/opt/homebrew/bin/aws`).

## First deploy

```bash
aws login                                  # or: export AWS_PROFILE=...
cd deploy/aws/bootstrap && terraform init && terraform apply && cd ..
cp terraform.tfvars.example terraform.tfvars   # set alarm_email
make init
terraform apply -var image_tag=$(git rev-parse --short HEAD) \
  -target=aws_ecr_repository.app -target=aws_ecr_lifecycle_policy.app
make push                                  # build linux/arm64 image, push to ECR
make plan && make apply                    # everything else (RDS takes ~10 min)
make migrate
make seed                                  # demo studio on the ALB hostname
make smoke
```

Confirm the SNS subscription email, or alarms go nowhere.

**Back up the data encryption key** outside AWS (password manager), once:

```bash
aws secretsmanager get-secret-value --secret-id reservo/DATA_ENCRYPTION_KEY \
  --query SecretString --output text
```

## Each release

```bash
git commit ...           # the image tag is the git short SHA
make release             # push, migrate (new image), plan + apply, wait, smoke test
```

`release` updates the migrate task definition first and runs it, so the schema
is migrated before the service runs new code. Each `terraform apply` still asks
for confirmation. ECS rolls out with the circuit breaker on: if the new task
never passes `/healthz`, it rolls back.

One-off after the release that adds migration `007` (server-side photo
processing): make the smaller copies of photos uploaded before it. Safe to
re-run; it only picks photos that don't have them yet.

```bash
./run-task.sh node scripts/media-variants.ts
```

## Adding HTTPS when the domain exists

See the comment at the top of `https.tf`: set `domain_name`, apply, add the
ACM validation CNAMEs, point `app.` and `*.` at the ALB, then set
`https_enabled = true` and apply. That also moves background jobs from the web
task (`INLINE_WORKER=true`) to an EventBridge rule calling `/internal/cron`
every minute (API destinations require HTTPS). Re-run `make seed` afterwards.

## Businesses' own domains

Listed in `domains.tf` (committed; one entry per domain). The whole procedure,
registrar step included, is in `docs/ONBOARDING.md` › Own domain. In short:
apply with `attach = false`, point the registrar at the
`client_domain_name_servers` output, set `attach = true` and apply, then
`make domain ARGS="add|check|primary ..."`. $0.50/month per domain.

## Stripe

The platform's Stripe account (Connect enabled) gives two secrets. Terraform
creates `reservo/STRIPE_SECRET_KEY` and `reservo/STRIPE_WEBHOOK_SECRET` with
the placeholder `unset` (payments off) and never overwrites them. Put the real
values in from your own terminal, so they never pass through a chat or a file:

```bash
read -rs KEY && aws secretsmanager put-secret-value --region eu-west-1 \
  --secret-id reservo/STRIPE_SECRET_KEY --secret-string "$KEY"; unset KEY
read -rs KEY && aws secretsmanager put-secret-value --region eu-west-1 \
  --secret-id reservo/STRIPE_WEBHOOK_SECRET --secret-string "$KEY"; unset KEY
aws ecs update-service --region eu-west-1 --cluster reservo --service reservo --force-new-deployment
```

The webhook endpoint (Stripe Dashboard › Developers › Webhooks): URL
`https://app.<domain>/hooks/stripe`, **events on connected accounts**, events
`checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`checkout.session.async_payment_failed`, `checkout.session.expired`,
`charge.refunded`, `account.updated`. Optional: `charge.refund.updated` makes a
refund that fails days later show up at once (otherwise the refunds job finds
it within 10 minutes). Test mode and live mode each have their own key and
endpoint. $0.80/month for the two secrets.

## Restoring the database

Tested 13 Dec 2026: a point-in-time restore of `reservo-pg` to its latest
restorable time (about 5 minutes behind) took 8.5 minutes, and every table's
row count matched production. The exception is the unlogged `rate_limits`
table, which a restore always empties (harmless: login-attempt counters).

```bash
export AWS_CONFIG_FILE=~/.aws/terraform.config AWS=/opt/homebrew/bin/aws
$AWS rds restore-db-instance-to-point-in-time --region eu-west-1 \
  --source-db-instance-identifier reservo-pg --target-db-instance-identifier reservo-restore-test \
  --use-latest-restorable-time \
  --db-instance-class db.t4g.micro --db-subnet-group-name reservo \
  --vpc-security-group-ids <the RDS security group> --db-parameter-group-name reservo-pg16 \
  --no-publicly-accessible --no-multi-az --no-deletion-protection --backup-retention-period 0
# or --restore-time 2026-12-13T04:40:00Z for a moment before a bad change
```

Check it from inside the VPC with `./run-task.sh`, taking `DATABASE_URL` and
swapping only the host (the users and passwords are restored with the
data), and print counts, never rows. In a real recovery, point the
`reservo/DATABASE_URL` secret at the new host and restart the service
(`aws ecs update-service --force-new-deployment`), then bring the instance
under Terraform or rename it. Delete a test instance only with the founder's
OK.

## Known limits

- Without HTTPS (no `domain_name`), the demo's simulated card payment and the
  "manage booking" links build absolute `https://mare.<PLATFORM_DOMAIN>` URLs,
  which don't resolve on the ALB hostname.
- DB TLS uses `sslmode=require` (encrypted, CA not verified). To verify, ship
  the RDS CA bundle in the image and use `sslmode=verify-full`.

## Rough monthly cost (eu-west-1, on-demand, before free tier)

| Item | USD |
|---|---|
| ALB (hours + minimal LCU) | ~19 |
| RDS db.t4g.micro + 20 GB gp3 | ~16 |
| Public IPv4: 2 ALB + 1 task | ~11 |
| Fargate ARM 0.25 vCPU / 0.5 GB, 1 task | ~7 |
| Secrets Manager (3), alarms (6), logs, ECR, S3 | ~3 |
| Route 53 hosted zone | 0.50 |
| CloudFront (always-free tier: 1 TB, 10M requests) | 0 |
| **Total** | **~57 (≈ €53)** |

Multi-AZ RDS adds ~€14; a second always-on task ~€10 (6.5 compute + 3.4 IP).

## Safety

`terraform destroy` is blocked in `.claude/settings.json`; RDS has deletion
protection and `prevent_destroy`; the state bucket and data key have
`prevent_destroy` too.

### OpenAI API key

Before applying this configuration in a new environment, create the Secrets Manager secret named `<name>/OPENAI_API_KEY` in the deployment region. Set its value directly in Secrets Manager. Terraform looks up its ARN and grants the ECS execution role access. After rotating the value, roll the ECS service so new tasks load it. The application feature flag is configured separately.

### Optional Google sign-in

Keep `google_sign_in=false` until the OAuth web client is ready. Register these exact redirect URIs for enabled platform hosts in Google Auth Platform. Request only openid and email. Configure the consent screen, support contact, privacy notice and test users before testing.

- https://marcame.pt/entrar/google/callback
- https://www.marcame.pt/entrar/google/callback
- https://app.marcame.pt/entrar/google/callback

Store the two raw values separately under the deployment name prefix in AWS Secrets Manager as GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Do not put either in Terraform inputs. Enable the flag, review the plan and restart web tasks for credential changes. Verify Google signup, sign-in, cancellation, and email fallback on each host with synthetic accounts. Disable the flag and redeploy to roll back. Existing users retain email access. Google is used only to prove mailbox ownership at that moment. No refresh token or access token is stored. Non-Gmail addresses outside Google Workspace require direct email proof.
