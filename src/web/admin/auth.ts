import { config } from '../../config.ts';
import { sql } from '../../db.ts';
import { html } from '../../lib/html.ts';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../../lib/crypto.ts';
import { HttpError, checkSameOrigin, htmlReply, readBody, redirect, type Ctx, type Handler, type Reply } from '../../http/core.ts';
import { checkCsrf, createSession, destroySession, rateLimit } from '../../http/guards.ts';
import { adminPage, csrfField, flashFrom, tr } from './layout.ts';
import { createToken, peekToken, platformBaseUrl, useToken } from '../../domain/signup.ts';
import { IMPERSONATE_MIN, founderEmailById } from '../../domain/ops.ts';
import { invalidateTenantCache } from '../../domain/tenants.ts';

/** Wraps an admin handler: requires a session and checks CSRF on POST. */
export function requireAdmin(h: Handler): Handler {
  return async (ctx) => {
    if (!ctx.session) return redirect(`/admin/login?next=${encodeURIComponent(ctx.path)}`);
    ctx.locale = ctx.session.locale;
    if (ctx.method === 'POST') {
      checkSameOrigin(ctx);
      checkCsrf(ctx, await readBody(ctx));
    }
    return h(ctx);
  };
}

export function requireOwner(h: Handler): Handler {
  return requireAdmin(async (ctx) => {
    if (ctx.session!.role !== 'owner') throw new HttpError(403, tr(ctx.locale, 'Só o responsável pode alterar isto.', 'Only the owner can change this.'));
    return h(ctx);
  });
}

function loginForm(ctx: Ctx, error = '', email = ''): Reply {
  const l = ctx.locale;
  const next = ctx.query.get('next') ?? '/admin';
  return htmlReply(adminPage(ctx, {
    title: tr(l, 'Entrar', 'Sign in'),
    body: html`<section class="login">
      <h1>${ctx.tenant!.name}</h1>
      <form method="post" action="/admin/login?next=${encodeURIComponent(next)}" class="form">
        ${error ? html`<p class="flash flash-error" role="alert">${error}</p>` : ''}
        <label>Email<input type="email" name="email" autocomplete="username" required value="${email}"></label>
        <label>${tr(l, 'Palavra-passe', 'Password')}<input type="password" name="password" autocomplete="current-password" required></label>
        <button class="btn" type="submit">${tr(l, 'Entrar', 'Sign in')}</button>
      </form>
      ${config.googleClientId && config.googleClientSecret ? html`<p><a class="btn" href="${platformBaseUrl()}/entrar?lang=${l}">${tr(l,'Entrar com Google na Marca-me','Use Google via Marca-me')}</a></p>` : ''}
      <p><a href="${platformBaseUrl()}/entrar?lang=${l}">${tr(l, 'Entrar com um link por email', 'Sign in with an email link')}</a></p>
    </section>`,
  }), error ? 401 : 200);
}

export function loginPage(ctx: Ctx): Reply {
  if (ctx.session) return redirect('/admin');
  return loginForm(ctx);
}

function linkExpired(ctx: Ctx): Reply {
  const l = ctx.locale;
  return htmlReply(adminPage(ctx, { title: tr(l, 'Link inválido', 'Invalid link'), body: html`<section class="login"><h1>${ctx.tenant!.name}</h1>
    <p>${tr(l, 'Este link já foi usado ou expirou.', 'This link was used already or has expired.')}</p>
    <p><a class="btn" href="/admin/login">${tr(l, 'Entrar com palavra-passe', 'Sign in with a password')}</a></p></section>` }), 404);
}

/**
 * /admin/entrar/<token>: the link right after sign-up, and a founder's "log
 * in as owner" from /ops, sign in at once (they were just shown to the person
 * using them). A link from an email first shows a button: email scanners open
 * links, and a single-use link must survive that.
 */
