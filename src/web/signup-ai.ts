// AI proposals while signing up, for the draft in the person's cookie. It is
// the editor's generation (src/ai: the same prompts, strict schema, checks and
// shared daily spend cap) with the draft as the owner of the job instead of a
// business: access is by the draft's cookie alone, limits are per draft and
// per visitor address, and a result belongs to the state of the draft it was
// made from. Choosing one stores a small, re-checked pick in the draft; the
// preview and the business that gets created are built from that pick and the
// draft's own details by the same code (domain/signup.ts applyPick).
// Everything answers 404 while AI or the new themes are off.
import { html, type SafeHtml } from '../lib/html.ts';
import { config } from '../config.ts';
import { HttpError, checkSameOrigin, jsonReply, readBody, redirect, type Ctx, type Reply } from '../http/core.ts';
import { enforceRateLimit } from '../http/guards.ts';
import { aiAvailable } from '../ai/provider.ts';
import { AiRefused, cancelDraftJob, createDraftJob, getDraftJob, latestDraftJob, type AiJob } from '../ai/jobs.ts';
import { SIGNUP_COOKIE, chooseAiPick, draftInputsHash, findDraft, pickOf, type AiPick, type Draft } from '../domain/signup.ts';
import { REFUSED, view } from './admin/ai.ts';
import { tr } from './admin/layout.ts';

/** Whether sign-up offers AI proposals: the new themes are on, and AI is switched on with a provider behind it. */
export const signupAiOn = (): boolean => config.siteFamiliesEnabled && aiAvailable();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The draft in the cookie, once it has what the proposals are made from (its business, services and team). */
async function draftOf(ctx: Ctx): Promise<Draft> {
  if (!signupAiOn()) throw new HttpError(404, 'Not found');
  const d = await findDraft(ctx.cookies[SIGNUP_COOKIE]);
  if (!d?.data.business || !d.data.services?.length || !d.data.team || d.step < 3) throw new HttpError(404, 'Not found');
  return d;
}

/** A job of this draft; any other draft's job, or a business's, is simply not found. */
async function jobOf(ctx: Ctx, d: Draft): Promise<AiJob> {
  const id = ctx.params.id;
  const j = UUID.test(id) ? await getDraftJob(d.id, id) : null;
  if (!j) throw new HttpError(404, 'Not found');
  return j;
}

const viewOf = (ctx: Ctx, d: Draft, j: AiJob): Record<string, unknown> => ({ ...view(ctx, j), stale: j.status === 'done' && j.base_draft !== draftInputsHash(d) });

