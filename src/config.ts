// Central configuration, read once from environment variables.
// Every value has a safe development default; production refuses to start
// without the secrets it needs.

function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v !== undefined && v !== '') return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}`);
}

const nodeEnv = env('NODE_ENV', 'development');
const isProd = nodeEnv === 'production';

function secret(name: string, devDefault: string): string {
  const v = process.env[name];
  if (v) return v;
  if (isProd) throw new Error(`Missing required secret ${name} in production`);
  return devDefault;
}

function optional(name: string): string {
  const v = process.env[name] ?? '';
  return v === 'unset' ? '' : v;
}

// InvoiceXpress numbers each document type in its own sequence, even within one
// series: use the IDs from /invoice_receipts/new and /credit_notes/new, not the
// one from /sequences. With fiscal documents on, refuse to start without both.
function fiscalSequences() {
  const sequence = Number(env('INVOICEXPRESS_SEQUENCE_ID', '0')); // invoice-receipts
  const creditSequence = Number(env('INVOICEXPRESS_CREDIT_SEQUENCE_ID', '0')); // credit notes
  const valid = [sequence, creditSequence].every((n) => Number.isSafeInteger(n) && n > 0) && sequence !== creditSequence;
  if (env('INVOICEXPRESS_MODE', 'off') !== 'off' && !valid) {
    throw new Error('INVOICEXPRESS_SEQUENCE_ID and INVOICEXPRESS_CREDIT_SEQUENCE_ID must be different positive whole numbers');
  }
  return { sequence, creditSequence };
}

export const config = {
  googleClientId: optional('GOOGLE_CLIENT_ID'),
  googleClientSecret: optional('GOOGLE_CLIENT_SECRET'),
  env: nodeEnv,
  isProd,
  // AI website generation and editing (OpenAI, src/ai). Off unless switched on
  // explicitly; with it on but no key, AI is still off and everything else works.
  // The key is read only here, on the server, and never sent to a browser.
  ai: {
    enabled: env('AI_SITE_GENERATION_ENABLED', 'false') === 'true',
    apiKey: optional('OPENAI_API_KEY'),
    baseUrl: optional('OPENAI_BASE_URL'),
    generationModel: env('OPENAI_SITE_GENERATION_MODEL', 'gpt-6.3-astra'),
    editModel: env('OPENAI_SITE_EDIT_MODEL', 'gpt-6.2-sol'),
    timeoutMs: Number(env('AI_TIMEOUT_MS', '90000')),
    maxOutputTokens: Number(env('AI_MAX_OUTPUT_TOKENS', '12000')),
    // The platform stops calling the model for the day once this much was spent (estimated from token counts).
    dailyBudgetUsd: Number(env('AI_DAILY_BUDGET_USD', '20')),
    // Per business and day.
    generationsPerDay: Number(env('AI_GENERATIONS_PER_DAY', '5')),
    editsPerDay: Number(env('AI_EDITS_PER_DAY', '60')),
    // Sign-up (no business yet): per draft, and per address per day, so many drafts can't be used to spend the budget.
    signupPerDraft: Number(env('AI_SIGNUP_PER_DRAFT', '3')),
    signupPerIpPerDay: Number(env('AI_SIGNUP_PER_IP', '6')),
  },
  siteFamiliesEnabled: env('SITE_FAMILIES_ENABLED', isProd ? 'false' : 'true') === 'true',
  port: Number(env('PORT', '3000')),
  databaseUrl: env('DATABASE_URL', 'postgres://postgres@127.0.0.1:5432/reservo'),
  dbPoolMax: Number(env('DB_POOL_MAX', '10')),
  // Base URL of the platform itself, used for payment callbacks
  // (e.g. https://app.reservo.pt). Tenant sites live on their own domains.
  publicBaseUrl: env('PUBLIC_BASE_URL', 'http://localhost:3000'),
  // Platform domain used for tenant subdomains: <slug>.<platformDomain>
  platformDomain: env('PLATFORM_DOMAIN', 'localhost'),
  // Domains the platform used before, comma-separated (e.g. reservo.joaoxu.dev):
  // every host on them redirects to the same name on PLATFORM_DOMAIN, so old
  // links keep working.
  oldPlatformDomains: optional('OLD_PLATFORM_DOMAINS').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
  // The product's name, shown on the sign-up pages and in emails. The brand
  // isn't decided yet; never hard-code it.
  platformName: env('PLATFORM_NAME', 'Marca-me'),
  // How businesses reach the founder, shown on the platform home page (hidden
  // when empty): a WhatsApp number (international, e.g. +351912345678) and an email.
  contactWhatsapp: optional('CONTACT_WHATSAPP'),
  contactEmail: optional('CONTACT_EMAIL'),
  // Publishing an advance notice does not change the terms in force.
  noticeDate: optional('TERMS_20261217_NOTICE_DATE'),
  noticeDispatch: optional('TERMS_20261217_DISPATCH') === 'approved',
  // Who runs the platform, as named in the data processing agreement (/dpa,
  // annex I). Shown as "[a indicar]" until set.
  legal: { name: optional('LEGAL_NAME'), nif: optional('LEGAL_NIF'), address: optional('LEGAL_ADDRESS') },
  // Who may sign in to the founder admin (/ops), comma-separated. Empty turns
  // /ops off; removing an address revokes its access.
  founderEmails: env('FOUNDER_EMAILS', isProd ? 'unset' : 'ops@localhost')
    .split(',').map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')),
  // 32+ random bytes, base64. Encrypts payment keys at rest (AES-256-GCM).
  // Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  dataKey: secret('DATA_ENCRYPTION_KEY', 'ZGV2LW9ubHktZGF0YS1rZXktZG8tbm90LXVzZS0zMmI='),
  // Bearer token for POST /internal/cron (Cloud Scheduler / EventBridge).
  cronSecret: secret('CRON_SECRET', 'dev-cron-secret'),
  // Number of reverse proxies in front of the app (ALB / Cloud Run = 1).
  trustProxyHops: Number(env('TRUST_PROXY_HOPS', isProd ? '1' : '0')),
  // Allow the mock payment provider. Always false in production unless a
  // tenant is explicitly flagged as a demo tenant.
  allowMockPayments: env('ALLOW_MOCK_PAYMENTS', isProd ? 'false' : 'true') === 'true',
  // Run background jobs inside the web process (handy for single-instance
  // deployments). Jobs are guarded by Postgres advisory locks, so running
  // them in several replicas is safe.
  inlineWorker: env('INLINE_WORKER', isProd ? 'false' : 'true') === 'true',
  logLevel: env('LOG_LEVEL', isProd ? 'info' : 'debug'),
  notify: {
    // 'log' prints messages instead of sending them (development).
    emailProvider: env('EMAIL_PROVIDER', 'log'), // log | brevo
    smsProvider: env('SMS_PROVIDER', 'log'), // log | brevo
    whatsappProvider: env('WHATSAPP_PROVIDER', 'log'), // log | meta
    // Empty (or "unset", the Terraform placeholder) = Brevo can't send.
    brevoApiKey: optional('BREVO_API_KEY').trim(),
    emailFrom: env('EMAIL_FROM', 'reservas@reservo.pt'),
    smsSender: env('SMS_SENDER', 'Reservas'),
    metaWhatsappToken: env('META_WHATSAPP_TOKEN', ''),
    metaWhatsappPhoneId: env('META_WHATSAPP_PHONE_ID', ''),
    // Names of pre-approved WhatsApp message templates (Meta Business).
    waTemplateConfirm: env('WA_TEMPLATE_CONFIRM', 'booking_confirmed'),
    waTemplateReminder: env('WA_TEMPLATE_REMINDER', 'booking_reminder'),
    waTemplateLang: env('WA_TEMPLATE_LANG', 'pt_PT'),
  },
  // Stripe Connect: the platform's secret key (sk_test_… / sk_live_…) and the
  // signing secret of its Connect webhook endpoint (POST /hooks/stripe).
  // Empty (or "unset", the Terraform placeholder) = online payments off.
  fiscal: {
    mode: env('INVOICEXPRESS_MODE', 'off'),
    apiKey: optional('INVOICEXPRESS_API_KEY'),
    ...fiscalSequences(),
    zeroTax: Number(env('INVOICEXPRESS_ZERO_TAX_ID', '0')),
    webhookSecret: optional('STRIPE_BILLING_WEBHOOK_SECRET'),
  },
  checkoutPaused: env('BILLING_CHECKOUT_PAUSED', 'false') === 'true',
  billingVatMode: optional('BILLING_VAT_MODE'),
  billingPortalConfig: optional('STRIPE_BILLING_PORTAL_CONFIGURATION'),
  billingEnabled: env('BILLING_ENABLED', 'false') === 'true',
  stripe: {
    secretKey: optional('STRIPE_SECRET_KEY'),
    webhookSecret: optional('STRIPE_WEBHOOK_SECRET'),
    apiBase: env('STRIPE_API_BASE', 'https://api.stripe.com'),
    timeoutMs: Number(env('STRIPE_TIMEOUT_MS', '15000')),
  },
  retentionMonths: Number(env('CUSTOMER_RETENTION_MONTHS', '24')),
  media: {
    // 'local' keeps files under MEDIA_DIR and serves them at /media (development,
    // tests); 's3' stores them in MEDIA_BUCKET, served by CloudFront at MEDIA_BASE_URL.
    storage: env('MEDIA_STORAGE', isProd ? 's3' : 'local') as 'local' | 's3',
    dir: env('MEDIA_DIR', 'data/media'),
    bucket: env('MEDIA_BUCKET', ''),
    region: env('AWS_REGION', 'eu-west-1'),
    // Where browsers load images from. Local: a path on the same host.
    baseUrl: env('MEDIA_BASE_URL', '/media').replace(/\/$/, ''),
    maxBytes: Number(env('MEDIA_MAX_BYTES', String(15 * 1024 * 1024))),
    maxPerTenant: Number(env('MEDIA_MAX_PER_TENANT', '60')),
  },
} as const;

export type Config = typeof config;
