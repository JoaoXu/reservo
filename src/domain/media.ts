// A business's image library. Files are stored at t/<tenant_id>/<file>:
// locally under MEDIA_DIR (served by the app at /media), in production in S3
// behind CloudFront. Pages refer to images by file name only and build the URL
// with the business's own tenant id, so one business can't show another's.
// Each upload is processed on the server (src/lib/images.ts): the main file is
// a WebP at most 1600px wide, with smaller copies at <name>.w<width>.webp.
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { sql, type Tx } from '../db.ts';
import { config } from '../config.ts';
import { log } from '../lib/log.ts';
import { signRequest, type AwsCredentials } from '../lib/sigv4.ts';
import { processImage } from '../lib/images.ts';
import { invalidateTenantCache } from './tenants.ts';

export const FILE_RE = /^[0-9a-f-]{16,36}\.(jpg|png|webp)$/;
/** A main file or one of its smaller copies. */
export const STORED_RE = /^[0-9a-f-]{16,36}(\.w\d{2,4})?\.(jpg|png|webp)$/;

export interface Media {
  id: string;
  tenant_id: string;
  file: string;
  content_type: 'image/jpeg' | 'image/png' | 'image/webp';
  bytes: number;
  width: number;
  height: number;
  /** Widths of the smaller copies stored next to the main file. */
  variants: number[];
  color: string | null;
  /** Focal point, percent from the left and from the top (50/50 = centre). */
  focal_x: number;
  focal_y: number;
  alt_pt: string;
  alt_en: string;
  name: string;
  created_by: string;
  created_at: Date;
}

export class MediaError extends Error {
  readonly code: 'too_many' | 'in_use' | 'not_found';
  readonly where: string[];
  constructor(code: MediaError['code'], where: string[] = []) {
    super(code);
    this.code = code;
    this.where = where;
  }
}

export function mediaKey(tenantId: string, file: string): string {
  return `t/${tenantId}/${file}`;
}

function variantFile(file: string, width: number): string {
  return `${file.replace(/\.[a-z]+$/, '')}.w${width}.webp`;
}

/** URL browsers load the image from, always under this business's own prefix. */
export function mediaUrl(tenantId: string, file: string | null | undefined): string {
  return file && FILE_RE.test(file) ? `${config.media.baseUrl}/${mediaKey(tenantId, file)}` : '';
}

/** srcset for an image: the smaller copies, then the main file at its own width. */
export function mediaSrcset(m: Pick<Media, 'tenant_id' | 'file' | 'width' | 'variants'>): string {
  const base = `${config.media.baseUrl}/t/${m.tenant_id}/`;
  return [...[...m.variants].sort((a, b) => a - b).map((w) => `${base}${variantFile(m.file, w)} ${w}w`), `${base}${m.file} ${m.width}w`].join(', ');
}

/** The smallest stored copy, for thumbnails in the dashboard. */
export function mediaThumbUrl(m: Pick<Media, 'tenant_id' | 'file' | 'variants'>): string {
  if (!m.variants.length) return mediaUrl(m.tenant_id, m.file);
  return `${config.media.baseUrl}/${mediaKey(m.tenant_id, variantFile(m.file, Math.min(...m.variants)))}`;
}

// --- Storage --------------------------------------------------------------------
interface Storage {
  put(key: string, data: Buffer, type: string): Promise<void>;
  remove(key: string): Promise<void>;
}

