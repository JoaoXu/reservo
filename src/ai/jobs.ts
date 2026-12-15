// AI requests as background jobs. A request to the model can take longer than
// a web request may (the load balancer cuts at 60 s), so the page gets a job
// id at once and asks for its state. One job runs at a time in this process:
// it is claimed in a short transaction, the model is called outside any
// transaction (the pool is small), and the result is saved only if the job is
// still running, so a cancelled job's late answer is thrown away. A job whose
// process died is picked up again when its lease runs out (cron calls sweep).
//
// Logged per job: ids, model, token counts, duration, outcome. Never the
// owner's words, the business's texts or the key.
import { createHash } from 'node:crypto';
import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { tenantById, type Tenant } from '../domain/tenants.ts';
import { draftById, draftFields, draftInputsHash, type Draft } from '../domain/signup.ts';
import { PRESETS } from '../domain/presets.ts';
import { draftMedia } from '../domain/media.ts';
import type { FamilyDesign } from '../domain/families.ts';
import { SECTION_SPECS } from '../domain/sections.ts';
import { siteVariants } from '../domain/site-edit.ts';
import { draftToken, draftVersion, StaleDraftError, saveDraft, workingFields, type DraftToken, type SiteFields, type SiteVersion } from '../domain/sites.ts';
import { AiError, aiAvailable, aiProvider, estimateCostUsd, type AiErrorCode } from './provider.ts';
import { EDIT_SCHEMA, GENERATION_SCHEMA, type EditResult, type GenerationResult } from './schemas.ts';
import { editPrompt, generationPrompt } from './prompts.ts';
import { applyEdit, buildProposals, type EditScope, type Facts, type Proposal } from './validate.ts';

export type JobKind = 'generate' | 'edit';
export interface AiJob {
  id: string;
  /** A business's job, or (during sign-up) the draft's: exactly one is set while the job is open. */
  tenant_id: string | null; draft_id: string | null; kind: JobKind;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  stage: string; request_id: string;
  input: { request: string; selected: string | null; styleOnly?: boolean };
  base_draft: string; base_rev: number;
  result: { proposals?: Proposal[]; notes?: string[]; fields?: SiteFields; reply_pt?: string; reply_en?: string; declined?: string | null; ignored?: string[] } | null;
  error_code: string | null; attempts: number; model: string;
  input_tokens: number; output_tokens: number; cost_usd: string; reserved_usd: string;
  /** Which run of the job this process holds (see claimNext). */
  claim: string | null;
  created_at: Date; applied_at: Date | null;
}
/** Why a request was not accepted: AI is off, today's limit for this business, or the platform's daily budget. */
export class AiRefused extends Error {
  readonly code: 'disabled' | 'limit' | 'budget';
  constructor(code: 'disabled' | 'limit' | 'budget') { super(code); this.code = code; }
}

const LEASE = '3 minutes';

/**
 * What counts against today's cap: what jobs spent in the last 24 hours
 * (a job still open counts whenever it started), and every reservation not
 * yet settled: of any open job however old, and of a finished job for 24 hours
 * after it finished (its process may have died mid-call, and that call may
 * have been billed). A reservation is only ever released by settling its own
 * call, never by a requeue, a takeover or finishing the job.
 */
const spentToday = (q: Tx) => q`select (
  coalesce((select sum(cost_usd) from ai_jobs where coalesce(finished_at, now()) > now() - interval '24 hours'), 0)
  + coalesce((select sum(reserved_usd) from ai_jobs where status in ('queued', 'running') or finished_at > now() - interval '24 hours'), 0))::text as spent`;
const MAX_ATTEMPTS = 2;

