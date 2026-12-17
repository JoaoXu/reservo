// Minimal HTTP layer on node:http: routing, body parsing, cookies,
// security headers. No framework, so there's very little to patch or audit.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import { SafeHtml } from '../lib/html.ts';
import type { Tenant } from '../domain/tenants.ts';
import type { Locale } from '../lib/i18n.ts';

export interface Session {
  userId: string; tenantId: string; csrf: string; name: string; email: string; role: 'owner' | 'staff'; locale: Locale;
  /** A founder signed in as this owner from /ops: their email (the dashboard shows a banner). */
  impersonatedBy: string | null;
  expiresAt: Date;
}

export interface Ctx {
  bookingsPaused?: boolean;
  termsNoticeDate?: string;
  /** Set while an editor page renders: the draft state its forms are made from (see admin csrfField). */
  draftToken?: { draftId: string; rev: number };
  req: IncomingMessage;
  res: ServerResponse;
  method: string;
  url: URL;
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  host: string;
  ip: string;
  cookies: Record<string, string>;
  tenant: Tenant | null;
  locale: Locale;
  session: Session | null;
  nonce: string; // per-response CSP nonce for the one inline <style>
  /** The site editor's preview frame: this response may be framed by the same origin (and nothing else). */
  frameSameOrigin?: boolean;
  /** The site editor itself: it may frame pages of its own origin (the draft preview). */
  framesOwnOrigin?: boolean;
  body?: Record<string, unknown>;
  rawBody?: Buffer;
}

export interface Reply {
  status: number;
  headers?: Record<string, string | string[]>;
  body?: string | Buffer | SafeHtml;
}

export type Handler = (ctx: Ctx) => Promise<Reply> | Reply;

export class HttpError extends Error {
  readonly status: number;
  readonly expose: boolean;
  constructor(status: number, message: string, expose = true) {
    super(message);
    this.status = status;
    this.expose = expose;
  }
}

// --- Router ---------------------------------------------------------------
interface Route { method: string; parts: string[]; handler: Handler }

export class Router {
  private routes: Route[] = [];
  add(method: string, pattern: string, handler: Handler): this {
    this.routes.push({ method, parts: pattern.split('/').filter(Boolean), handler });
    return this;
  }
  get(p: string, h: Handler) { return this.add('GET', p, h); }
  post(p: string, h: Handler) { return this.add('POST', p, h); }

  match(method: string, path: string): { handler: Handler; params: Record<string, string> } | 'method' | null {
    const segs = path.split('/').filter(Boolean);
    let methodMismatch = false;
    for (const r of this.routes) {
      if (r.parts.length !== segs.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < segs.length; i++) {
        const p = r.parts[i];
        if (p.startsWith(':')) {
          try { params[p.slice(1)] = decodeURIComponent(segs[i]); } catch { ok = false; break; }
        } else if (p !== segs[i]) { ok = false; break; }
      }
      if (!ok) continue;
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) { methodMismatch = true; continue; }
      return { handler: r.handler, params };
    }
    return methodMismatch ? 'method' : null;
  }
}

// --- Request helpers ------------------------------------------------------
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || k in out) continue;
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore bad cookie */ }
  }
  return out;
}

export function clientIp(req: IncomingMessage): string {
  const hops = config.trustProxyHops;
  if (hops > 0) {
    const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    // The right-most entries were added by our own proxies.
    if (xff.length >= hops) return xff[xff.length - hops];
  }
  return req.socket.remoteAddress ?? '0.0.0.0';
}

// The ALB keeps the browser's Host header and never sets X-Forwarded-Host, so
// that header could only come from the client: it is ignored, or a request
// could pick its business by header.
export function requestHost(req: IncomingMessage): string {
  return String(req.headers.host ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain);
}

/**
 * The platform's own hosts: the platform domain and <anything>.<platform
 * domain>, and the same on the domains it used before (they only redirect).
 */
export function isPlatformHost(host: string): boolean {
  return onDomain(host, config.platformDomain) || config.oldPlatformDomains.some((d) => onDomain(host, d));
}

/** For a host on a domain the platform used before, the same name on the current one (mare.old.dev -> mare.new.pt). */
export function movedPlatformHost(host: string): string | null {
  if (onDomain(host, config.platformDomain)) return null;
  const old = config.oldPlatformDomains.find((d) => onDomain(host, d));
  return old ? host.slice(0, host.length - old.length) + config.platformDomain : null;
}

export function isSecureRequest(req: IncomingMessage): boolean {
  if (config.trustProxyHops > 0) return String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';
  return (req.socket as { encrypted?: boolean }).encrypted === true;
}

const MAX_BODY = 64 * 1024;