const local: Storage = {
  async put(key, data) {
    const path = join(config.media.dir, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  },
  async remove(key) {
    await unlink(join(config.media.dir, key)).catch(() => {});
  },
};

/** Reads a locally stored file (development and tests only). */
export async function readLocal(key: string): Promise<Buffer | null> {
  return readFile(join(config.media.dir, key)).catch(() => null);
}

// Credentials: the ECS task role (container credentials endpoint), or
// AWS_ACCESS_KEY_ID/... in the environment (e.g. from `aws configure export-credentials`).
let cached: (AwsCredentials & { expires: number }) | null = null;

async function credentials(): Promise<AwsCredentials> {
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    return { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY, sessionToken: process.env.AWS_SESSION_TOKEN };
  }
  if (cached && cached.expires - Date.now() > 5 * 60_000) return cached;
  const rel = process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI;
  if (!rel) throw new Error('No AWS credentials for media storage');
  const r = await fetch(`http://169.254.170.2${rel}`, { signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`Container credentials: HTTP ${r.status}`);
  const c = (await r.json()) as { AccessKeyId: string; SecretAccessKey: string; Token: string; Expiration: string };
  cached = { accessKeyId: c.AccessKeyId, secretAccessKey: c.SecretAccessKey, sessionToken: c.Token, expires: Date.parse(c.Expiration) };
  return cached;
}

async function s3(method: 'PUT' | 'DELETE', key: string, data?: Buffer, type?: string): Promise<void> {
  const url = new URL(`https://${config.media.bucket}.s3.${config.media.region}.amazonaws.com/${key}`);
  const headers = signRequest({
    method, url, region: config.media.region, service: 's3', body: data ?? '', credentials: await credentials(),
    // Names are unique (uuid or content hash), so the files never change.
    headers: data ? { 'content-type': type!, 'cache-control': 'public, max-age=31536000, immutable' } : {},
  });
  delete headers.host; // fetch sets it
  const r = await fetch(url, { method, headers, body: data ? new Uint8Array(data) : undefined, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`S3 ${method} ${key}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

const s3Storage: Storage = {
  put: (key, data, type) => s3('PUT', key, data, type),
  remove: (key) => s3('DELETE', key),
};

function storage(): Storage {
  return config.media.storage === 's3' ? s3Storage : local;
}

/** Reads a stored image back: from disk locally, through the public media URL (CloudFront) in production. */
async function readStored(key: string): Promise<Buffer | null> {
  if (config.media.storage !== 's3') return readLocal(key);
  const r = await fetch(`${config.media.baseUrl}/${key}`, { signal: AbortSignal.timeout(20_000) });
  return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

// --- Library --------------------------------------------------------------------
export async function listMedia(tenantId: string): Promise<Media[]> {
  return sql<Media[]>`select * from media where tenant_id = ${tenantId} order by created_at desc, file`;
}

/** This business's images by file name, for rendering pages (sizes, copies, colours, descriptions). */
export async function mediaIndex(tenantId: string): Promise<Map<string, Media>> {
  return new Map((await listMedia(tenantId)).map((m) => [m.file, m]));
}

/** Sets a photo's focal point (percent, clamped to 0–100). Returns false if the photo isn't this business's. */
export async function setFocalPoint(tenantId: string, file: string, x: number, y: number): Promise<boolean> {
  const fx = Math.round(Math.min(100, Math.max(0, x))), fy = Math.round(Math.min(100, Math.max(0, y)));
  if (!FILE_RE.test(file) || !Number.isFinite(fx) || !Number.isFinite(fy)) return false;
  const rows = await sql`update media set focal_x = ${fx}, focal_y = ${fy} where tenant_id = ${tenantId} and file = ${file} returning id`;
  return rows.length > 0;
}

/** Which of these file names belong to this business. */
export async function ownFiles(tenantId: string, files: string[]): Promise<Set<string>> {
  const wanted = files.filter((f) => FILE_RE.test(f));
  if (!wanted.length) return new Set();
  const rows = await sql<{ file: string }[]>`select file from media where tenant_id = ${tenantId} and file in ${sql(wanted)}`;
  return new Set(rows.map((r) => r.file));
}

/** The file name an image gets when named by content (client files), so storing it twice finds the first. */
export function contentFileName(input: Buffer): string {
  return `${createHash('sha256').update(input).digest('hex').slice(0, 32)}.webp`;
}

/**
 * Processes and stores an image. With contentHash the file name comes from
 * the bytes, so storing the same image twice returns the existing one (client
 * files rely on this); otherwise it's a fresh uuid. Throws ImageError for
 * anything that isn't a readable JPEG, PNG or WebP.
 */
export async function addMedia(tenantId: string, input: Buffer, opts: { name?: string; by?: string; contentHash?: boolean; tx?: Tx; draftId?: string } = {}): Promise<Media> {
  const tx = opts.tx ?? sql;
  // During sign-up, `tenantId` is the id the draft reserved: files go under it,
  // the row belongs to the draft until the business is created.
  if (opts.draftId) {
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from media where draft_id = ${opts.draftId}`;
    if (n >= DRAFT_MAX) throw new MediaError('too_many');
  }
  const file = opts.contentHash ? contentFileName(input) : `${randomUUID()}.webp`;
  if (opts.contentHash) {
    const [existing] = await tx<Media[]>`select * from media where tenant_id = ${tenantId} and file = ${file}`;
    if (existing) return existing;
  }
  const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from media where tenant_id = ${tenantId}`;
  if (n >= config.media.maxPerTenant) throw new MediaError('too_many');
  const img = await processImage(input);
  const owner = opts.draftId ? { tenant: null, draft: opts.draftId } : { tenant: tenantId, draft: null };
  const [main, ...smaller] = img.copies;
  await storage().put(mediaKey(tenantId, file), main.data, 'image/webp');
  for (const c of smaller) await storage().put(mediaKey(tenantId, variantFile(file, c.width)), c.data, 'image/webp');
  const [row] = await tx<Media[]>`
    insert into media (tenant_id, draft_id, file, content_type, bytes, width, height, variants, color, name, created_by)
    values (${owner.tenant}, ${owner.draft}, ${file}, 'image/webp', ${main.data.length}, ${main.width}, ${main.height}, ${smaller.map((c) => c.width)}, ${img.color},
      ${(opts.name ?? '').replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 120)}, ${opts.by ?? ''})
    on conflict (tenant_id, file) do update set name = media.name
    returning *`;
  return { ...row, tenant_id: tenantId };
}

/** Cover, logo, eight gallery photos and eight staff portraits can coexist.
 * Replacement uploads arrive before the save retires the previous files. */
const DRAFT_MAX = 2 + 8 + 8 + 12;

/** A sign-up draft's photos, with the reserved business id filled in so URLs work. */
export async function draftMedia(draftId: string, tenantId: string): Promise<Media[]> {
  const rows = await sql<Media[]>`select * from media where draft_id = ${draftId} order by created_at`;
  return rows.map((m) => ({ ...m, tenant_id: tenantId }));
}

/** Removes a draft's photos (files included): an abandoned sign-up, or one photo the person took out. */
export async function deleteDraftMedia(draftId: string, tenantId: string, file?: string): Promise<void> {
  const rows = await sql<Media[]>`delete from media where draft_id = ${draftId} ${file ? sql`and file = ${file}` : sql``} returning *`;
  for (const m of rows) {
    for (const f of [m.file, ...m.variants.map((w) => variantFile(m.file, w))]) {
      await storage().remove(mediaKey(tenantId, f)).catch((err) => log.warn('draft media file not removed', { file: f, err }));
    }
  }
}

export async function setMediaAlt(tenantId: string, id: string, alt: { pt: string; en: string }): Promise<boolean> {
  const r = await sql`update media set alt_pt = ${alt.pt.slice(0, 200)}, alt_en = ${alt.en.slice(0, 200)} where tenant_id = ${tenantId} and id = ${id}`;
  return r.count > 0;
}

/** Where a file is used on the live site, in the draft, or as a team photo. */
export async function mediaInUse(tenantId: string, file: string, tx: Tx = sql): Promise<string[]> {
  const rows = await tx<{ status: string }[]>`
    select status from site_versions
    where tenant_id = ${tenantId} and status in ('published', 'draft')
      and (theme::text like ${'%' + file + '%'} or site::text like ${'%' + file + '%'})`;
  const staff = await tx<{ name: string }[]>`select name from staff where tenant_id = ${tenantId} and photo_file = ${file}`;
  return [...rows.map((r) => r.status), ...staff.map((s) => `staff:${s.name}`)];
}

type Json = Record<string, unknown>;

/**
 * A copy of stored site JSON (theme, layout, sections) without any reference
 * to this file: fields holding it are removed, list items that are it (or
 * whose `file` is it) are dropped. Works for every shape the site has had.
 */
function stripFile(v: unknown, file: string): unknown {
  if (Array.isArray(v)) return v.filter((x) => x !== file && !(x && typeof x === 'object' && (x as Json).file === file)).map((x) => stripFile(x, file));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== file).map(([k, x]) => [k, stripFile(x, file)]));
  return v;
}

function withoutFile(theme: Json, site: Json, file: string): { theme: Json; site: Json } {
  return { theme: stripFile(theme, file) as Json, site: stripFile(site, file) as Json };
}

/**
 * Deletes an image and its stored copies. If the live site, the draft or a
 * team member uses it, that needs `force` (the owner confirmed), and the image
 * is removed from there too. Older site versions keep the name; pages skip
 * images that no longer exist.
 */
export async function deleteMedia(tenantId: string, id: string, opts: { force?: boolean } = {}): Promise<void> {
  const m = await sql.begin(async (tx) => {
    const [m] = await tx<Media[]>`select * from media where tenant_id = ${tenantId} and id = ${id} for update`;
    if (!m) throw new MediaError('not_found');
    const where = await mediaInUse(tenantId, m.file, tx);
    if (where.length && !opts.force) throw new MediaError('in_use', where);
    if (where.length) {
      const versions = await tx<{ id: string; theme: Json; site: Json }[]>`
        select id, theme, site from site_versions where tenant_id = ${tenantId} and status in ('published', 'draft')`;
      for (const v of versions) {
        const next = withoutFile(v.theme, v.site, m.file);
        await tx`update site_versions set theme = ${tx.json(next.theme as never)}, site = ${tx.json(next.site as never)} where id = ${v.id}`;
      }
      const [t] = await tx<{ theme: Json; site: Json }[]>`select theme, site from tenants where id = ${tenantId} for update`;
      const next = withoutFile(t.theme, t.site, m.file);
      await tx`update tenants set theme = ${tx.json(next.theme as never)}, site = ${tx.json(next.site as never)}, updated_at = now() where id = ${tenantId}`;
      await tx`update staff set photo_file = null where tenant_id = ${tenantId} and photo_file = ${m.file}`;
    }
    await tx`delete from media where id = ${m.id}`;
    return m;
  });
  invalidateTenantCache();
  for (const file of [m.file, ...m.variants.map((w) => variantFile(m.file, w))]) {
    try {
      await storage().remove(mediaKey(tenantId, file));
    } catch (err) {
      log.warn('media file not removed from storage', { tenant: tenantId, file, err });
    }
  }
}

/**
 * Makes the smaller copies and the colour for images uploaded before server
 * processing existed. The main file stays as it is (its URL is cached forever).
 */
export async function backfillVariants(limit = 500): Promise<{ done: number; failed: number }> {
  const rows = await sql<Media[]>`select * from media where color is null order by created_at limit ${limit}`;
  let done = 0, failed = 0;
  for (const m of rows) {
    try {
      const data = await readStored(mediaKey(m.tenant_id, m.file));
      if (!data) throw new Error('stored file not found');
      const img = await processImage(data);
      const smaller = img.copies.filter((c) => c.width < m.width);
      for (const c of smaller) await storage().put(mediaKey(m.tenant_id, variantFile(m.file, c.width)), c.data, 'image/webp');
      await sql`update media set variants = ${smaller.map((c) => c.width)}, color = ${img.color} where id = ${m.id}`;
      done++;
    } catch (err) {
      failed++;
      log.warn('media backfill failed', { media: m.id, file: m.file, err });
    }
  }
  return { done, failed };
}