/** What the model is told about a business: names of services, counts, its own photos under short ids, current texts. */
export async function factsFor(tenant: Tenant, fields: SiteFields): Promise<Facts> {
  const [services, staff, media] = await Promise.all([
    sql<{ name_pt: string }[]>`select name_pt from services where tenant_id = ${tenant.id} and active order by sort limit 40`,
    sql<{ n: number }[]>`select count(*)::int as n from staff where tenant_id = ${tenant.id} and active`,
    sql<{ file: string; width: number; height: number; alt_pt: string | null }[]>`select file, width, height, alt_pt from media where tenant_id = ${tenant.id} order by created_at limit 12`,
  ]);
  const first = (type: string) => fields.site.pages.flatMap((p) => p.sections).find((s) => s.type === type)?.data ?? {};
  const hero = first('hero'), about = first('about');
  return {
    name: fields.name, type: tenant.business_type, town: fields.content.city ?? '',
    services: services.map((s) => s.name_pt), staff: staff[0].n,
    photos: media.map((m, i) => ({ alias: `img${i + 1}`, file: m.file, portrait: m.height > m.width, alt: m.alt_pt ?? '' })),
    current: { headline: String(hero.headline_pt ?? ''), intro: String(hero.intro_pt ?? ''), about: String(about.body_pt ?? '') },
  };
}

/** The same for a sign-up draft: its own details, services and the photos it has chosen to use (nothing else it uploaded). */
export async function factsForDraft(d: Draft, fields: SiteFields): Promise<Facts> {
  const look = d.data.look;
  const used = new Set([look?.cover, ...(look?.photos ?? [])].filter(Boolean));
  const media = (await draftMedia(d.id, d.tenant_id)).filter((m) => used.has(m.file)).slice(0, 12);
  const first = (type: string) => fields.site.pages.flatMap((p) => p.sections).find((s) => s.type === type)?.data ?? {};
  const hero = first('hero'), about = first('about');
  return {
    name: fields.name, type: d.data.business ? PRESETS[d.data.business.trade].business_type : 'beauty', town: fields.content.city ?? '',
    services: (d.data.services ?? []).slice(0, 40).map((s) => s.name_pt), staff: d.data.team?.people.length ?? 1,
    photos: media.map((m, i) => ({ alias: `img${i + 1}`, file: m.file, portrait: m.height > m.width, alt: m.alt_pt ?? '' })),
    current: { headline: String(hero.headline_pt ?? ''), intro: String(hero.intro_pt ?? ''), about: String(about.body_pt ?? '') },
  };
}

/** What an edit may touch and how the site looks now. Exported for tests. */
export function scopeOf(fields: SiteFields, selected: string | null): EditScope {
  const page = fields.site.pages.find((p) => !selected || p.sections.some((s) => s.id === selected)) ?? fields.site.pages[0];
  const { design } = fields.site;
  return {
    selected, family: design.family ?? null,
    design: design.family ? (design as FamilyDesign) : null,
    colours: { background: fields.theme.paper, accent: fields.theme.accent },
    sections: page.sections.filter((s) => !selected || s.id === selected).map((s) => ({
      id: s.id, type: s.type, variant: s.variant, visible: s.visible, variants: siteVariants(fields.site, s.type),
      fields: SECTION_SPECS[s.type].fields.filter((x) => x.kind === 'text').map((x) => ({ key: x.key, pt: String(s.data[`${x.key}_pt`] ?? s.data[x.key] ?? '') })),
      photoFields: SECTION_SPECS[s.type].fields.filter((x) => x.kind === 'photo').map((x) => x.key),
    })),
  };
}

/** Whose job it is: a business, or a sign-up draft (with the visitor's address hash, for the per-address limit). */
type Owner = { tenantId: string; draftId?: undefined; ipHash?: undefined } | { draftId: string; ipHash: string; tenantId?: undefined };
const ownerIs = (o: Owner) => (o.tenantId ? sql`tenant_id = ${o.tenantId}` : sql`draft_id = ${o.draftId!}`);

/**
 * Accepts a request and starts it. The same request id returns the same job;
 * an owner has one job of each kind at a time (a second request returns the
 * one in progress). Throws AiRefused when AI is off or a limit is reached.
 */