/** The raw request body, for uploads. Stops reading past the limit. */
export async function readRaw(ctx: Ctx, limit: number): Promise<Buffer> {
  const declared = Number(ctx.req.headers['content-length'] ?? 0);
  if (declared > limit) throw new HttpError(413, 'File too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of ctx.req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'File too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export async function readBody(ctx: Ctx, limit = MAX_BODY): Promise<Record<string, unknown>> {
  if (ctx.body) return ctx.body;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of ctx.req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Request too large');
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks);
  ctx.rawBody = raw;
  const type = String(ctx.req.headers['content-type'] ?? '').split(';')[0].trim();
  let body: Record<string, unknown> = {};
  if (type === 'application/json') {
    try {
      const parsed = JSON.parse(raw.toString('utf8') || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed;
    } catch { throw new HttpError(400, 'Invalid JSON'); }
  } else if (type === 'application/x-www-form-urlencoded' || type === '') {
    const params = new URLSearchParams(raw.toString('utf8'));
    for (const [k, v] of params) {
      if (k.endsWith('[]')) {
        const key = k.slice(0, -2);
        (body[key] = (body[key] as string[] | undefined) ?? []);
        (body[key] as string[]).push(v);
      } else body[k] = v;
    }
  } else throw new HttpError(415, 'Unsupported content type');
  ctx.body = body;
  return body;
}

/**
 * Blocks cross-site form posts (CSRF) for every state-changing request
 * except gateway webhooks: the browser's Origin must match the host.
 */
export function checkSameOrigin(ctx: Ctx): void {
  const origin = ctx.req.headers.origin;
  const referer = ctx.req.headers.referer;
  const source = origin ?? referer;
  if (!source) throw new HttpError(403, 'Missing origin');
  try {
    const host = new URL(source).hostname.toLowerCase();
    if (host !== ctx.host) throw new Error();
  } catch { throw new HttpError(403, 'Cross-site request blocked'); }
}

// --- Responses ------------------------------------------------------------
export function newNonce(): string {
  return randomBytes(16).toString('base64');
}

export function htmlReply(body: SafeHtml | string, status = 200, headers: Record<string, string | string[]> = {}): Reply {
  return { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers }, body: typeof body === 'string' ? body : body.value };
}

export function jsonReply(data: unknown, status = 200, headers: Record<string, string> = {}): Reply {
  return { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }, body: JSON.stringify(data) };
}

export function redirect(location: string, status = 303, headers: Record<string, string | string[]> = {}): Reply {
  // Only same-site relative redirects, to avoid open redirects.
  const safe = location.startsWith('/') && !location.startsWith('//') ? location : '/';
  return { status, headers: { location: safe, 'cache-control': 'no-store', ...headers } };
}

export function textReply(text: string, status = 200, headers: Record<string, string> = {}): Reply {
  return { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers }, body: text };
}

// Uploaded images come from the media CDN in production (same origin locally).
const MEDIA_ORIGIN = /^https:\/\//.test(config.media.baseUrl) ? new URL(config.media.baseUrl).origin : '';

export function securityHeaders(ctx: Ctx, secure: boolean): Record<string, string> {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    `style-src 'self' 'nonce-${ctx.nonce}'`,
    `img-src 'self' data:${MEDIA_ORIGIN ? ` ${MEDIA_ORIGIN}` : ''}`,
    "font-src 'self'",
    "connect-src 'self'",
    // Video sections embed YouTube's no-cookie player, and nothing else.
    `frame-src${ctx.framesOwnOrigin ? " 'self'" : ''} https://www.youtube-nocookie.com`,
    config.googleClientId && config.googleClientSecret && !ctx.tenant && ['/entrar', '/criar/1', '/criar/inicio'].includes(ctx.path)
      ? "form-action 'self' https://accounts.google.com" : "form-action 'self'",
    ctx.frameSameOrigin ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ');
  const h: Record<string, string> = {
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'x-frame-options': ctx.frameSameOrigin ? 'SAMEORIGIN' : 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'cross-origin-opener-policy': 'same-origin',
  };
  // includeSubDomains only on our own domain: on a business's own domain it
  // would force HTTPS on all their other subdomains, which we don't serve.
  if (secure) h['strict-transport-security'] = `max-age=31536000${isPlatformHost(ctx.host) ? '; includeSubDomains' : ''}`;
  return h;
}

export function cookie(name: string, value: string, opts: { maxAge?: number; httpOnly?: boolean; secure: boolean; sameSite?: 'Lax' | 'Strict' }): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `SameSite=${opts.sameSite ?? 'Lax'}`];
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  if (opts.secure) parts.push('Secure');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  return parts.join('; ');
}
