import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { config } from '../config.ts';
import { sql } from '../db.ts';
import { createToken, emailResumeLink, emailSignInLinks, findDraft, googleDraft, isProved, resumeChoices, SIGNUP_COOKIE } from '../domain/signup.ts';
import { tenantBaseUrl } from '../domain/tenants.ts';
import { checkSameOrigin, cookie, isSecureRequest, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { enforceRateLimit, rateLimit } from '../http/guards.ts';
import { burnPasswordCheck, decryptJson, encryptJson, randomToken, verifyPassword } from '../lib/crypto.ts';
import { log } from '../lib/log.ts';
import { html } from '../lib/html.ts';
import { tr } from './admin/layout.ts';
import { platformPage } from './signup.ts';

const enabled = () => !!(config.googleClientId && config.googleClientSecret);
type Intent = 'signup' | 'login';
type Flow = { state: string; nonce: string; verifier: string; expires: number; uri: string; intent: Intent; brief: string };
const keySet = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const flowCookie = (ctx: Ctx) => isSecureRequest(ctx.req) ? '__Host-mm-google' : 'mm-google';
const callback = (ctx: Ctx) => (config.platformDomain === 'localhost' ? 'http://' + ctx.host + ':' + config.port : 'https://' + ctx.host) + '/entrar/google/callback';

export function googleButton(ctx: Ctx, intent: Intent, brief = '') {
  if (!enabled()) return html``;
  return html`<form class="google-entry" method="post" action="/entrar/google">
    <input type="hidden" name="intent" value="${intent}"><input type="hidden" name="brief" value="${brief}">
    <button class="mc-btn mc-btn-secondary" type="submit"><img src="/static/img/google-signin.png" width="20" height="20" alt="">${tr(ctx.locale,'Continuar com Google','Continue with Google')}</button>
    <span>${tr(ctx.locale,'ou','or')}</span></form>`;
}

async function hasWork(ctx: Ctx) {
  const draft = await findDraft(ctx.cookies[SIGNUP_COOKIE]);
  return draft && (isProved(draft) || draft.data.business);
}

export async function googleStart(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  if (!enabled()) return redirect('/entrar');
  await enforceRateLimit('google:' + ctx.ip, 30, 600);
  const body = await readBody(ctx);
  const intent = body.intent === 'signup' ? 'signup' : 'login';
  if (intent === 'signup' && await hasWork(ctx)) return redirect('/criar');
  const f: Flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), expires: Date.now()+600000,
    uri: callback(ctx), intent, brief: String(body.brief ?? '').slice(0,300) };
  const params = new URLSearchParams({ client_id: config.googleClientId, redirect_uri: f.uri, response_type: 'code',
    scope: 'openid email', prompt: 'select_account', state: f.state, nonce: f.nonce,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(f.verifier).digest('base64url') });
  return { status: 303, body: '', headers: { location: 'https://accounts.google.com/o/oauth2/v2/auth?' + params,
    'cache-control': 'no-store', 'set-cookie': cookie(flowCookie(ctx), encryptJson(f).toString('base64url'), { secure: isSecureRequest(ctx.req), maxAge: 600 }) } };
}

