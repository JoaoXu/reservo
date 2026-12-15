// The owner's side of AI in the site editor: ask for three proposals, ask for
// a change, watch the job, look at a result in the canvas, apply it to the
// draft or leave it. Everything here answers 404 while AI is off
// (AI_SITE_GENERATION_ENABLED, default off), and nothing here publishes.
import { html, type SafeHtml } from '../../lib/html.ts';
import { HttpError, jsonReply, readBody, redirect, type Ctx, type Reply } from '../../http/core.ts';
import { enforceRateLimit } from '../../http/guards.ts';
import { FAMILY_INFO, FAMILY_PALETTES } from '../../domain/families.ts';
import { StaleDraftError } from '../../domain/sites.ts';
import { styleOps } from '../../ai/validate.ts';
import { aiAvailable } from '../../ai/provider.ts';
import { AiRefused, applyJob, cancelJob, createJob, getJob, type AiJob, type JobKind } from '../../ai/jobs.ts';
import { csrfField, tr } from './layout.ts';
import { draftExpect } from './site.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const on = (): void => { if (!aiAvailable()) throw new HttpError(404, 'Not found'); };

export const REFUSED: Record<string, [string, string]> = {
  limit: ['Chegou ao limite de pedidos à IA por hoje. Pode continuar a editar à mão; amanhã volta a estar disponível.', 'You have reached today’s limit of AI requests. You can keep editing by hand; it is available again tomorrow.'],
  budget: ['A IA está indisponível por hoje. Pode continuar a editar à mão.', 'AI is unavailable for today. You can keep editing by hand.'],
  disabled: ['A IA não está disponível.', 'AI is not available.'],
};
const FAILED: Record<string, [string, string]> = {
  stale: ['O rascunho mudou enquanto a IA trabalhava. Peça de novo.', 'The draft changed while the AI was working. Ask again.'],
  budget: ['A IA está indisponível por hoje. O seu site não foi alterado; pode continuar à mão.', 'AI is unavailable for today. Your site was not changed; you can carry on by hand.'],
  refused: ['A IA não pôde responder a este pedido. Tente descrevê-lo de outra forma.', 'The AI could not answer this request. Try describing it differently.'],
  timeout: ['A IA demorou demasiado. Tente de novo dentro de momentos.', 'The AI took too long. Try again in a moment.'],
  invalid: ['A resposta da IA não passou nas nossas verificações, por isso não foi usada. Tente de novo ou edite à mão.', 'The AI’s answer did not pass our checks, so it was not used. Try again or edit by hand.'],
};
const failedText = (l: 'pt' | 'en', code: string | null): string => {
  const m = FAILED[code ?? ''] ?? ['A IA não está a responder. O seu site não foi alterado; pode continuar à mão.', 'The AI is not responding. Your site was not changed; you can carry on by hand.'];
  return tr(l, m[0], m[1]);
};

/** What the page needs to know about a job. The proposals' site data stays on the server. */
export function view(ctx: Ctx, j: AiJob): Record<string, unknown> {
  const l = ctx.locale;
  const stages: Record<string, [string, string]> = {
    queued: ['Na fila…', 'Queued…'], analysing: ['A analisar o seu negócio…', 'Looking at your business…'],
    writing: [j.kind === 'generate' ? 'A criar as três propostas…' : 'A preparar a alteração…', j.kind === 'generate' ? 'Creating the three proposals…' : 'Preparing the change…'],
    finishing: ['A verificar o resultado…', 'Checking the result…'],
  };
  const out: Record<string, unknown> = { id: j.id, kind: j.kind, status: j.status, applied: !!j.applied_at };
  if (j.status === 'queued' || j.status === 'running') out.message = tr(l, ...(stages[j.stage] ?? stages.queued));
  if (j.status === 'failed') out.message = failedText(l, j.error_code);
  if (j.status === 'cancelled') out.message = tr(l, 'Pedido cancelado.', 'Request cancelled.');
  if (j.status === 'done' && j.result) {
    if (j.kind === 'generate') {
      out.proposals = (j.result.proposals ?? []).map((p, n) => ({ n, name: FAMILY_INFO[p.family][l === 'en' ? 'en' : 'pt'], palette: FAMILY_PALETTES[p.fields.site.design.scheme ?? '']?.[l === 'en' ? 'en' : 'pt'], why: l === 'en' ? p.why_en : p.why_pt }));
    } else {
      out.message = (l === 'en' ? j.result.reply_en : j.result.reply_pt) || tr(l, 'Alteração preparada.', 'Change prepared.');
      out.declined = j.result.declined ?? null;
      out.skipped = (j.result.ignored ?? []).length;
    }
  }
  return out;
}

