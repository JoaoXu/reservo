// Web Push, written by hand with node:crypto (like sigv4.ts): message
// encryption for push services (RFC 8291, "aes128gcm", RFC 8188) and the
// server's identification to them (VAPID, RFC 8292). Tested against the
// RFC 8291 example in test/unit.test.ts.
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from 'node:crypto';

export const b64u = {
  encode: (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url'),
  decode: (s: string) => Buffer.from(s, 'base64url'),
};

const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest();

export interface VapidKeys { publicKey: string; privateKey: string }

/** A new P-256 key pair for VAPID: the public key as the uncompressed point, both base64url. */
export function generateVapidKeys(): VapidKeys {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u.encode(ecdh.getPublicKey()), privateKey: b64u.encode(ecdh.getPrivateKey()) };
}

/** The private key as a KeyObject (JWK from the raw scalar and the public point). */
function signingKey(keys: VapidKeys) {
  const pub = b64u.decode(keys.publicKey);
  return createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64u.encode(pub.subarray(1, 33)), y: b64u.encode(pub.subarray(33, 65)) }, format: 'jwk' });
}

/**
 * The Authorization header for one push endpoint (RFC 8292): a JWT signed
 * with ES256 for the endpoint's origin, valid 12 hours, naming who to contact.
 */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): string {
  const header = b64u.encode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.encode(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const input = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(input), { key: signingKey(keys), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${input}.${b64u.encode(signature)}, k=${keys.publicKey}`;
}

/**
 * Encrypts a message for one browser (RFC 8291): an ephemeral ECDH key with the
 * browser's key, its auth secret and a random salt give the content key and
 * nonce; the body is the aes128gcm header followed by one record. `test` fixes
 * the ephemeral key and salt, for the RFC's example.
 */
export function encryptPayload(payload: Buffer, uaPublicB64: string, authSecretB64: string, test?: { asPrivate: Buffer; salt: Buffer }): Buffer {
  const uaPublic = b64u.decode(uaPublicB64);
  const authSecret = b64u.decode(authSecretB64);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('bad browser key');
  if (authSecret.length !== 16) throw new Error('bad auth secret');
  const ecdh = createECDH('prime256v1');
  if (test) ecdh.setPrivateKey(test.asPrivate); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const salt = test?.salt ?? randomBytes(16);
  const shared = ecdh.computeSecret(uaPublic);

  // RFC 8291 section 3.4: the input keying material from the ECDH secret and the auth secret.
  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));
  // RFC 8188 section 2.2: content key and nonce.
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);

  // One record: the message, then the last-record delimiter (2), no padding.
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** Push services this server will send to. Anything else could point our requests at internal addresses. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname)) && endpoint.length <= 1000;
  } catch {
    return false;
  }
}

export type PushResult = 'sent' | 'gone' | 'failed';

/** Sends one message. 'gone' means the browser unsubscribed: forget it. */
export async function sendPush(sub: { endpoint: string; p256dh: string; auth: string }, payload: unknown, keys: VapidKeys, subject: string, fetchImpl: typeof fetch = fetch): Promise<PushResult> {
  if (!allowedEndpoint(sub.endpoint)) return 'gone';
  const body = encryptPayload(Buffer.from(JSON.stringify(payload)), sub.p256dh, sub.auth);
  try {
    const r = await fetchImpl(sub.endpoint, {
      method: 'POST',
      headers: { authorization: vapidAuthorization(sub.endpoint, keys, subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(8000),
    });
    if (r.status === 404 || r.status === 410) return 'gone';
    return r.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