export async function tokenSignInPage(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  const purpose = await peekToken(ctx.params.token, ['login', 'magic', 'impersonate'], ctx.tenant!.id);
  if (!purpose) return linkExpired(ctx);
  if (purpose === 'login' || purpose === 'impersonate') return tokenSignIn(ctx);
  return htmlReply(adminPage(ctx, { title: tr(l, 'Entrar', 'Sign in'), body: html`<section class="login"><h1>${ctx.tenant!.name}</h1>
    <form method="post" action="/admin/entrar/${ctx.params.token}" class="form"><button class="btn" type="submit">${tr(l, 'Entrar no painel', 'Sign in to the dashboard')}</button></form></section>` }));
}

export async function tokenSignIn(ctx: Ctx): Promise<Reply> {
  if (ctx.method === 'POST') checkSameOrigin(ctx);
  const t = await useToken(ctx.params.token, ['login', 'magic', 'impersonate'], ctx.tenant!.id);
  if (!t) return linkExpired(ctx);
  if (t.purpose === 'impersonate') {
    const founder = t.founder_id ? await founderEmailById(t.founder_id) : null;
    if (!founder) return linkExpired(ctx);
    await sql`insert into audit_log (tenant_id, user_id, action, details)
              values (${t.tenant_id}, ${t.user_id}, 'ops.impersonate', ${sql.json({ founder, minutes: IMPERSONATE_MIN })})`;
    const setCookie = await createSession(ctx, t.user_id, t.tenant_id, { impersonatedBy: t.founder_id!, ttlSec: IMPERSONATE_MIN * 60 });
    return redirect('/admin', 303, { 'set-cookie': setCookie });
  }
  await sql`update users set last_login_at = now() where id = ${t.user_id}`;
  const setCookie = await createSession(ctx, t.user_id, t.tenant_id);
  return redirect(t.purpose === 'login' ? '/admin?ok=welcome' : '/admin', 303, { 'set-cookie': setCookie });
}

/** /admin/palavra-passe/<token>: an owner created without a password chooses one (assisted sign-up, or later). */
export async function setPasswordPage(ctx: Ctx, error = ''): Promise<Reply> {
  const l = ctx.locale;
  if (!(await peekToken(ctx.params.token, ['set_password'], ctx.tenant!.id))) return linkExpired(ctx);
  return htmlReply(adminPage(ctx, { title: tr(l, 'Escolher palavra-passe', 'Choose a password'), body: html`<section class="login"><h1>${ctx.tenant!.name}</h1>
    <form method="post" action="/admin/palavra-passe/${ctx.params.token}" class="form">
      ${error ? html`<p class="flash flash-error" role="alert">${error}</p>` : ''}
      <label>${tr(l, 'Nova palavra-passe (mín. 10 caracteres)', 'New password (at least 10 characters)')}<input type="password" name="next" autocomplete="new-password" minlength="10" required></label>
      <button class="btn" type="submit">${tr(l, 'Guardar e entrar', 'Save and sign in')}</button>
    </form></section>` }), error ? 422 : 200);
}

export async function setPasswordSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const l = ctx.locale;
  const next = String((await readBody(ctx)).next ?? '');
  if (next.length < 10 || next.length > 200) return setPasswordPage(ctx, tr(l, 'A palavra-passe precisa de pelo menos 10 caracteres.', 'The password needs at least 10 characters.'));
  const t = await useToken(ctx.params.token, ['set_password'], ctx.tenant!.id);
  if (!t) return linkExpired(ctx);
  await sql`update users set password_hash = ${await hashPassword(next)}, password_set = true, last_login_at = now() where id = ${t.user_id}`;
  await sql`delete from sessions where user_id = ${t.user_id}`;
  const setCookie = await createSession(ctx, t.user_id, t.tenant_id);
  return redirect('/admin?ok=password', 303, { 'set-cookie': setCookie });
}