// Use Google only as fresh proof of control of a mailbox, never as a permanent email-to-sub mapping.
export async function googleEmail(token: string, nonce: string, keys: JWTVerifyGetKey = keySet) {
  const { payload: p } = await jwtVerify(token, keys, { algorithms: ['RS256'], issuer: ['https://accounts.google.com','accounts.google.com'],
    audience: config.googleClientId, requiredClaims: ['sub','exp','iat','nonce'], maxTokenAge: '10m', clockTolerance: 5 });
  if (p.nonce !== nonce || p.aud !== config.googleClientId || (p.azp !== undefined && p.azp !== config.googleClientId)
    || !p.sub || p.email_verified !== true || typeof p.email !== 'string' || p.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return null;
  const email = p.email.toLowerCase();
  return email.endsWith('@gmail.com') || (typeof p.hd === 'string' && p.hd.length > 0) ? email : null;
}

export async function googleCallback(ctx: Ctx): Promise<Reply> {
  const secure = isSecureRequest(ctx.req);
  const clear = cookie(flowCookie(ctx), '', { secure, maxAge: 0 });
  const fail = () => redirect('/entrar?erro=google', 303, { 'set-cookie': clear });
  if (!enabled()) return fail();
  let flow: Flow | null;
  let email: string | null;
  try {
    flow = decryptJson<Flow>(Buffer.from(ctx.cookies[flowCookie(ctx)] ?? '', 'base64url'));
    const code = ctx.query.get('code');
    if (!flow || !code || !flow.state || flow.state !== ctx.query.get('state') || flow.uri !== callback(ctx) || flow.expires <= Date.now()) return fail();
    const res = await fetch('https://oauth2.googleapis.com/token', { method:'POST', redirect:'error', signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, redirect_uri: flow.uri,
        grant_type:'authorization_code', code, code_verifier:flow.verifier }) });
    if (!res.ok) return fail();
    email = await googleEmail((await res.json() as { id_token: string }).id_token, flow.nonce);
  } catch { return fail(); }
  if (!email) return fail();
  if (flow.intent === 'signup') {
    if (await hasWork(ctx)) return redirect('/criar',303,{'set-cookie':clear});
    await enforceRateLimit('signup-new:' + ctx.ip, 20, 3600);
    const token = await googleDraft(ctx.ip, email, flow.brief, ctx.locale, false);
    return afterSignupProof(ctx, email, token, clear);
  }
  return enter(ctx, email, undefined, clear);
}

export function signInPage(ctx: Ctx, sent = false, invalid = false, email = ''): Reply {
  const l = ctx.locale;
  const password = invalid || ctx.query.get('modo') === 'password';
  const label = tr(l,'Entrar no painel','Sign in to your dashboard');
  return platformPage(ctx, { title: label, wizard:true, scripts: ['/static/js/access.js'], noindex:true, nav:html``, status:invalid ? 401 : 200,
    body:html`<section class="account-entry">
      <h1 class="mc-h1">${sent ? tr(l,'Veja o seu email','Check your inbox') : label}</h1>
      ${sent ? html`<p>${tr(l,'Se tiver um negócio ou um rascunho associado a este email, vai receber os links de acesso. Cada link para o painel é válido durante 30 minutos e só pode ser usado uma vez.','If this email is linked to a business or a draft, you’ll receive the access links. Each dashboard link works once and expires in 30 minutes.')}</p>
        <a href="/entrar">${tr(l,'Voltar a entrar','Back to sign in')}</a>` : html`
      ${ctx.query.get('erro') === 'google' ? html`<p role="alert">${tr(l,'Não foi possível confirmar a conta Google. Tente outra vez ou use o email.','We couldn’t verify your Google account. Try again or use email.')}</p>` : ''}
      ${googleButton(ctx,'login')}
      <form class="form" method="post" action="/entrar">
        ${invalid ? html`<p role="alert" class="flash flash-error">${tr(l,'Não foi possível entrar. Verifique os dados ou peça um link por email.','Couldn’t sign in. Check your details or request an email link.')}</p>` : ''}
        <label>Email<input name="email" type="email" required maxlength="254" autocomplete="username" value="${email.slice(0,254)}"></label>
        <p class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></p>
        ${password ? html`<label>${tr(l,'Palavra-passe','Password')}<input type="password" name="password" required autocomplete="current-password" maxlength="200"></label>` :
          html`<p>${tr(l,'Receba por email um link para entrar no painel ou continuar um rascunho.','We’ll email you a link to open your dashboard or continue a draft.')}</p>`}
        <button class="mc-btn" type="submit">${password ? tr(l,'Entrar','Sign in') : tr(l,'Enviar link de acesso','Email me a sign-in link')}</button>
      </form>
      ${password ? html`<a href="/recuperar">${tr(l,'Esqueci-me da palavra-passe','Forgot password?')}</a>` : ''}
      <a href="${password ? '/entrar' : '/entrar?modo=password'}">${password ? tr(l,'Entrar com um link por email','Sign in with an email link') : tr(l,'Já tenho palavra-passe','Sign in with a password')}</a>`}
      <footer>${tr(l,'Ainda não tem site?', 'New to Marca-me?')} <a href="/criar">${tr(l,'Criar o meu site','Create my site')}</a></footer>
    </section>` });
}