export async function aiSignupGenerate(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const d = await draftOf(ctx);
  await enforceRateLimit(`signup-ai:${ctx.ip}`, 10, 60);
  const body = await readBody(ctx);
  const requestId = String(body.request_id ?? '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) throw new HttpError(400, 'Bad request id');
  // What the person asks for here, or else the introduction they wrote in the first step.
  const request = (String(body.request ?? '').trim() || d.data.brief || '').slice(0, 300);
  try {
    const job = await createDraftJob(d, ctx.ip, { request }, requestId, draftInputsHash(d));
    return jsonReply(viewOf(ctx, d, job), 202, { 'cache-control': 'no-store' });
  } catch (err) {
    if (err instanceof AiRefused) return jsonReply({ status: 'refused', message: tr(ctx.locale, ...REFUSED[err.code]) }, err.code === 'disabled' ? 404 : 429);
    throw err;
  }
}

export async function aiSignupJob(ctx: Ctx): Promise<Reply> {
  const d = await draftOf(ctx);
  return jsonReply(viewOf(ctx, d, await jobOf(ctx, d)), 200, { 'cache-control': 'no-store' });
}

export async function aiSignupCancel(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const d = await draftOf(ctx);
  const j = await jobOf(ctx, d);
  await cancelDraftJob(d.id, j.id);
  return jsonReply(viewOf(ctx, d, (await getDraftJob(d.id, j.id))!), 200, { 'cache-control': 'no-store' });
}

/** The pick of a finished, still current proposal of this draft, or null. */
async function currentPick(d: Draft, jobId: string | null, n: string | null): Promise<AiPick | null> {
  if (!jobId || !UUID.test(jobId)) return null;
  const j = await getDraftJob(d.id, jobId);
  if (!j || j.status !== 'done' || j.kind !== 'generate') return null;
  const proposal = j.result?.proposals?.[Number.parseInt(n ?? '0', 10) || 0];
  return proposal ? pickOf(proposal.fields.site) : null;
}

/**
 * For the preview: the proposal as a pick, if it belongs to this draft, and whether it is obsolete (made from other
 * details than the draft has now). An obsolete one still previews, with today's details, and says so.
 */
export async function aiPickFor(d: Draft, jobId: string | null, n: string | null): Promise<{ pick: AiPick; stale: boolean } | null> {
  const pick = await currentPick(d, jobId, n);
  if (!pick) return null;
  const j = (await getDraftJob(d.id, jobId!))!;
  return { pick, stale: j.base_draft !== draftInputsHash(d) };
}

/** POST …/escolher: the proposal becomes the draft's design and words, and the person moves on to the checklist. */
export async function aiSignupChoose(ctx: Ctx): Promise<Reply> {
  checkSameOrigin(ctx);
  const d = await draftOf(ctx);
  const j = await jobOf(ctx, d);
  const body = await readBody(ctx);
  if (j.status !== 'done') throw new HttpError(404, 'Not found');
  const pick = await currentPick(d, j.id, String(body.n ?? '0'));
  if (!pick) throw new HttpError(400, tr(ctx.locale, 'Escolha uma das propostas apresentadas.', 'Choose one of the proposals shown.'));
  // Checked against the draft as it is when this is saved, under one lock: made from other details (a service, a photo,
  // the introduction changed meanwhile) means it is not used.
  const outcome = await chooseAiPick(d.id, j.base_draft, pick);
  if (outcome === 'gone') throw new HttpError(404, 'Not found');
  return redirect(outcome === 'stale' ? '/criar/3?ia=desatualizado' : '/criar/4', 303);
}

/** The AI part of the proposals step: a request box, and the latest result if there is one. */
export async function aiSection(ctx: Ctx, d: Draft): Promise<SafeHtml | ''> {
  if (!signupAiOn()) return '';
  const l = ctx.locale;
  const latest = await latestDraftJob(d.id);
  const note = ctx.query.get('ia') === 'desatualizado'
    ? html`<p class="mc-notice" role="alert">${tr(l, 'Alterou os seus dados depois de pedir estas propostas, por isso já não servem. Peça de novo.', 'You changed your details after asking for these proposals, so they no longer fit. Ask again.')}</p>` : '';
  return html`<section class="mc-panel ai-signup" data-ai-signup ${latest ? html`data-job="${latest.id}"` : ''} aria-labelledby="ai-signup-h"
  data-choose="${tr(l, 'Escolher esta', 'Choose this one')}" data-big="${tr(l, 'Ver em grande', 'See it full size')}" data-en="${tr(l, 'Ver em inglês', 'See it in English')}" data-pt="${tr(l, 'Ver em português', 'See it in Portuguese')}"
  data-cancel="${tr(l, 'Cancelar', 'Cancel')}" data-failed="${tr(l, 'A IA não está a responder. Pode escolher uma das propostas acima.', 'The AI is not responding. You can choose one of the proposals above.')}"
  data-stale="${tr(l, 'Alterou os seus dados depois de pedir estas propostas, por isso já não servem. Peça de novo.', 'You changed your details after asking for these proposals, so they no longer fit. Ask again.')}"
  data-proposal="${tr(l, 'Proposta da IA', 'AI proposal')}">
  <h2 id="ai-signup-h" class="mc-h3">${tr(l, 'Quer propostas feitas à medida com IA?', 'Want proposals made for you with AI?')}</h2>
  <p class="mc-hint">${tr(l, 'Opcional. As propostas acima já são suas: isto acrescenta mais três, com textos escritos para o seu negócio. Nada é publicado sem a sua escolha.', 'Optional. The proposals above are already yours: this adds three more, with texts written for your business. Nothing is published without your choice.')}</p>
  ${note}
  <form class="ai-signup-form" method="post" action="/criar/ia/gerar">
    <label>${tr(l, 'Descreva o estilo que procura (opcional)', 'Describe the style you want (optional)')}
      <textarea name="request" rows="2" maxlength="300">${d.data.brief ?? ''}</textarea></label>
    <button class="mc-btn mc-btn-secondary" type="submit">${tr(l, 'Criar propostas com IA', 'Create proposals with AI')}</button>
  </form>
  <p class="ai-signup-status" role="status" aria-live="polite" hidden></p>
  <ol class="proposals ai-signup-result" hidden></ol>
  <p class="mc-hint">${tr(l, 'A IA usa os dados do negócio, os nomes dos serviços, as descrições das fotografias e o texto que escrever aqui. Os campos de contacto, morada e preços e os ficheiros das fotografias ficam de fora.', 'The AI uses business details, service names, photo descriptions and the text you enter here. We exclude contact, address and price fields and the photo files.')}</p>
</section>`;
}