/**
 * The owner accepts the current terms of service and data processing
 * agreement (dashboard notice). Only an outdated document gets a new version
 * and date, so an earlier acceptance of a current one keeps its date.
 */
export async function acceptLegal(ctx: Ctx): Promise<Reply> {
  const { DPA_VERSION, TERMS_VERSION } = await import('../../domain/legal.ts');
  if (ctx.session!.impersonatedBy) throw new HttpError(403, tr(ctx.locale, 'Só o responsável pode aceitar os termos e o acordo.', 'Only the owner can accept the terms and the agreement.'));
  const t = ctx.tenant!;
  await sql.begin(async (tx) => {
    const [before] = await tx<{ terms_version: string | null; dpa_version: string | null }[]>`
      select terms_version, dpa_version from tenants where id = ${t.id} for update`;
    if (before.terms_version !== TERMS_VERSION) {
      await tx`update tenants set terms_version = ${TERMS_VERSION}, terms_accepted_at = now(), updated_at = now() where id = ${t.id}`;
      await tx`insert into audit_log (tenant_id, user_id, action, details) values (${t.id}, ${ctx.session!.userId}, 'terms.accepted', ${tx.json({ version: TERMS_VERSION })})`;
    }
    if (before.dpa_version !== DPA_VERSION) {
      await tx`update tenants set dpa_version = ${DPA_VERSION}, dpa_accepted_at = now(), updated_at = now() where id = ${t.id}`;
      await tx`insert into audit_log (tenant_id, user_id, action, details) values (${t.id}, ${ctx.session!.userId}, 'dpa.accepted', ${tx.json({ version: DPA_VERSION })})`;
    }
  });
  invalidateTenantCache();
  return redirect('/admin');
}

/** Sends a new "confirm your email" link (from the dashboard's checklist). */
export async function resendVerification(ctx: Ctx): Promise<Reply> {
  const { emailAccount } = await import('../../domain/notify.ts');
  if (await rateLimit(`verify:${ctx.tenant!.id}`, 3, 3600)) {
    const link = `${platformBaseUrl()}/verificar/${await createToken(ctx.tenant!.id, ctx.session!.userId, 'verify', 30 * 86400)}`;
    await emailAccount(ctx.tenant!, ctx.session!.email, 'verify', `${ctx.tenant!.name}: confirme o seu email`,
      ['Confirme o seu email para o site aparecer no Google:', link].join('\n'));
  }
  return redirect('/admin?ok=sent');
}

export async function loginSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const l = ctx.locale;
  const body = await readBody(ctx);
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(body.password ?? '').slice(0, 200);
  const okIp = await rateLimit(`login-ip:${ctx.ip}`, 20, 900);
  const okAcct = await rateLimit(`login:${ctx.tenant!.id}:${email}`, 8, 900);
  if (!okIp || !okAcct) return loginForm(ctx, tr(l, 'Demasiadas tentativas. Tente daqui a 15 minutos.', 'Too many attempts. Try again in 15 minutes.'), email);

  const [user] = await sql<{ id: string; password_hash: string }[]>`
    select id, password_hash from users where tenant_id = ${ctx.tenant!.id} and lower(email) = ${email}`;
  const valid = user ? await verifyPassword(password, user.password_hash) : (await burnPasswordCheck(password), false);
  if (!user || !valid) return loginForm(ctx, tr(l, 'Email ou palavra-passe errados.', 'Wrong email or password.'), email);

  await sql`update users set last_login_at = now() where id = ${user.id}`;
  const setCookie = await createSession(ctx, user.id, ctx.tenant!.id);
  const next = ctx.query.get('next');
  return redirect(next && next.startsWith('/admin') ? next : '/admin', 303, { 'set-cookie': setCookie });
}

export async function logout(ctx: Ctx): Promise<Reply> {
  const setCookie = await destroySession(ctx);
  return redirect('/admin/login', 303, { 'set-cookie': setCookie });
}

