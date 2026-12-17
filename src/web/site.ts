import { bookingsPaused } from '../domain/booking-access.ts';
import { sql } from '../db.ts';
import { config } from '../config.ts';
import { html, paragraphs } from '../lib/html.ts';
import { mediaIndex } from '../domain/media.ts';
import { inTown, t, tb, loc } from '../lib/i18n.ts';
import { HttpError, htmlReply, type Ctx, type Reply } from '../http/core.ts';
import { listServices, listStaff, nextOpenings } from '../domain/bookings.ts';
import type { Tenant } from '../domain/tenants.ts';
import { draftVersion, findPage, siteOf, slugProblem, withVersion } from '../domain/sites.ts';
import { DIRECTIONS, DIRECTION_INFO, LEGACY_THEME, PALETTES, directionOf, fontPairFor, type Direction } from '../domain/design.ts';
import { getJob } from '../ai/jobs.ts';
import { loadSession } from '../http/guards.ts';
import { familyTheme, isFamily, type FamilyDesign } from '../domain/families.ts';
import { switchFamily } from '../domain/site-edit.ts';
import { displayPhone, sitePage } from './layout.ts';
import { businessJsonLd } from './seo.ts';
import { needsOpenings, photos, renderPage } from './sections.ts';

/**
 * ?preview=1 from a signed-in user of this studio shows the draft instead of
 * the published site; &theme=<theme> shows it in another theme without saving
 * anything (the editor's theme cards link there). Anyone else gets the
 * published site.
 */
export async function previewTenant(ctx: Ctx): Promise<Tenant | null> {
  if (ctx.query.get('preview') !== '1' || !ctx.tenant) return null;
  if (!(await loadSession(ctx))) return null;
  const draft = await draftVersion(ctx.tenant.id);
  const theme = ctx.query.get('theme');
  const base = draft ? withVersion(ctx.tenant, draft) : null;
  // &ai=<job>&n=<proposal>: an AI result of this business, before the owner applies it (nothing saved).
  const aiId = ctx.query.get('ai');
  if (aiId && /^[0-9a-f-]{36}$/.test(aiId)) {
    const job = await getJob(ctx.tenant.id, aiId);
    const n = Number.parseInt(ctx.query.get('n') ?? '0', 10) || 0;
    const f = job?.status === 'done' ? (job.kind === 'generate' ? job.result?.proposals?.[n]?.fields : job.result?.fields) : null;
    if (f) return { ...(base ?? ctx.tenant), theme: f.theme, site: f.site as unknown as Record<string, unknown> };
  }
  // &family=<theme> shows the draft in that theme without saving (the editor's «Experimentar»).
  const family = ctx.query.get('family');
  if (config.siteFamiliesEnabled && isFamily(family)) {
    const t = base ?? ctx.tenant;
    const site = switchFamily(siteOf(t), family, { scheme: ctx.query.get('scheme') ?? undefined, fontPair: ctx.query.get('fonts') ?? undefined });
    return { ...t, theme: { ...t.theme, ...familyTheme(site.design as FamilyDesign) }, site: site as unknown as Record<string, unknown> };
  }
  // No draft: the preview (and the editor's frame) shows the published version.
  if (!theme || !((DIRECTIONS as readonly string[]).includes(theme) || theme in LEGACY_THEME)) return base ?? ctx.tenant;
  const t = base ?? ctx.tenant;
  const site = siteOf(t);
  const direction = directionOf(theme);
  return { ...t, site: { ...site, design: { ...site.design, direction, font: fontPairFor(direction, site.design.font) } } as unknown as Record<string, unknown> };
}

/**
 * Development only: ?_dir=<direction> shows any business in another direction
 * with that direction's own first palette and font, so every direction can be
 * reviewed with the same content (npm run shots). Ignored in production.
 */
export function devDirection(ctx: Ctx, t: Tenant): Tenant {
  const asked = ctx.query.get('_dir');
  if (config.isProd || !asked || !(DIRECTIONS as readonly string[]).includes(asked)) return t;
  const direction = asked as Direction;
  const info = DIRECTION_INFO[direction];
  const pal = PALETTES[ctx.query.get('_pal') ?? ''] ?? PALETTES[info.palettes[0]];
  const site = siteOf(t);
  const font = fontPairFor(direction, ctx.query.get('_font') ?? info.fonts[0]);
  return {
    ...t,
    theme: { ...t.theme, ink: pal.ink, paper: pal.paper, accent: pal.accent, soft: pal.soft },
    site: { ...site, design: { direction, palette: info.palettes[0], font } } as unknown as Record<string, unknown>,
  };
}

/**
 * Development only: ?_fam=<family> shows any business in a design family
 * (optionally &_sch=<palette>&_fp=<font pair>&_acc=<hex without #>), with its
 * own content, so every family can be reviewed on the same business. Ignored
 * in production.
 */
