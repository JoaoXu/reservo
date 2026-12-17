// /recuperar on the platform host: "I forgot my password". Emails one link per
// business the address can sign in to; each opens that business's own
// /admin/palavra-passe/<token>, so a password never crosses businesses.
import { config } from '../config.ts';
import { sql } from '../db.ts';
import { emailAccount } from '../domain/notify.ts';
import { createToken } from '../domain/signup.ts';
import { tenantBaseUrl } from '../domain/tenants.ts';
import { checkSameOrigin, readBody, type Ctx, type Reply } from '../http/core.ts';
import { rateLimit } from '../http/guards.ts';
import { html } from '../lib/html.ts';
import type { Locale } from '../lib/i18n.ts';
import { log } from '../lib/log.ts';
import { tr } from './admin/layout.ts';
import { platformPage } from './signup.ts';

const LINK_MIN = 15;

export function recoveryPage(ctx: Ctx, sent = false): Reply {
  const l = ctx.locale;
  const title = sent ? tr(l, 'Veja o seu email', 'Check your inbox') : tr(l, 'Recuperar palavra-passe', 'Reset your password');
  return platformPage(ctx, { title, wizard: true, scripts: ['/static/js/access.js'], noindex: true, nav: html``,
    body: html`<section class="account-entry">
      <h1 class="mc-h1">${title}</h1>
      ${sent ? html`<p>${tr(l, `Se o email estiver associado a um negócio, vai receber um link para escolher uma nova palavra-passe. É válido durante ${LINK_MIN} minutos e só pode ser usado uma vez.`, `If this email belongs to a business, you’ll receive a link to choose a new password. It works once and expires in ${LINK_MIN} minutes.`)}</p>
        <p>${tr(l, 'Não chegou? Veja a pasta de spam ou tente mais tarde.', 'Nothing there? Check your spam folder or try again later.')}</p>` : html`
      <p>${tr(l, 'Escreva o email com que entra no painel. Se tiver mais do que um negócio, o email traz um link para cada um.', 'Enter the email you use to sign in. If you have more than one business, the email has a link for each.')}</p>
      <form class="form" method="post" action="/recuperar">
        <label>Email<input name="email" type="email" required maxlength="254" autocomplete="username"></label>
        <p class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></p>
        <button class="mc-btn" type="submit">${tr(l, 'Enviar link', 'Send link')}</button>
      </form>`}
      <a href="/entrar">${tr(l, 'Voltar a entrar', 'Back to sign in')}</a>
    </section>` });
}

/** The answer is always the same page: unknown, invalid and rate-limited addresses included. */
export async function recoverySubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const body = await readBody(ctx);
  const email = String(body.email ?? '').trim().toLowerCase();
  const valid = !body.website && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (valid && await rateLimit('recuperar-ip:' + ctx.ip, 10, 3600) && await rateLimit('recuperar:' + email, 3, 3600)) {
    // Not awaited: waiting for the email provider would show which addresses exist.
    void sendRecoveryLinks(email, ctx.locale).catch((err) => log.error('password recovery failed', { err }));
  }
  return recoveryPage(ctx, true);
}

async function sendRecoveryLinks(email: string, l: Locale): Promise<void> {
  const users = await sql<{ id: string; tenant_id: string; slug: string; name: string }[]>`
    select u.id, u.tenant_id, t.slug, t.name
    from users u join tenants t on t.id = u.tenant_id
    where lower(u.email) = ${email} and t.status <> 'suspended' order by t.name limit 50`;
  if (!users.length) return;
  const links: string[] = [];
  for (const u of users) links.push(`${u.name}: ${tenantBaseUrl({slug: u.slug, primary_domain: null})}/admin/palavra-passe/${await createToken(u.tenant_id, u.id, 'set_password', LINK_MIN * 60)}?lang=${l}`);
  await emailAccount({ id: users[0].tenant_id }, email, 'password_recovery',
    tr(l, `Escolher uma nova palavra-passe (${config.platformName})`, `Choose a new password (${config.platformName})`),
    [
      tr(l, `Para escolher uma nova palavra-passe, use o link do seu negócio (válido ${LINK_MIN} minutos, só uma vez):`, `To choose a new password, use the link for your business (valid for ${LINK_MIN} minutes, once only):`),
      '', ...links, '',
      tr(l, 'Se não pediu este email, pode ignorá-lo: a palavra-passe atual continua a funcionar.', 'If you didn’t ask for this email, you can ignore it: your current password still works.'),
    ].join('\n'));
}