export async function accountPage(ctx: Ctx, error = ''): Promise<Reply> {
  const l = ctx.locale;
  const s = ctx.session!;
  const [{ password_set }] = await sql<{ password_set: boolean }[]>`select password_set from users where id = ${s.userId}`;
  return htmlReply(adminPage(ctx, {
    title: tr(l, 'Conta', 'Account'),
    flash: error ? { kind: 'error', text: error } : flashFrom(ctx),
    body: html`<h1>${tr(l, 'Conta', 'Account')}</h1>
    <p>${s.name}, ${s.email}</p>
    <form method="post" action="/admin/account/language" class="form form-inline">${csrfField(ctx)}
      <label>${tr(l, 'Idioma do painel', 'Dashboard language')}
        <select name="locale"><option value="pt" ${l === 'pt' ? 'selected' : ''}>Português</option><option value="en" ${l === 'en' ? 'selected' : ''}>English</option></select></label>
      <button class="btn btn-quiet" type="submit">${tr(l, 'Guardar', 'Save')}</button>
    </form>
    ${s.impersonatedBy ? html`<p class="muted">${tr(l, 'A palavra-passe só pode ser mudada pelo próprio responsável.', 'Only the owner can change the password.')}</p>` : html`
    <h2>${password_set ? tr(l, 'Alterar palavra-passe', 'Change password') : tr(l, 'Escolher uma palavra-passe', 'Choose a password')}</h2>
    ${password_set ? '' : html`<p class="muted">${tr(l, 'A palavra-passe é opcional. Pode continuar a entrar por email.', 'A password is optional. You can keep signing in by email.')}</p>`}
    <form method="post" action="/admin/account/password" class="form">${csrfField(ctx)}
      ${password_set ? html`<label>${tr(l, 'Palavra-passe atual', 'Current password')}<input type="password" name="current" autocomplete="current-password" required></label>` : ''}
      <label>${tr(l, 'Nova palavra-passe (mín. 10 caracteres)', 'New password (at least 10 characters)')}<input type="password" name="next" autocomplete="new-password" minlength="10" required></label>
      <button class="btn" type="submit">${tr(l, 'Alterar palavra-passe', 'Change password')}</button>
    </form>`}`,
  }), error ? 422 : 200);
}

export async function changePassword(ctx: Ctx): Promise<Reply> {
  const l = ctx.locale;
  if (ctx.session!.impersonatedBy) throw new HttpError(403, tr(l, 'A palavra-passe só pode ser mudada pelo próprio responsável.', 'Only the owner can change the password.'));
  const body = await readBody(ctx);
  const current = String(body.current ?? '');
  const next = String(body.next ?? '');
  const [u] = await sql<{ password_hash: string; password_set: boolean }[]>`select password_hash, password_set from users where id = ${ctx.session!.userId}`;
  // Owners who came in through a link and never had a password don't need the current one.
  if (u.password_set && !(await verifyPassword(current, u.password_hash))) return accountPage(ctx, tr(l, 'A palavra-passe atual está errada.', 'The current password is wrong.'));
  if (next.length < 10 || next.length > 200) return accountPage(ctx, tr(l, 'A nova palavra-passe precisa de pelo menos 10 caracteres.', 'The new password needs at least 10 characters.'));
  await sql`update users set password_hash = ${await hashPassword(next)}, password_set = true where id = ${ctx.session!.userId}`;
  // Sign out every other device.
  await sql`delete from sessions where user_id = ${ctx.session!.userId} and csrf_token <> ${ctx.session!.csrf}`;
  return redirect('/admin/account?ok=password');
}

export async function changeLanguage(ctx: Ctx): Promise<Reply> {
  const body = await readBody(ctx);
  const locale = body.locale === 'en' ? 'en' : 'pt';
  await sql`update users set locale = ${locale} where id = ${ctx.session!.userId}`;
  return redirect('/admin/account?ok=saved');
}