export function devFamily(ctx: Ctx, t: Tenant): Tenant {
  const asked = ctx.query.get('_fam');
  if (config.isProd || !isFamily(asked)) return t;
  const acc = ctx.query.get('_acc');
  const site = switchFamily(siteOf(t), asked, {
    scheme: ctx.query.get('_sch') ?? undefined, fontPair: ctx.query.get('_fp') ?? undefined,
    ...(acc && /^[0-9a-f]{6}$/i.test(acc) ? { accent: `#${acc.toLowerCase()}` } : {}),
  });
  return { ...t, theme: { ...t.theme, ...familyTheme(site.design as FamilyDesign) }, site: site as unknown as Record<string, unknown> };
}

/** Studio opening hours per weekday: the union of all therapists' shifts. */
export async function studioHours(tenantId: string): Promise<Map<number, { start: number; end: number }>> {
  const rows = await sql<{ weekday: number; start_min: number; end_min: number }[]>`
    select w.weekday, min(w.start_min)::int as start_min, max(w.end_min)::int as end_min
    from working_hours w join staff s on s.id = w.staff_id
    where w.tenant_id = ${tenantId} and s.active
    group by w.weekday order by w.weekday`;
  return new Map(rows.map((r) => [r.weekday, { start: r.start_min, end: r.end_min }]));
}

/** A page of the business's site: the home page, or one it added (/<address>). */
async function sitePageFor(ctx: Ctx, slug: string): Promise<Reply> {
  const preview = await previewTenant(ctx);
  if (preview) ctx.tenant = preview;
  // The editor frames the draft (same origin only) and talks to it; never the published site.
  const editing = !!preview && ctx.query.get('edit') === '1';
  if (editing) ctx.frameSameOrigin = true;
  const tenant = ctx.tenant!;
  const site = siteOf(tenant);
  const page = findPage(site, slug);
  if (!page) throw new HttpError(404, ctx.locale === 'en' ? 'This page doesn’t exist.' : 'Esta página não existe.');
  const l = ctx.locale;
  const [services, staff, hours, media, paused] = await Promise.all([listServices(tenant.id), listStaff(tenant.id), studioHours(tenant.id), mediaIndex(tenant.id), preview ? false : bookingsPaused(tenant.id)]);
  ctx.bookingsPaused = paused;
  const featured = services[0];
  const openings = !paused && featured && needsOpenings(page) ? await nextOpenings(tenant, featured.id, 6, 7) : [];
  const pics = photos(media);
  const { body, topBanners } = renderPage(page, { tenant, site, l, services, staff, hours, openings, pics, editing, paused });

  const hero = page.sections.find((x) => x.type === 'hero' && x.visible);
  const kind = tenant.business_type;
  const c = tenant.content;
  const tagline = (hero && loc(hero.data, 'headline', l)) || tenant.name;
  const intro = hero ? loc(hero.data, 'intro', l) : '';
  const pageTitle = loc(page as unknown as Record<string, unknown>, 'title', l);
  const where = c.city ? ` | ${tb(l, kind, 'biz.category')} ${inTown(c.city, l)}` : '';
  // A page without a hero still needs a main heading.
  const main = page.slug && !hero ? html`<header class="section page-head"><h1 class="page-title">${pageTitle}</h1></header>${body}` : body;

  // Revalidate HTML on every visit so reopening a site after publishing shows
  // its new contact visibility and availability. Versioned assets stay cached.
  return htmlReply(sitePage(ctx, {
    title: page.slug ? `${pageTitle} | ${tenant.name}` : `${tenant.name}${where}`,
    description: intro || tagline,
    body: main,
    bodyClass: page.slug ? 'page' : 'home',
    css: pics.css(),
    banner: paused ? html`<div class="preview-bar" role="status">${t(l,'book.err.paused')}</div>${topBanners}` : topBanners,
    preview: !!preview,
    editing,
    noindex: !!preview,
    seo: preview ? undefined : {
      path: page.slug ? `/${page.slug}` : '/',
      imageFile: typeof hero?.data.photo === 'string' ? hero.data.photo : null,
      jsonLd: page.slug ? undefined : await businessJsonLd(tenant, typeof hero?.data.photo === 'string' ? hero.data.photo : null),
    },
  }), 200, { 'cache-control': preview ? 'private, no-store' : 'private, no-cache' });
}

export function homePage(ctx: Ctx): Promise<Reply> {
  return sitePageFor(ctx, '');
}

/** A page the business added, at /<address>. Unknown addresses are a 404. */
export function customPage(ctx: Ctx): Promise<Reply> {
  const slug = ctx.params.page;
  if (!slug || slugProblem(slug)) throw new HttpError(404, ctx.locale === 'en' ? 'This page doesn’t exist.' : 'Esta página não existe.');
  return sitePageFor(ctx, slug);
}