export async function signInSubmit(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const body = await readBody(ctx);
  const email = String(body.email ?? '').trim().toLowerCase();
  const valid = !body.website && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (body.password !== undefined) {
    const password = String(body.password);
    if (!valid || !password || password.length > 200) return signInPage(ctx,false,true, email.slice(0,254));
    await enforceRateLimit('login-ip:' + ctx.ip,20,900);
    await enforceRateLimit('platform-login:' + email,8,900);
    return enter(ctx,email,password);
  }
  if (valid && await rateLimit('entrar-ip:' + ctx.ip,10,3600) && await rateLimit('entrar:' + email,3,3600)) {
    // Keep provider latency and whether a mailbox has matches out of the response.
    void emailSignInLinks(email, ctx.locale).catch(() => log.error('sign-in email dispatch failed'));
  }
  return signInPage(ctx,true);
}

function businesses(email: string, limit: number) {
  return sql<{id:string;tenant_id:string;slug:string;name:string;password_hash:string;password_set:boolean}[]>`
    select u.id,u.tenant_id,t.slug,t.name,u.password_hash,u.password_set from users u join tenants t on t.id=u.tenant_id
    where lower(u.email)=${email} and t.status <> 'suspended' order by t.name limit ${limit}`;
}

async function enter(ctx: Ctx, email: string, password?: string, clear?: string): Promise<Reply> {
  const l = ctx.locale;
  const users = await businesses(email, 50);
  let allowed = [...users];
  if (password) {
    // Check credentials per business, sequentially to bound scrypt memory. Larger
    // portfolios use Google or mailbox proof. A throttled business must not
    // lock someone out of another. Always offer mailbox access below.
    const candidates = users.filter(u => u.password_set);
    allowed = [];
    if (!candidates.length || candidates.length > 5 || users.length === 50) {
      await burnPasswordCheck(password);
    } else {
      for (const user of candidates) {
        if (!await rateLimit('login:' + user.tenant_id + ':' + email,8,900)) continue;
        if (await verifyPassword(password,user.password_hash)) allowed.push(user);
      }
    }
  }
  const links = await dashboardLinks(allowed, password !== undefined);
  if (password && !links.length) return signInPage(ctx, false, true, email);
  // A tenant password cannot prove mailbox ownership. Only Google can surface drafts here.
  const drafts = password === undefined ? await resumeChoices(email,l) : [];
  const title = links.length ? tr(l,'Boas-vindas','Welcome back') : drafts.length
    ? tr(l,'Continue o seu site','Continue your website') : tr(l,'Ainda não há nenhum negócio','No business found');
  return platformPage(ctx,{title,wizard:true,noindex:true,languageSwitch:html``,nav:html``,
    headers:{'referrer-policy':'no-referrer',...(clear ? {'set-cookie':clear} : {})},
    body:html`<section class="${(links.length || drafts.length) ? 'account-entry business-picker' : 'account-entry'}"><h1 class="mc-h1">${title}</h1>
    ${links.length ? html`<p>${links.length === 1 ? tr(l,'Abra o painel do seu negócio.','Open your business dashboard.') : tr(l,'Escolha o negócio que quer abrir.','Choose a business to open.')}</p>
    <div class="business-list">${links}</div>` : drafts.length ? '' : html`<p>${tr(l,'Ainda não publicou um site com este email. Se tem um rascunho, use o link que recebeu por email.','There’s no published site for this email yet. To resume a draft, use the link in your inbox.')}</p><a class="mc-btn" href="/criar">${tr(l,'Criar o meu site','Create my site')}</a>`}
    ${drafts.length ? html`<div class="business-list">
      ${drafts.map(d => html`<a class="mc-btn mc-btn-secondary" href="${d.url}">${tr(l,'Continuar','Resume')} · ${d.name}</a>`)}
      ${!links.length ? html`<a href="/criar">${tr(l,'Criar outro site','Create another site')}</a>` : ''}
    </div>` : ''}
    <a class="switch-account" href="/entrar">${password
      ? tr(l,'Usar outra conta ou pedir um link por email','Switch accounts or request an email link')
      : tr(l,'Usar outra conta','Use a different account')}</a></section>`});
}