async function start(ctx: Ctx, kind: JobKind): Promise<Reply> {
  on();
  const body = await readBody(ctx);
  await enforceRateLimit(`ai:${ctx.tenant!.id}`, 12, 60);
  const requestId = String(body.request_id ?? '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) throw new HttpError(400, 'Bad request id');
  const request = String(body.request ?? '').trim();
  if (kind === 'edit' && !request) throw new HttpError(400, tr(ctx.locale, 'Escreva o que quer mudar.', 'Write what you want to change.'));
  const selected = /^[a-z0-9-]{1,24}$/.test(String(body.selected ?? '')) ? String(body.selected) : null;
  if (kind === 'edit' && selected && styleOps(request)) {
    return jsonReply({ status: 'refused', message: tr(ctx.locale, 'Para mudar o estilo do site, abra Estilo. Este pedido não usou IA.', 'Open Style to change the whole site. This request did not use AI.') }, 400);
  }
  try {
    const job = await createJob(ctx.tenant!, kind, { request, selected, styleOnly: body.style_only === '1' }, requestId, ctx.session!.name, await draftExpect(ctx));
    return jsonReply(view(ctx, job), 202, { 'cache-control': 'no-store' });
  } catch (err) {
    if (err instanceof StaleDraftError) return jsonReply({ status: 'failed', message: failedText(ctx.locale, 'stale') }, 409);
    if (err instanceof AiRefused) return jsonReply({ status: 'refused', message: tr(ctx.locale, ...REFUSED[err.code]) }, err.code === 'disabled' ? 404 : 429);
    throw err;
  }
}
export const aiGenerate = (ctx: Ctx): Promise<Reply> => start(ctx, 'generate');
export const aiEdit = (ctx: Ctx): Promise<Reply> => start(ctx, 'edit');

async function jobOf(ctx: Ctx): Promise<AiJob> {
  on();
  const id = ctx.params.id;
  const j = UUID.test(id) ? await getJob(ctx.tenant!.id, id) : null;
  if (!j) throw new HttpError(404, 'Not found');
  return j;
}

export async function aiJob(ctx: Ctx): Promise<Reply> {
  return jsonReply(view(ctx, await jobOf(ctx)), 200, { 'cache-control': 'no-store' });
}

export async function aiCancel(ctx: Ctx): Promise<Reply> {
  const j = await jobOf(ctx);
  await cancelJob(ctx.tenant!.id, j.id);
  return jsonReply(view(ctx, (await getJob(ctx.tenant!.id, j.id))!), 200, { 'cache-control': 'no-store' });
}

/** POST …/apply: the chosen result goes into the draft, as one step that «Anular» takes back. Never published here. */
export async function aiApply(ctx: Ctx): Promise<Reply> {
  const j = await jobOf(ctx);
  const body = await readBody(ctx);
  const tab = j.kind === 'generate' ? 'style' : 'sections';
  try {
    const v = await applyJob(ctx.tenant!.id, j.id, Number.parseInt(String(body.n ?? '0'), 10) || 0, ctx.session!.name);
    return redirect(`/admin/site/editor?tab=${tab}&ok=${v ? 'ai_applied' : 'ai_gone'}`);
  } catch (err) {
    if (err instanceof StaleDraftError) return redirect(`/admin/site/editor?tab=${tab}&ok=stale`);
    throw err;
  }
}

/** The box in the editor. `kind` decides the wording; the script (js/editor-ai.js) does the asking and waiting. */
export function aiBox(ctx: Ctx, kind: JobKind): SafeHtml | '' {
  if (!aiAvailable()) return '';
  const l = ctx.locale;
  const gen = kind === 'generate';
  return html`<section class="ed-ai" data-ai="${kind}" aria-labelledby="ai-${kind}-h"
  data-view="${tr(l, 'Ver', 'View')}" data-use="${gen ? tr(l, 'Usar esta proposta', 'Use this proposal') : tr(l, 'Aplicar ao rascunho', 'Apply to the draft')}"
  data-discard="${tr(l, 'Não usar', 'Don’t use')}" data-cancel="${tr(l, 'Cancelar', 'Cancel')}" data-failed="${failedText(l, null)}">
  <h3 id="ai-${kind}-h" class="mc-label">${gen ? tr(l, 'Criar três propostas com IA', 'Create three proposals with AI') : tr(l, 'Pedir uma alteração à IA', 'Ask the AI for a change')}</h3>
  <form class="ed-ai-form" method="post" action="/admin/site/ai/${gen ? 'generate' : 'edit'}">${csrfField(ctx)}
    ${gen ? html`<input type="hidden" name="style_only" value="1">` : ''}
    <label class="mc-field"><span class="ed-ai-hint">${gen
      ? tr(l, 'Descreva o estilo que procura. Mantemos os seus textos, fotos e serviços.', 'Describe the style you want. Your text, photos and services stay the same.')
      : tr(l, 'Diga o que quer mudar. Com uma secção aberta, só essa secção muda.', 'Say what you want to change. With a section open, only that section changes.')}</span>
      <textarea name="request" rows="2" maxlength="600" ${gen ? '' : 'required'} placeholder="${gen ? tr(l, 'Ex.: elegante e calmo, com tons escuros', 'E.g. elegant and calm, in dark tones') : tr(l, 'Ex.: torna o título mais curto', 'E.g. make the headline shorter')}"></textarea></label>
    <button type="submit" class="mc-btn mc-btn-block">${gen ? tr(l, 'Criar propostas', 'Create proposals') : tr(l, 'Pedir', 'Ask')}</button>
  </form>
  <p class="ed-ai-status" role="status" aria-live="polite" hidden></p>
  <div class="ed-ai-result" hidden></div>
  <p class="mc-hint">${tr(l, 'A IA recebe o nome do negócio, os nomes dos serviços e os textos do site. Não recebe clientes, marcações, pagamentos nem preços. Nada é publicado sem a sua ordem.', 'The AI receives the business name, the names of the services and the site’s texts. It does not receive customers, bookings, payments or prices. Nothing is published without your say.')}</p>
</section>`;
}