export function privacyPage(ctx: Ctx): Reply {
  const tenant = ctx.tenant!;
  const c = tenant.content;
  const l = ctx.locale;
  const controller = c.legal_name || tenant.name;
  const body = l === 'en' ? html`
<article class="section prose">
  <h1>Privacy</h1>
  <p>${controller}${c.nif ? html` (NIF ${c.nif})` : ''} is responsible for the personal data you give us when booking.</p>
  <h2>What we keep and why</h2>
  <p>Your name, mobile number, email and any note you write, so that we can manage your appointment, confirm it and remind you. If your note includes health details (such as injuries or pregnancy), we use them only to prepare your appointment, with the consent you give when booking. Online payments are handled by Stripe (Stripe Payments Europe, Ltd.), on Stripe’s own secure page; we never see your card or bank details.</p>
  <h2>How long</h2>
  <p>We keep booking records while you are a client. Contact details of people who haven't booked for 24 months are deleted automatically.</p>
  <h2>Your rights</h2>
  <p>You can ask to see, correct or delete your data at any time${c.email ? html` by writing to <a href="mailto:${c.email}">${c.email}</a>` : c.phone ? html` by calling <a href="tel:${c.phone.replace(/\s/g, '')}">${displayPhone(c.phone)}</a>` : ''}. You can also complain to the Comissão Nacional de Proteção de Dados (cnpd.pt).</p>
  <p>Our website is run by ${config.platformName}, which processes this data on our behalf and stores it in the European Union.</p>
</article>` : html`
<article class="section prose">
  <h1>Privacidade</h1>
  <p>${controller}${c.nif ? html` (NIF ${c.nif})` : ''} é responsável pelos dados pessoais que nos dá ao fazer uma marcação.</p>
  <h2>Que dados guardamos e porquê</h2>
  <p>O seu nome, telemóvel, email e as notas que escrever, para gerir a sua marcação, confirmá-la e enviar-lhe um lembrete. Se a nota incluir informações de saúde (como lesões ou gravidez), usamo-las apenas para preparar o seu atendimento, com o consentimento que dá ao marcar. Os pagamentos online são tratados pela Stripe (Stripe Payments Europe, Ltd.), numa página segura da própria Stripe; nunca vemos o seu cartão ou dados bancários.</p>
  <h2>Durante quanto tempo</h2>
  <p>Guardamos o histórico de marcações enquanto for cliente. Os contactos de quem não marca há 24 meses são apagados automaticamente.</p>
  <h2>Os seus direitos</h2>
  <p>Pode pedir para consultar, corrigir ou apagar os seus dados a qualquer momento${c.email ? html`, escrevendo para <a href="mailto:${c.email}">${c.email}</a>` : c.phone ? html`, ligando para <a href="tel:${c.phone.replace(/\s/g, '')}">${displayPhone(c.phone)}</a>` : ''}. Pode também apresentar reclamação à Comissão Nacional de Proteção de Dados (cnpd.pt).</p>
  <p>O nosso site é gerido por ${config.platformName}, que trata estes dados em nosso nome e os guarda na União Europeia.</p>
</article>`;
  return htmlReply(sitePage(ctx, { title: `${l === 'en' ? 'Privacy' : 'Privacidade'} | ${tenant.name}`, body, seo: { path: '/privacidade' } }));
}

export function policyPage(ctx: Ctx): Reply {
  const tenant = ctx.tenant!;
  const l = ctx.locale;
  const custom = loc(tenant.content as Record<string, unknown>, 'policy', l);
  const h = tenant.cancel_window_hours;
  const fallback = l === 'en'
    ? `You can cancel or change your booking free of charge up to ${h} hours before it starts, using the link in your confirmation message. ${tenant.payment_mode === 'deposit' ? `If you cancel in time, your deposit is refunded automatically to the payment method you used. Later cancellations and no-shows keep the deposit.` : tenant.payment_mode === 'full' ? `If you cancel in time, what you paid is refunded automatically to the payment method you used. Later cancellations and no-shows aren’t refunded.` : ''}`
    : `Pode cancelar ou alterar a sua marcação sem custos até ${h} horas antes, pelo link da mensagem de confirmação. ${tenant.payment_mode === 'deposit' ? `Se cancelar dentro do prazo, o sinal é devolvido automaticamente pelo meio de pagamento que usou. Cancelamentos fora do prazo e faltas não têm devolução do sinal.` : tenant.payment_mode === 'full' ? `Se cancelar dentro do prazo, o valor pago é devolvido automaticamente pelo meio de pagamento que usou. Cancelamentos fora do prazo e faltas não têm devolução.` : ''}`;
  const body = html`<article class="section prose">
    <h1>${t(l, 'footer.policy')}</h1>
    ${paragraphs(custom || fallback)}
  </article>`;
  return htmlReply(sitePage(ctx, { title: `${t(l, 'footer.policy')} | ${tenant.name}`, body, seo: { path: '/cancelamentos' } }));
}