async function dashboardLinks(users: Awaited<ReturnType<typeof businesses>>[number][], recheckPassword = false) {
  const links = await Promise.all(users.map(async u => {
    // A concurrent reset must also invalidate an in-flight platform password login.
    const token = recheckPassword ? await sql.begin(async tx => {
      const [same] = await tx`select id from users where id=${u.id} and tenant_id=${u.tenant_id}
        and password_set and password_hash=${u.password_hash} for no key update`;
      return same ? createToken(u.tenant_id, u.id, 'login', 120, tx) : null;
    }) : await createToken(u.tenant_id, u.id, 'login', 120);
    if (!token) return null;
    const base = tenantBaseUrl({slug:u.slug,primary_domain:null});
    const initial = ([...u.name.trim()][0] ?? '').toLocaleUpperCase('pt');
    return html`<a class="business-row" href="${base}/admin/entrar/${token}">
      <span class="business-mark" aria-hidden="true">${initial}</span>
      <span class="business-info"><strong>${u.name}</strong> <small>${new URL(base).host}</small></span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
    </a>`;
  }));
  return links.filter(link => link !== null);
}

// Only called immediately after a valid code or Google callback. An old resume
// link or a draft cookie must never be enough to mint a dashboard session.
export async function afterSignupProof(ctx: Ctx, email: string, token: string, clear?: string): Promise<Reply> {
  const l = ctx.locale;
  const users = await businesses(email, 50);
  const draftCookie = cookie(SIGNUP_COOKIE, token, { secure: isSecureRequest(ctx.req), maxAge: 7 * 86400 });
  const cookies = clear ? [clear, draftCookie] : draftCookie;
  if (!users.length) {
    await emailResumeLink(email, token, l);
    return redirect('/criar/2', 303, { 'set-cookie': cookies });
  }
  const title = tr(l,'Já tem acesso à Marca-me','You already have access to Marca-me');
  const page = platformPage(ctx, { title, wizard: true, noindex: true, nav: html``, languageSwitch: html``,
    // Preserve Origin on the same-site form POST without leaking a callback query.
    headers: { 'referrer-policy': 'origin' },
    body: html`<section class="account-entry business-picker">
      <h1 class="mc-h1">${title}</h1>
      <p>${tr(l,'Este email já tem acesso ao painel. Escolha um negócio ou crie outro site.','This email already has dashboard access. Choose a business or create another site.')}</p>
      <div class="business-list">${await dashboardLinks(users)}</div>
      <form method="post" action="/criar/1">
        <input type="hidden" name="action" value="another">
        <button class="mc-btn mc-btn-secondary" type="submit">${tr(l,'Criar outro site','Create another site')}</button>
      </form>
      <p>${tr(l,'Os seus sites existentes ficam como estão.','Your existing sites are unchanged.')}</p>
    </section>` });
  return { ...page, headers: { ...page.headers, 'set-cookie': cookies } };
}