async function create(owner: Owner, kind: JobKind, input: { request: string; selected: string | null; styleOnly?: boolean }, requestId: string, by: string, base: DraftToken): Promise<AiJob> {
  if (!aiAvailable()) throw new AiRefused('disabled');
  // Admission is serialised per owner: a business, or one visitor address (across all its drafts). Without it,
  // simultaneous requests would each count the same quota and all be let in.
  const lock = owner.tenantId ? `ai_jobs.admit:t:${owner.tenantId}` : `ai_jobs.admit:ip:${owner.ipHash}`;
  let superseded = '';
  const job = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${lock}))`;
    const where = owner.tenantId ? tx`tenant_id = ${owner.tenantId}` : tx`draft_id = ${owner.draftId!}`;
    const [same] = await tx<AiJob[]>`select * from ai_jobs where ${where} and request_id = ${requestId}`;
    if (same) return same;
    const [active] = await tx<AiJob[]>`select * from ai_jobs where ${where} and kind = ${kind} and status in ('queued', 'running')`;
    if (active) {
      if (!owner.tenantId || (active.base_draft === base.draftId && active.base_rev === base.rev)) return active;
      // Only a request based on the current draft may displace older work.
      // Keep its reservation until the previous worker settles the cost.
      const latest = draftToken(await draftVersion(owner.tenantId, tx));
      if (latest.draftId !== base.draftId || latest.rev !== base.rev) throw new StaleDraftError();
      const stopped = await tx`update ai_jobs set status = 'cancelled', finished_at = now(), lease_until = null
        where id = ${active.id} and status in ('queued','running')`;
      if (stopped.count) superseded = active.id;
    }
    const [day] = await tx<{ mine: number; ip: number; spent: string }[]>`
      select (select count(*)::int from ai_jobs where ${where} and kind = ${kind} and ${owner.tenantId ? tx`created_at > now() - interval '24 hours'` : tx`true`}) as mine,
             (select count(*)::int from ai_jobs where ${owner.ipHash ? tx`ip_hash = ${owner.ipHash}` : tx`false`} and created_at > now() - interval '24 hours') as ip,
             (${spentToday(tx)}) as spent`;
    const limit = owner.tenantId ? (kind === 'generate' ? config.ai.generationsPerDay : config.ai.editsPerDay) : config.ai.signupPerDraft;
    if (day.mine >= limit || (owner.ipHash && day.ip >= config.ai.signupPerIpPerDay)) throw new AiRefused('limit');
    if (Number(day.spent) >= config.ai.dailyBudgetUsd) throw new AiRefused('budget');
    const clean = { request: input.request.slice(0, 600), selected: input.selected, styleOnly: kind === 'generate' && input.styleOnly === true };
    const [row] = await tx<AiJob[]>`
      insert into ai_jobs (tenant_id, draft_id, ip_hash, kind, request_id, input, base_draft, base_rev, created_by)
      values (${owner.tenantId ?? null}, ${owner.draftId ?? null}, ${owner.ipHash ?? null}, ${kind}, ${requestId}, ${tx.json(clean as never)}, ${base.draftId}, ${base.rev}, ${by})
      returning *`;
    return row;
  });
  if (current?.id === superseded) current.abort.abort();
  kick();
  return job;
}

export const createJob = (tenant: Tenant, kind: JobKind, input: { request: string; selected: string | null; styleOnly?: boolean }, requestId: string, by: string, base: DraftToken): Promise<AiJob> =>
  create({ tenantId: tenant.id }, kind, input, requestId, by, base);

/**
 * A job for a sign-up draft: only proposals (kind 'generate'). Its base is a
 * hash of what the draft's result depends on (see draftInputsHash); the result
 * is for that state only.
 */
export const createDraftJob = (draft: Pick<Draft, 'id'>, ip: string, input: { request: string }, requestId: string, base: string): Promise<AiJob> =>
  create({ draftId: draft.id, ipHash: createHash('sha256').update(`ai-ip:${ip}`).digest('hex').slice(0, 32) }, 'generate', { request: input.request, selected: null }, requestId, 'signup', { draftId: base, rev: 0 });

/** A job of this business. Another business's job is simply not found. */
export async function getJob(tenantId: string, id: string): Promise<AiJob | null> {
  const [j] = await sql<AiJob[]>`select * from ai_jobs where tenant_id = ${tenantId} and id = ${id}`;
  return j ?? null;
}
/** A job of this sign-up draft. Another draft's, or a business's, is simply not found. */
export async function getDraftJob(draftId: string, id: string): Promise<AiJob | null> {
  const [j] = await sql<AiJob[]>`select * from ai_jobs where draft_id = ${draftId} and id = ${id}`;
  return j ?? null;
}
/** The draft's most recent job, if it was made in the last day. */
export async function latestDraftJob(draftId: string): Promise<AiJob | null> {
  const [j] = await sql<AiJob[]>`select * from ai_jobs where draft_id = ${draftId} and status <> 'cancelled' and created_at > now() - interval '24 hours' order by created_at desc limit 1`;
  return j ?? null;
}

async function cancel(owner: Owner, id: string): Promise<boolean> {
  const r = await sql`update ai_jobs set status = 'cancelled', finished_at = now(), lease_until = null where ${ownerIs(owner)} and id = ${id} and status in ('queued', 'running')`;
  if (r.count && current?.id === id) current.abort.abort();
  return r.count > 0;
}
export const cancelJob = (tenantId: string, id: string): Promise<boolean> => cancel({ tenantId }, id);
export const cancelDraftJob = (draftId: string, id: string): Promise<boolean> => cancel({ draftId, ipHash: '' }, id);

/**
 * Puts a finished job's result into the draft (never further: publishing is
 * the owner's own step). Only onto the draft state the result was made from;
 * if the draft has changed since, nothing is applied (StaleDraftError).
 */
export async function applyJob(tenantId: string, id: string, choice: number, by: string): Promise<SiteVersion | null> {
  const job = await getJob(tenantId, id);
  if (!job || job.status !== 'done' || !job.result) return null;
  const fields = job.kind === 'generate' ? job.result.proposals?.[choice]?.fields : job.result.fields;
  if (!fields) return null;
  const v = await saveDraft(tenantId, (cur) => ({ ...cur, theme: fields.theme, site: fields.site }), by, null, { expect: { draftId: job.base_draft, rev: job.base_rev }, source: 'ai' });
  await sql`update ai_jobs set applied_at = now() where tenant_id = ${tenantId} and id = ${id}`;
  return v;
}

// --- The runner ------------------------------------------------------------------------------
let current: { id: string; claim: string; abort: AbortController } | null = null;
let loop: Promise<void> | null = null;
let stopping = false;

/**
 * Takes the oldest job waiting (or one whose process stopped renewing its
 * lease) with a fresh claim. Exported so tests can act as two processes.
 */
export async function claimNext(): Promise<AiJob | null> {
  const [job] = await sql<AiJob[]>`
    update ai_jobs set status = 'running', stage = 'analysing', attempts = attempts + 1, lease_until = now() + ${LEASE}::interval, claim = gen_random_uuid()
    where id = (select id from ai_jobs where (status = 'queued' or (status = 'running' and lease_until < now())) and attempts < ${MAX_ATTEMPTS}
                order by created_at for update skip locked limit 1)
    returning *`;
  return job ?? null;
}

/** Starts working through the queue, if not already. Returns at once. */
export function kick(): void {
  if (loop || stopping) return;
  loop = (async () => {
    try {
      for (;;) {
        if (stopping) break;
        const job = await claimNext();
        if (!job) break;
        await runJob(job);
      }
    } catch (err) {
      log.error('ai runner stopped', { err: (err as Error).message });
    } finally {
      loop = null;
    }
  })();
}

/** For tests and shutdown: resolves when the queue has been worked through. */
export async function drain(): Promise<void> { while (loop) await loop; }

/** From cron: fail jobs that ran out of attempts, and pick up queued or abandoned ones. */
export async function sweep(): Promise<void> {
  await sql`update ai_jobs set status = 'failed', error_code = 'unavailable', finished_at = now(), lease_until = null, claim = null
    where status in ('queued', 'running') and attempts >= ${MAX_ATTEMPTS} and (lease_until is null or lease_until < now())`;
  await sql`delete from ai_jobs where created_at < now() - interval '30 days'`;
  if (aiAvailable()) kick();
}

/** On shutdown: stop the call in progress and put its job back in the queue, only if this process still holds it. */
export async function stopAi(): Promise<void> {
  stopping = true;
  const c = current;
  if (c) {
    c.abort.abort();
    await requeue(c.id, c.claim).catch(() => null);
  }
}
export async function requeue(id: string, claim: string): Promise<boolean> {
  const r = await sql`update ai_jobs set status = 'queued', stage = 'queued', lease_until = null, claim = null, attempts = greatest(attempts - 1, 0)
    where id = ${id} and status = 'running' and claim = ${claim}`;
  return r.count > 0;
}

/** The lease belongs to whoever holds the claim; renewing it fails once another process has taken the job. */
async function renew(id: string, claim: string, stageName?: string): Promise<boolean> {
  const r = stageName
    ? await sql`update ai_jobs set stage = ${stageName}, lease_until = now() + ${LEASE}::interval where id = ${id} and status = 'running' and claim = ${claim}`
    : await sql`update ai_jobs set lease_until = now() + ${LEASE}::interval where id = ${id} and status = 'running' and claim = ${claim}`;
  return r.count > 0;
}

/**
 * The most one call can cost, without trusting any tokeniser: every byte of
 * what is sent (our instructions, the business data, the response schema) is
 * counted as a whole token, which no tokeniser exceeds, plus a margin for the
 * request's own framing, and the whole output allowance.
 */
export const FRAMING_TOKENS = 1000;
export function callBound(model: string, prompt: { instructions: string; input: string }, schema: unknown): { inputTokens: number; outputTokens: number; usd: number } {
  const inputTokens = Buffer.byteLength(prompt.instructions, 'utf8') + Buffer.byteLength(prompt.input, 'utf8') + Buffer.byteLength(JSON.stringify(schema), 'utf8') + FRAMING_TOKENS;
  const outputTokens = config.ai.maxOutputTokens;
  return { inputTokens, outputTokens, usd: estimateCostUsd(model, inputTokens, outputTokens) };
}

/**
 * Reserves the worst case of one call against the platform's daily cap, or
 * refuses. Reservations from every process are counted, under one lock, so
 * jobs running side by side can't together pass the cap.
 */
async function reserve(id: string, claim: string, usd: number): Promise<boolean> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('ai_jobs.budget'))`;
    const [r] = await tx<{ spent: string }[]>`${spentToday(tx)}`;
    if (Number(r.spent) + usd > config.ai.dailyBudgetUsd) return false;
    const u = await tx`update ai_jobs set reserved_usd = reserved_usd + ${usd} where id = ${id} and status = 'running' and claim = ${claim}`;
    return u.count > 0;
  });
}
/**
 * After a call: its cost replaces its reservation. By id, not claim: the money
 * was spent whoever holds the job now. `usd` is the known cost, or, when the
 * call failed after it was sent (a timeout, a dropped connection) and its
 * usage is unknown, the reservation itself: it may well have been billed.
 */
async function settle(id: string, reserved: number, model: string, inTok: number, outTok: number, usd: number): Promise<void> {
  await sql`update ai_jobs set reserved_usd = greatest(reserved_usd - ${reserved}, 0), model = ${model}, input_tokens = input_tokens + ${inTok},
    output_tokens = output_tokens + ${outTok}, cost_usd = cost_usd + ${usd} where id = ${id}`;
}

class LostClaim extends Error {}

/** Runs one claimed job to the end. Exported so tests can act as two processes. */
export async function runJob(job: AiJob): Promise<void> {
  const claim = job.claim!;
  const started = Date.now();
  const abort = new AbortController();
  current = { id: job.id, claim, abort };
  const model = job.kind === 'generate' ? config.ai.generationModel : config.ai.editModel;
  let inTok = 0, outTok = 0, code: AiErrorCode | 'stale' | 'budget' | null = null;
  let result: AiJob['result'] = null;
  // While the model works, keep the lease; if another process has taken the job, stop.
  const beat = setInterval(() => { void renew(job.id, claim).then((ok) => { if (!ok) abort.abort(); }).catch(() => null); }, 30_000);
  beat.unref?.();
  try {
    let fields: SiteFields, token: DraftToken, facts: Facts;
    if (job.tenant_id) {
      const tenant = await tenantById(job.tenant_id);
      if (!tenant) throw new AiError('invalid', 'no tenant');
      ({ fields, token } = await workingFields(tenant.id));
      // The draft moved on while the job waited: its result could not be applied, so don't pay for it.
      if (token.draftId !== job.base_draft || token.rev !== job.base_rev) throw new StaleDraftError();
      facts = await factsFor(tenant, fields);
    } else {
      // A sign-up draft: it may have been published or have expired while the job waited.
      const d = job.draft_id ? await draftById(job.draft_id) : null;
      if (!d || !d.data.business) throw new AiError('invalid', 'no draft');
      fields = draftFields(d);
      token = { draftId: draftInputsHash(d), rev: 0 };
      if (token.draftId !== job.base_draft) throw new StaleDraftError();
      facts = await factsForDraft(d, fields);
    }
    const prompt = job.kind === 'generate' ? generationPrompt(facts, job.input.request, job.input.styleOnly ? scopeOf(fields, null) : undefined) : editPrompt(facts, scopeOf(fields, job.input.selected), job.input.request);
    const provider = aiProvider();
    // One repair: an answer that fails our checks is asked for once more, then the job fails.
    for (let attempt = 0; ; attempt++) {
      if (!(await renew(job.id, claim, 'writing'))) throw new LostClaim();
      const schema = job.kind === 'generate' ? GENERATION_SCHEMA : EDIT_SCHEMA;
      const usd = callBound(model, prompt, schema).usd;
      if (!(await reserve(job.id, claim, usd))) {
        // Either the cap is reached or the claim is gone; tell them apart.
        if (!(await renew(job.id, claim))) throw new LostClaim();
        code = 'budget';
        break;
      }
      let r;
      try {
        r = await provider.respond({ model, ...prompt, schema, maxOutputTokens: config.ai.maxOutputTokens, timeoutMs: config.ai.timeoutMs, signal: abort.signal });
      } catch (err) {
        // Usage unknown: count the whole reservation as spent.
        await settle(job.id, usd, model, 0, 0, usd);
        throw err;
      }
      inTok += r.inputTokens; outTok += r.outputTokens;
      // An answer that does not say what it used counts at the bound.
      const known = r.usageKnown ?? r.inputTokens + r.outputTokens > 0;
      await settle(job.id, usd, model, r.inputTokens, r.outputTokens, known ? estimateCostUsd(model, r.inputTokens, r.outputTokens) : usd);
      if (!(await renew(job.id, claim, 'finishing'))) throw new LostClaim();
      try {
        if (job.kind === 'generate') result = buildProposals(fields, r.json as GenerationResult, facts, job.input.request, job.input.styleOnly);
        else {
          const e = r.json as EditResult;
          const done = applyEdit(fields, e, facts, job.input.selected, job.input.request);
          result = { fields: done.fields, reply_pt: String(e.reply_pt ?? '').slice(0, 300), reply_en: String(e.reply_en ?? '').slice(0, 300), declined: e.declined ? String(e.declined).slice(0, 300) : null, ignored: done.ignored };
        }
        break;
      } catch (err) {
        if (!(err instanceof AiError) || err.code !== 'invalid' || attempt >= 1) throw err;
      }
    }
  } catch (err) {
    code = err instanceof LostClaim ? null : err instanceof StaleDraftError ? 'stale' : err instanceof AiError ? err.code : 'unavailable';
    if (err instanceof LostClaim) result = null;
    else if (!(err instanceof AiError) && !(err instanceof StaleDraftError)) log.error('ai job error', { job: job.id, err: (err as Error).name });
  } finally {
    clearInterval(beat);
    if (current?.claim === claim) current = null;
  }
  // Only the process that still holds this run's claim may finish it. A cancelled job, or one another process took over, keeps nothing from here.
  const saved = await sql`
    update ai_jobs set status = ${code ? 'failed' : 'done'}, stage = ${code ? 'failed' : 'done'}, error_code = ${code}, result = ${!code && result ? sql.json(result as never) : null},
      finished_at = now(), lease_until = null, claim = null
    where id = ${job.id} and status = 'running' and claim = ${claim} and ${!!(result || code)}`;
  log.info('ai job', { job: job.id, tenant: job.tenant_id, kind: job.kind, model, outcome: saved.count ? (code ?? 'done') : 'discarded', input_tokens: inTok, output_tokens: outTok, cost_usd: Number(estimateCostUsd(model, inTok, outTok).toFixed(5)), ms: Date.now() - started, attempts: job.attempts });
}
